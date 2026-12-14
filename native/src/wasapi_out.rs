//! Windows output: drives the sound device directly (WASAPI).
//! Tries exclusive mode first for the lowest latency, and falls back to
//! shared mode if another program is holding the device.

use crate::convert::{convert, SampleKind};
use crate::ring::Ring;
use crate::{Info, RING_CHANNELS};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread::JoinHandle;
use wasapi::*;

pub struct Opened {
    pub info: Info,
    pub ring: Arc<Ring>,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl Opened {
    pub fn close(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.ring.lost.store(true, Ordering::Release);
        self.ring.wake();
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for Opened {
    fn drop(&mut self) {
        self.close();
    }
}

pub fn list_outputs() -> Result<Vec<String>, String> {
    let _ = initialize_mta();
    let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
    let collection = enumerator
        .get_device_collection(Direction::Render)
        .map_err(|e| e.to_string())?;
    let mut names = Vec::new();
    for dev in &collection {
        if let Ok(dev) = dev {
            if let Ok(name) = dev.get_friendlyname() {
                names.push(name);
            }
        }
    }
    Ok(names)
}

/// Raise the calling thread to the Windows "Pro Audio" scheduling class.
pub fn boost_current_thread() -> bool {
    use windows::core::w;
    use windows::Win32::System::Threading::AvSetMmThreadCharacteristicsW;
    use windows::Win32::System::Threading::{AvSetMmThreadPriority, AVRT_PRIORITY_CRITICAL};
    let mut task_index = 0u32;
    unsafe {
        match AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut task_index) {
            Ok(handle) => {
                let _ = AvSetMmThreadPriority(handle, AVRT_PRIORITY_CRITICAL);
                true
            }
            Err(_) => false,
        }
    }
}

/// Ask Windows to keep this whole process at full speed with fine-grained timing.
/// Windows 11 otherwise treats a process whose window is covered or unfocused as
/// background work: it coarsens its timers and slows its threads, which starves a
/// 3 ms audio stream about a minute in. Safe to call more than once.
pub fn keep_process_realtime() {
    use windows::Win32::Media::timeBeginPeriod;
    use windows::Win32::System::Threading::{
        GetCurrentProcess, ProcessPowerThrottling, SetProcessInformation,
        PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
    };
    unsafe {
        let _ = timeBeginPeriod(1);
        // Take control of both throttles and switch them off (StateMask 0).
        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED
                | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
            StateMask: 0,
        };
        let _ = SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            &state as *const _ as *const core::ffi::c_void,
            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );
    }
}

struct Stream {
    client: AudioClient,
    kind: SampleKind,
    device_channels: usize,
    blockalign: usize,
    info: Info,
}

fn find_device(name_contains: &str) -> Result<Device, String> {
    let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
    // An empty name means "whatever Windows plays sound through by default".
    if name_contains.is_empty() {
        return enumerator
            .get_default_device(Direction::Render)
            .map_err(|e| e.to_string());
    }
    let collection = enumerator
        .get_device_collection(Direction::Render)
        .map_err(|e| e.to_string())?;
    let needle = name_contains.to_lowercase();
    for dev in &collection {
        let dev = dev.map_err(|e| e.to_string())?;
        let name = dev.get_friendlyname().map_err(|e| e.to_string())?;
        if name.to_lowercase().contains(&needle) {
            return Ok(dev);
        }
    }
    Err(format!("No output device with \"{}\" in its name", name_contains))
}

fn open_exclusive(device: &Device, name: &str, sample_rate: u32, period_ms: Option<f64>) -> Result<Stream, String> {
    let probe = device.get_iaudioclient().map_err(|e| e.to_string())?;
    let (_default_period, min_period) = probe.get_device_period().map_err(|e| e.to_string())?;
    let candidates = [
        (24usize, 24usize, SampleKind::I24, "24-bit"),
        (16, 16, SampleKind::I16, "16-bit"),
    ];
    let mut last_err = String::from("no supported exclusive format");
    for (store, valid, kind, label) in candidates {
        let wanted = WaveFormat::new(store, valid, SampleType::Int, sample_rate as usize, RING_CHANNELS, None);
        let fmt = match probe.is_supported_exclusive_with_quirks(&wanted) {
            Ok(f) => f,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        let want_hns = period_ms
            .map(|ms| (ms * 10_000.0) as i64)
            .unwrap_or(min_period)
            .max(min_period);
        let mut client = device.get_iaudioclient().map_err(|e| e.to_string())?;
        let period = client
            .calculate_aligned_period_near(want_hns, Some(128), &fmt)
            .unwrap_or(want_hns);
        let mode = StreamMode::EventsExclusive { period_hns: period };
        match client.initialize_client(&fmt, Direction::Render, mode, None) {
            Ok(()) => {
                let buffer_frames = client.get_buffer_size().map_err(|e| e.to_string())?;
                let info = Info {
                    device_name: name.to_string(),
                    exclusive: true,
                    sample_rate,
                    device_channels: RING_CHANNELS as u32,
                    period_frames: buffer_frames,
                    buffer_frames,
                    format: label.to_string(),
                    note: String::new(),
                };
                return Ok(Stream {
                    client,
                    kind,
                    device_channels: RING_CHANNELS,
                    blockalign: fmt.get_blockalign() as usize,
                    info,
                });
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    Err(last_err)
}

fn open_shared(device: &Device, name: &str, why_not_exclusive: &str) -> Result<Stream, String> {
    let mut client = device.get_iaudioclient().map_err(|e| e.to_string())?;
    let mix = client.get_mixformat().map_err(|e| e.to_string())?;
    let (default_period, _min) = client.get_device_period().map_err(|e| e.to_string())?;
    let kind = match (mix.get_subformat(), mix.get_bitspersample()) {
        (Ok(SampleType::Float), 32) => SampleKind::F32,
        (Ok(SampleType::Int), 16) => SampleKind::I16,
        (Ok(SampleType::Int), 24) => SampleKind::I24,
        _ => return Err("Unsupported shared-mode sample format".into()),
    };
    let mode = StreamMode::EventsShared {
        autoconvert: false,
        buffer_duration_hns: default_period,
    };
    client
        .initialize_client(&mix, Direction::Render, mode, None)
        .map_err(|e| e.to_string())?;
    let buffer_frames = client.get_buffer_size().map_err(|e| e.to_string())?;
    let rate = mix.get_samplespersec();
    let info = Info {
        device_name: name.to_string(),
        exclusive: false,
        sample_rate: rate,
        device_channels: mix.get_nchannels() as u32,
        period_frames: (default_period as f64 / 10_000_000.0 * rate as f64).round() as u32,
        buffer_frames,
        format: "shared".to_string(),
        note: format!("Low-latency mode unavailable: {}", why_not_exclusive),
    };
    Ok(Stream {
        client,
        kind,
        device_channels: mix.get_nchannels() as usize,
        blockalign: mix.get_blockalign() as usize,
        info,
    })
}

fn run(stream: Stream, ring: Arc<Ring>, stop: Arc<AtomicBool>, ready: mpsc::Sender<Result<Info, String>>) {
    let Stream { client, kind, device_channels, blockalign, info } = stream;
    let setup = (|| -> Result<_, String> {
        let event = client.set_get_eventhandle().map_err(|e| e.to_string())?;
        let render = client.get_audiorenderclient().map_err(|e| e.to_string())?;
        Ok((event, render))
    })();
    let (event, render) = match setup {
        Ok(v) => v,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };

    let max_frames = info.buffer_frames as usize;
    let info_period_secs = info.period_frames.max(1) as f64 / info.sample_rate.max(1) as f64;
    let mut floats = vec![0f32; max_frames * RING_CHANNELS];
    let mut bytes = vec![0u8; max_frames * blockalign];

    // Start with a buffer of silence so playback begins cleanly.
    let prefill = client.get_available_space_in_frames().unwrap_or(0) as usize;
    let prefill = prefill.min(max_frames);
    if prefill > 0 {
        let _ = render.write_to_device(&bytes[..prefill * blockalign], None);
    }
    if let Err(e) = client.start_stream() {
        let _ = ready.send(Err(e.to_string()));
        return;
    }
    boost_current_thread();
    let _ = ready.send(Ok(info));

    let late_after = std::time::Duration::from_secs_f64(2.0 * info_period_secs);
    let mut last_wake = std::time::Instant::now();
    while !stop.load(Ordering::Acquire) {
        if event.wait_for_event(1000).is_err() {
            break; // device stopped delivering: treat as lost
        }
        let woke = std::time::Instant::now();
        if woke.duration_since(last_wake) > late_after {
            ring.late_wakes.fetch_add(1, Ordering::Relaxed);
        }
        last_wake = woke;
        let space = match client.get_available_space_in_frames() {
            Ok(s) => (s as usize).min(max_frames),
            Err(_) => break,
        };
        if space < max_frames {
            ring.short_writes.fetch_add(1, Ordering::Relaxed);
        }
        if space == 0 {
            continue;
        }
        ring.frames_out.fetch_add(space as u64, Ordering::Relaxed);
        let want = space * RING_CHANNELS;
        let got = ring.pop(&mut floats[..want]);
        if got < want {
            for s in &mut floats[got..want] {
                *s = 0.0;
            }
            if ring.primed.load(Ordering::Acquire) {
                ring.underruns.fetch_add(1, Ordering::Relaxed);
            }
        }
        convert(&floats[..want], RING_CHANNELS, &mut bytes[..space * blockalign], device_channels, kind);
        if render.write_to_device(&bytes[..space * blockalign], None).is_err() {
            break;
        }
    }
    let _ = client.stop_stream();
    ring.lost.store(true, Ordering::Release);
    ring.wake();
}

pub fn open(name_contains: &str, sample_rate: u32, ring_frames: usize, period_ms: Option<f64>) -> Result<Opened, String> {
    keep_process_realtime();
    let ring = Arc::new(Ring::new(ring_frames * RING_CHANNELS));
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel::<Result<Info, String>>();
    let name_contains = name_contains.to_string();
    let (ring_t, stop_t) = (ring.clone(), stop.clone());

    let handle = std::thread::Builder::new()
        .name("dj-audio-out".into())
        .spawn(move || {
            let _ = initialize_mta();
            let opened = (|| -> Result<Stream, String> {
                let device = find_device(&name_contains)?;
                let name = device.get_friendlyname().map_err(|e| e.to_string())?;
                match open_exclusive(&device, &name, sample_rate, period_ms) {
                    Ok(s) => Ok(s),
                    Err(why) => open_shared(&device, &name, &why),
                }
            })();
            match opened {
                Ok(stream) => run(stream, ring_t, stop_t, tx),
                Err(e) => {
                    let _ = tx.send(Err(e));
                }
            }
        })
        .map_err(|e| e.to_string())?;

    match rx.recv() {
        Ok(Ok(info)) => Ok(Opened { info, ring, stop, handle: Some(handle) }),
        Ok(Err(e)) => {
            let _ = handle.join();
            Err(e)
        }
        Err(_) => {
            let _ = handle.join();
            Err("Audio thread ended before the device opened".into())
        }
    }
}
