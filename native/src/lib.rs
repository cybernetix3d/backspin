//! Low-latency audio output for the DJ app.
//!
//! The engine (JavaScript, on its own thread) renders interleaved 4-channel
//! float audio (master L/R, headphones L/R) and pushes it into a small ring.
//! A native thread pulls from the ring and feeds the sound device.

mod convert;
mod ring;
#[cfg(windows)]
mod wasapi_out;

use napi::bindgen_prelude::Float32Array;
use napi_derive::napi;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Channels in the ring: master L, master R, headphones L, headphones R.
pub const RING_CHANNELS: usize = 4;

#[derive(Clone, Debug)]
pub struct Info {
    pub device_name: String,
    pub exclusive: bool,
    pub sample_rate: u32,
    pub device_channels: u32,
    pub period_frames: u32,
    pub buffer_frames: u32,
    pub format: String,
    pub note: String,
}

#[cfg(windows)]
type Backend = wasapi_out::Opened;

#[cfg(not(windows))]
struct Backend {
    info: Info,
    ring: Arc<ring::Ring>,
}
#[cfg(not(windows))]
impl Backend {
    fn close(&mut self) {}
}

static STREAM: Mutex<Option<Backend>> = Mutex::new(None);

fn current_ring() -> Option<Arc<ring::Ring>> {
    STREAM.lock().unwrap().as_ref().map(|s| s.ring.clone())
}

#[napi(object)]
pub struct OpenOptions {
    /// Case-insensitive part of the output device's name, e.g. "FLX4".
    pub name_contains: String,
    pub sample_rate: u32,
    /// Ring size in frames. Smaller is lower latency, larger is safer.
    pub ring_frames: u32,
    /// On shared outputs size the ring from the device period and the producer block.
    pub shared_block_frames: Option<u32>,
    /// Leave the Windows default endpoint available to other applications.
    pub shared_only: Option<bool>,
    /// Device period to ask for in milliseconds; omit for the device minimum.
    pub period_ms: Option<f64>,
}

#[napi(object)]
pub struct StreamInfo {
    pub device_name: String,
    /// True when the device is driven directly (lowest latency).
    pub exclusive: bool,
    pub sample_rate: u32,
    pub device_channels: u32,
    pub period_frames: u32,
    pub buffer_frames: u32,
    pub ring_frames: u32,
    pub format: String,
    /// Non-empty when something the user should know happened, e.g. a fallback.
    pub note: String,
    /// Worst-case output delay this configuration adds, in milliseconds.
    pub latency_ms: f64,
}

#[napi(object)]
pub struct Stats {
    pub open: bool,
    pub lost: bool,
    pub underruns: f64,
    pub fill_frames: u32,
    pub short_writes: f64,
    pub late_wakes: f64,
    pub frames_out: f64,
}

#[napi]
pub fn list_outputs() -> napi::Result<Vec<String>> {
    #[cfg(windows)]
    {
        wasapi_out::list_outputs().map_err(napi::Error::from_reason)
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

#[napi]
pub fn open_output(options: OpenOptions) -> napi::Result<StreamInfo> {
    let mut guard = STREAM.lock().unwrap();
    if let Some(mut old) = guard.take() {
        old.close();
    }
    #[cfg(windows)]
    {
        let opened = wasapi_out::open(options).map_err(napi::Error::from_reason)?;
        let i = opened.info.clone();
        let ring_frames = (opened.ring.capacity() / RING_CHANNELS) as u32;
        // Exclusive event-driven mode plays one buffer while the next is filled.
        let device_frames = if i.exclusive { i.buffer_frames * 2 } else { i.buffer_frames };
        let latency_ms = (device_frames + ring_frames) as f64 / i.sample_rate as f64 * 1000.0;
        *guard = Some(opened);
        Ok(StreamInfo {
            device_name: i.device_name,
            exclusive: i.exclusive,
            sample_rate: i.sample_rate,
            device_channels: i.device_channels,
            period_frames: i.period_frames,
            buffer_frames: i.buffer_frames,
            ring_frames,
            format: i.format,
            note: i.note,
            latency_ms,
        })
    }
    #[cfg(not(windows))]
    {
        let _ = options;
        Err(napi::Error::from_reason("Native output is not built for this platform yet"))
    }
}

/// Push interleaved 4-channel samples. Returns the number of frames accepted.
#[napi]
pub fn write(samples: Float32Array) -> u32 {
    match current_ring() {
        Some(ring) => {
            let data: &[f32] = &samples;
            let whole = data.len() - data.len() % RING_CHANNELS;
            let fit = ring.free() - ring.free() % RING_CHANNELS;
            (ring.push(&data[..whole.min(fit)]) / RING_CHANNELS) as u32
        }
        None => 0,
    }
}

/// Block the calling thread until `frames` fit in the ring.
/// Returns free frames, -1 on timeout, -2 if the device is gone or closed.
#[napi]
pub fn wait_for_space(frames: u32, timeout_ms: u32) -> i32 {
    let Some(ring) = current_ring() else { return -2 };
    match ring.wait_for_free(frames as usize * RING_CHANNELS, Duration::from_millis(timeout_ms as u64)) {
        Some(free) => (free / RING_CHANNELS) as i32,
        None => {
            if ring.lost.load(Ordering::Acquire) {
                -2
            } else {
                -1
            }
        }
    }
}

#[napi]
pub fn stats() -> Stats {
    match current_ring() {
        Some(ring) => Stats {
            open: true,
            lost: ring.lost.load(Ordering::Acquire),
            underruns: ring.underruns.load(Ordering::Relaxed) as f64,
            fill_frames: (ring.filled() / RING_CHANNELS) as u32,
            short_writes: ring.short_writes.load(Ordering::Relaxed) as f64,
            late_wakes: ring.late_wakes.load(Ordering::Relaxed) as f64,
            frames_out: ring.frames_out.load(Ordering::Relaxed) as f64,
        },
        None => Stats { open: false, lost: false, underruns: 0.0, fill_frames: 0, short_writes: 0.0, late_wakes: 0.0, frames_out: 0.0 },
    }
}

#[napi]
pub fn close_output() {
    let taken = STREAM.lock().unwrap().take();
    if let Some(mut s) = taken {
        s.close();
    }
}

/// Give the calling thread real-time audio priority. Call once from the engine thread.
#[napi]
pub fn boost_thread() -> bool {
    #[cfg(windows)]
    {
        wasapi_out::boost_current_thread()
    }
    #[cfg(not(windows))]
    {
        false
    }
}
