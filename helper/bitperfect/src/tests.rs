//! The whole way with upstream's silent device, which can record what reaches it: file -> decoder -> ring -> output stream.
//! The files are made here (WAV), so the samples that must arrive are known exactly.

use std::{path::PathBuf, sync::Mutex};

use hummingbird_output::devices::builtin::dummy::{install_capture, uninstall_capture};

use crate::player::{Player, State};

/// The capture is one global sink: one test at a time.
static ONE: Mutex<()> = Mutex::new(());

fn wav(name: &str, rate: u32, channels: u16, bits: u16, samples: &[i32]) -> PathBuf {
    let bytes = usize::from(bits / 8);
    let data: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()[..bytes].to_vec()).collect();
    let block = u32::from(channels) * bytes as u32;
    let mut file = Vec::new();
    file.extend_from_slice(b"RIFF");
    file.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
    file.extend_from_slice(b"WAVEfmt ");
    file.extend_from_slice(&16u32.to_le_bytes());
    file.extend_from_slice(&1u16.to_le_bytes());
    file.extend_from_slice(&channels.to_le_bytes());
    file.extend_from_slice(&rate.to_le_bytes());
    file.extend_from_slice(&(rate * block).to_le_bytes());
    file.extend_from_slice(&(block as u16).to_le_bytes());
    file.extend_from_slice(&bits.to_le_bytes());
    file.extend_from_slice(b"data");
    file.extend_from_slice(&(data.len() as u32).to_le_bytes());
    file.extend_from_slice(&data);
    let path = std::env::temp_dir().join(format!("dreepy-output-{}-{name}.wav", std::process::id()));
    std::fs::write(&path, file).unwrap();
    path
}

/// Full-range noise, so a lost bit anywhere shows.
fn noise(n: usize, bits: u16) -> Vec<i32> {
    let mut s = 0x1234_5678u32;
    (0..n)
        .map(|_| {
            s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (s as i32) >> (32 - bits)
        })
        .collect()
}

fn play_to_end(player: &mut Player) {
    for _ in 0..20_000 {
        player.step();
        let status = player.status();
        assert!(status.error.is_none(), "{}", status.error.map(|e| e.message).unwrap_or_default());
        if status.state == State::Ended {
            return;
        }
    }
    panic!("the song did not end");
}

fn player() -> Player {
    // SAFETY: the tests that set this hold ONE
    unsafe { std::env::set_var("DREEPY_OUTPUT_DUMMY", "1") };
    unsafe { std::env::set_var("HB_DUMMY_BIT_FORMAT", "S32") };
    Player::new().unwrap()
}

fn expect(samples: &[i32], bits: u16, channels: usize, channel: usize) -> Vec<f64> {
    let scale = f64::from(1u32 << (bits - 1));
    samples.iter().skip(channel).step_by(channels).map(|&s| f64::from(s) / scale).collect()
}

#[test]
fn every_sample_of_a_24_bit_song_arrives_unchanged() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    unsafe { std::env::set_var("HB_DUMMY_SAMPLE_RATE", "96000") };
    let samples = noise(96_000 * 2, 24);
    let path = wav("24", 96_000, 2, 24, &samples);
    let mut player = player();
    let capture = install_capture();
    player.load("a".into(), &path, 0.0, true, None);
    play_to_end(&mut player);
    uninstall_capture();
    let got = capture.lock().unwrap();
    for ch in 0..2 {
        assert_eq!(got[ch], expect(&samples, 24, 2, ch));
    }
    let status = player.status();
    assert!((status.position - 1.0).abs() < 1e-9, "{}", status.position);
    assert!((status.duration - 1.0).abs() < 1e-9);
    // the silent device is not the exclusive provider, and says so
    assert_eq!(status.bit_perfect, Some(false));
    assert_eq!(status.reason, Some("Not in exclusive mode"));
    std::fs::remove_file(path).ok();
}

#[test]
fn a_gain_for_live_sound_never_touches_a_song() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    unsafe { std::env::set_var("HB_DUMMY_SAMPLE_RATE", "96000") };
    let samples = noise(96_000 * 2, 24);
    let path = wav("strict", 96_000, 2, 24, &samples);
    let mut player = player();
    player.live_open("a".into(), 96_000, None);
    let open = player.status().open;
    player.live_gain(open, -30.0, true);
    let capture = install_capture();
    player.load("b".into(), &path, 0.0, true, None);
    assert!(!player.status().gain_wanted);
    player.live_gain(player.status().open, -30.0, true);
    play_to_end(&mut player);
    uninstall_capture();
    let got = capture.lock().unwrap();
    for ch in 0..2 {
        assert_eq!(got[ch], expect(&samples, 24, 2, ch));
    }
    std::fs::remove_file(path).ok();
}

#[test]
fn a_start_position_and_a_seek_land_on_the_exact_sample() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    unsafe { std::env::set_var("HB_DUMMY_SAMPLE_RATE", "44100") };
    let samples = noise(44_100 * 4 * 2, 16);
    let path = wav("seek", 44_100, 2, 16, &samples);
    let mut player = player();
    let capture = install_capture();
    player.load("a".into(), &path, 1.5, true, None);
    play_to_end(&mut player);
    let from = (1.5 * 44_100.0) as usize;
    assert_eq!(capture.lock().unwrap()[0], expect(&samples, 16, 2, 0)[from..]);

    capture.lock().unwrap().iter_mut().for_each(Vec::clear);
    player.seek(3.25);
    assert_eq!(player.status().state, State::Paused);
    player.play();
    play_to_end(&mut player);
    uninstall_capture();
    let from = (3.25 * 44_100.0) as usize;
    assert_eq!(capture.lock().unwrap()[1], expect(&samples, 16, 2, 1)[from..]);
    std::fs::remove_file(path).ok();
}

#[test]
fn a_mono_song_goes_to_both_sides_of_a_stereo_device() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    unsafe { std::env::set_var("HB_DUMMY_SAMPLE_RATE", "48000") };
    let samples = noise(4_800, 16);
    let path = wav("mono", 48_000, 1, 16, &samples);
    let mut player = player();
    let capture = install_capture();
    player.load("a".into(), &path, 0.0, true, None);
    play_to_end(&mut player);
    uninstall_capture();
    let got = capture.lock().unwrap();
    assert_eq!(got[0], expect(&samples, 16, 1, 0));
    assert_eq!(got[1], got[0]);
    std::fs::remove_file(path).ok();
}

#[test]
fn a_rate_the_device_cannot_do_and_a_broken_file_are_refused() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    unsafe { std::env::set_var("HB_DUMMY_SAMPLE_RATE", "44100") };
    let path = wav("rate", 192_000, 2, 16, &noise(200, 16));
    let mut player = player();
    player.load("a".into(), &path, 0.0, true, None);
    assert_eq!(player.status().error.map(|e| e.code), Some("unsupported-format"));
    assert_eq!(player.status().state, State::Failed);

    std::fs::write(&path, b"not a song").unwrap();
    player.load("b".into(), &path, 0.0, true, None);
    assert_eq!(player.status().error.map(|e| e.code), Some("unsupported-song"));

    // a chosen device that is not there is never replaced by another one
    let path2 = wav("dev", 44_100, 2, 16, &noise(200, 16));
    player.load("c".into(), &path2, 0.0, true, Some("gone".into()));
    assert_eq!(player.status().error.map(|e| e.code), Some("device-missing"));
    std::fs::remove_file(path).ok();
    std::fs::remove_file(path2).ok();
}

/// Live sound through the player into the fake device, in real time.
mod live {
    use std::{
        sync::atomic::{AtomicU32, Ordering},
        thread,
        time::{Duration, Instant},
    };

    use super::ONE;
    use crate::player::{Player, State};

    fn player(spec: &str) -> Player {
        // SAFETY: the tests that set this hold ONE
        unsafe { std::env::set_var("DREEPY_OUTPUT_DUMMY", spec) };
        Player::new().unwrap()
    }

    static TONE: AtomicU32 = AtomicU32::new(0);

    /// What the helper does once the program says it wants the gain.
    fn gain(p: &mut Player, db: f64) {
        let open = p.status().open;
        p.live_gain(open, db, false);
    }

    /// Feeds 10 ms chunks of a tone on a steady clock while the player runs.
    fn run(player: &mut Player, seconds: f64, send: bool) {
        let start = Instant::now();
        let mut sent = 0u32;
        while start.elapsed().as_secs_f64() < seconds {
            while send && f64::from(sent) * 0.01 <= start.elapsed().as_secs_f64() {
                // one tone over every call, so a click would be the program's
                let n = TONE.fetch_add(1, Ordering::Relaxed);
                let chunk: Vec<f32> = (0..480).flat_map(|i| [((n * 480 + i) as f32 * 0.13).sin() * 0.5; 2]).collect();
                player.live_pcm(&chunk);
                sent += 1;
            }
            player.step();
            thread::sleep(player.wait().min(Duration::from_millis(5)));
        }
    }

    #[test]
    fn plays_reports_its_delay_and_rests() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let mut p = player("clock,ppm=200,bits=16");
        p.live_open("a".into(), 48_000, None);
        assert_eq!(p.status().state, State::Paused);
        gain(&mut p, 0.0);
        p.live_play();
        run(&mut p, 1.5, true);
        let s = p.status();
        assert_eq!((s.state, s.live, s.underruns), (State::Playing, true, 0));
        let delay = s.delay_ms.unwrap();
        println!("live delay: {delay} ms");
        assert!((60..220).contains(&delay), "{delay}");
        p.live_idle(false);
        run(&mut p, 0.4, false);
        assert_eq!(p.status().state, State::Paused);
        p.live_play();
        run(&mut p, 0.5, true);
        assert_eq!(p.status().state, State::Playing);
        p.stop();
        assert_eq!(p.status().state, State::Idle);
    }

    #[test]
    fn the_gain_is_in_force_from_the_first_sample_and_changes_without_clicks() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let path = std::env::temp_dir().join(format!("dreepy-output-{}-gain.f32", std::process::id()));
        std::fs::remove_file(&path).ok();
        let got = || -> Vec<f32> {
            std::fs::read(&path).unwrap_or_default().chunks_exact(8).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()
        };
        let peak = |a: &[f32]| a.iter().fold(0.0f32, |m, x| m.max(x.abs()));
        let mut p = player(&format!("clock,bits=32,capture={}", path.display()));
        p.live_open("a".into(), 48_000, None);
        assert!(p.status().gain_wanted && p.status().endpoint.as_deref() == Some("fake"));
        p.live_play();
        // nothing is let out before the gain is known, and a gain for another opening does not count
        let open = p.status().open;
        p.live_gain(open + 1, 0.0, false);
        run(&mut p, 0.3, true);
        assert!(got().is_empty() && p.status().gain_wanted);
        gain(&mut p, -18.0);
        run(&mut p, 0.6, true);
        let level = 0.5 * 10f32.powf(-18.0 / 20.0);
        assert!((peak(&got()) - level).abs() < level * 0.01, "{}", peak(&got()));
        let from = got().len();
        gain(&mut p, -30.0);
        run(&mut p, 0.6, true);
        let after = got();
        let low = 0.5 * 10f32.powf(-30.0 / 20.0);
        assert!((peak(&after[after.len() - 4800..]) - low).abs() < low * 0.01);
        let step = after[from..].windows(2).fold(0.0f32, |m, w| m.max((w[1] - w[0]).abs()));
        assert!(step < level * 0.14, "{step}"); // the tone's own steepest step is 0.13 of its peak
        p.live_gain(p.status().open, 0.0, true);
        run(&mut p, 0.3, true);
        let muted = got();
        assert_eq!(peak(&muted[muted.len() - 4800..]), 0.0);
        // opened again: it asks again, and waits
        p.live_open("b".into(), 48_000, None);
        assert!(p.status().gain_wanted);
        let from = got().len();
        p.live_play();
        run(&mut p, 0.3, true);
        assert_eq!(got().len(), from);
        p.stop();
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn an_unplugged_device_fails() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let mut p = player("clock,die=0.3");
        p.live_open("a".into(), 48_000, None);
        gain(&mut p, 0.0);
        p.live_play();
        run(&mut p, 0.8, true);
        let s = p.status();
        assert_eq!((s.state, s.error.map(|e| e.code)), (State::Failed, Some("device-lost")));
    }

    #[test]
    fn a_busy_or_missing_device_fails() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let mut p = player("clock,busy");
        p.live_open("a".into(), 48_000, None);
        p.live_play();
        assert_eq!(p.status().error.map(|e| e.code), Some("device-busy"));
        let mut p = player("clock");
        p.live_open("b".into(), 48_000, Some("gone".into()));
        assert_eq!(p.status().error.map(|e| e.code), Some("device-missing"));
        // a rate the device cannot do: it runs at its own
        p.live_open("c".into(), 192_000, None);
        assert_eq!(p.status().output.map(|o| o.rate), Some(48_000));
    }
}
