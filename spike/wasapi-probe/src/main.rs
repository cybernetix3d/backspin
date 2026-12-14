// Throwaway probe: what output latency can the FLX4 really do on Windows?
// Plays silence only.
use std::time::{Duration, Instant};
use wasapi::*;

type Res<T> = Result<T, Box<dyn std::error::Error>>;

fn hns_ms(hns: i64) -> f64 {
    hns as f64 / 10_000.0
}

fn find_flx4() -> Res<Device> {
    let enumerator = DeviceEnumerator::new()?;
    let collection = enumerator.get_device_collection(Direction::Render)?;
    for dev in &collection {
        let dev = dev?;
        let name = dev.get_friendlyname()?;
        println!("render device: {}", name);
        if name.to_lowercase().contains("flx4") {
            return Ok(dev);
        }
    }
    Err("no FLX4 render device".into())
}

fn run_silent(client: &AudioClient, blockalign: usize, period_ms: f64, secs: u64) -> Res<()> {
    let h_event = client.set_get_eventhandle()?;
    let render = client.get_audiorenderclient()?;
    let buffer = client.get_buffer_size()?;
    println!("  buffer size: {} frames", buffer);
    if let Ok(lat) = client.get_stream_latency() {
        println!("  stream latency (reported): {:.2} ms", hns_ms(lat));
    }
    let zeros = vec![0u8; buffer as usize * blockalign];
    let space = client.get_available_space_in_frames()? as usize;
    render.write_to_device(&zeros[..space * blockalign], None)?;
    client.start_stream()?;
    let start = Instant::now();
    let mut last = Instant::now();
    let (mut events, mut late, mut max_gap, mut frames) = (0u32, 0u32, 0f64, 0usize);
    while start.elapsed() < Duration::from_secs(secs) {
        if h_event.wait_for_event(1000).is_err() {
            println!("  event wait failed");
            break;
        }
        let gap = last.elapsed().as_secs_f64() * 1000.0;
        last = Instant::now();
        events += 1;
        if events > 10 {
            if gap > max_gap {
                max_gap = gap;
            }
            if gap > period_ms * 2.0 {
                late += 1;
            }
        }
        let space = client.get_available_space_in_frames()? as usize;
        if space > 0 {
            render.write_to_device(&zeros[..space * blockalign], None)?;
            frames += space;
        }
    }
    client.stop_stream()?;
    let avg = if events > 0 { frames as f64 / events as f64 } else { 0.0 };
    println!(
        "  ran {}s: {} wakeups, avg {:.0} frames each, longest gap {:.2} ms, late wakeups {}",
        secs, events, avg, max_gap, late
    );
    Ok(())
}

fn main() -> Res<()> {
    initialize_mta().ok()?;
    let device = find_flx4()?;
    println!("USING: {}", device.get_friendlyname()?);

    let client = device.get_iaudioclient()?;
    let mix = client.get_mixformat()?;
    println!(
        "mix format: {} ch, {} Hz, {} bit ({} valid), {:?}",
        mix.get_nchannels(),
        mix.get_samplespersec(),
        mix.get_bitspersample(),
        mix.get_validbitspersample(),
        mix.get_subformat()
    );
    let (def_p, min_p) = client.get_device_period()?;
    println!("device period: default {:.2} ms, minimum {:.2} ms", hns_ms(def_p), hns_ms(min_p));
    let rate = mix.get_samplespersec() as f64;

    println!("\n== exclusive format support ==");
    let mut exclusive_fmt: Option<WaveFormat> = None;
    for ch in [4usize, 2] {
        for (store, valid, st, label) in [
            (16usize, 16usize, SampleType::Int, "16-bit int"),
            (24, 24, SampleType::Int, "24-bit packed int"),
            (32, 24, SampleType::Int, "24-in-32 int"),
            (32, 32, SampleType::Int, "32-bit int"),
            (32, 32, SampleType::Float, "32-bit float"),
        ] {
            for sr in [48000usize, 44100] {
                let fmt = WaveFormat::new(store, valid, st, sr, ch, None);
                match client.is_supported_exclusive_with_quirks(&fmt) {
                    Ok(ok) => {
                        println!("  {} ch {} Hz {}: SUPPORTED", ch, sr, label);
                        if exclusive_fmt.is_none() && ch == 4 && sr == 48000 {
                            exclusive_fmt = Some(ok);
                        }
                    }
                    Err(_) => println!("  {} ch {} Hz {}: no", ch, sr, label),
                }
            }
        }
    }

    println!("\n== shared mode, low-latency (IAudioClient3) ==");
    match client.get_shared_mode_engine_period(&mix) {
        Ok(p) => {
            println!(
                "  engine period frames: default {}, min {}, max {}, fundamental {}  (min = {:.2} ms)",
                p.default,
                p.min,
                p.max,
                p.fundamental,
                p.min as f64 / rate * 1000.0
            );
            let mut c = device.get_iaudioclient()?;
            match c.initialize_shared_audio_stream(&mix, TimingMode::Events, p.min) {
                Ok(()) => {
                    let period_ms = p.min as f64 / rate * 1000.0;
                    if let Err(e) = run_silent(&c, mix.get_blockalign() as usize, period_ms, 5) {
                        println!("  run failed: {}", e);
                    }
                }
                Err(e) => println!("  init failed: {}", e),
            }
        }
        Err(e) => println!("  not available: {}", e),
    }

    println!("\n== exclusive mode, event driven ==");
    match exclusive_fmt {
        None => println!("  no 4-channel 48 kHz exclusive format supported"),
        Some(fmt) => {
            for mult in [1.0f64, 2.0] {
                let mut c = device.get_iaudioclient()?;
                let want = (min_p as f64 * mult) as i64;
                let period = c.calculate_aligned_period_near(want, Some(128), &fmt).unwrap_or(want);
                println!("  trying period {:.2} ms", hns_ms(period));
                let mode = StreamMode::EventsExclusive { period_hns: period };
                match c.initialize_client(&fmt, Direction::Render, mode, None) {
                    Ok(()) => {
                        if let Err(e) = run_silent(&c, fmt.get_blockalign() as usize, hns_ms(period), 5) {
                            println!("  run failed: {}", e);
                        }
                    }
                    Err(e) => println!("  init failed: {}", e),
                }
            }
        }
    }
    Ok(())
}
