//! Dreepy's hooks, through upstream's own engine and media layer, on its dummy device. No real audio device is opened.

use std::{
    f64::consts::TAU,
    ffi::OsStr,
    fs::File,
    io::{BufRead, BufReader, Write},
    net::UdpSocket,
    path::Path,
    process::{Command, Stdio},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use dreepy_core::{
    combined_response_db,
    head::{Facing, Mounting, Quat},
};

use crate::{
    devices::builtin::dummy,
    media::{
        metadata::Metadata,
        pipeline::{AudioBlock, DecodeResult},
        traits::MediaProvider,
    },
    playback::tests::harness::{
        configure_dummy_device, engine_lock, engine_playing, run_to_eof, write_wav_f32,
    },
    playback::thread::audio_engine::EngineCycleResult,
    settings::equalizer::{EqBandKind, EqBandSettings, EqualizerSettings},
    test_support::TestDir,
};

use super::{
    atmos,
    head::{self, Status},
    library_mode::{self, Opened, Output, judge, refusal},
    measure, state, tags, ui,
};

const RATE: u32 = 48_000;
const FRAMES: usize = 48_000;
/// `shared/fixtures/openjoc/joc.m4a` with its sample times put right (1536 a packet; the original says 1).
const M4A: &[u8] = include_bytes!("testdata/joc.m4a");

/// Dreepy's state is global: one test at a time (upstream's engine tests included), and it is left off.
struct Fresh {
    dir: TestDir,
    _lock: MutexGuard<'static, ()>,
}

impl Drop for Fresh {
    fn drop(&mut self) {
        head::disconnect();
        state::set_enabled(false);
    }
}

fn fresh(name: &str) -> Fresh {
    let lock = engine_lock();
    let dir = TestDir::new(name);
    state::load(dir.path().to_path_buf());
    state::set_volume(1.0);
    Fresh { dir, _lock: lock }
}

fn sine(amplitude: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .flat_map(|i| {
            let v = (TAU * 1000.0 * i as f64 / f64::from(RATE)).sin() as f32 * amplitude;
            [v, v]
        })
        .collect()
}

/// Plays the file through the engine and gives what reached the device.
fn play(path: &std::path::Path) -> Vec<Vec<f64>> {
    configure_dummy_device(RATE, "F32", 2);
    let capture = dummy::install_capture();
    let mut engine = engine_playing(path);
    run_to_eof(&mut engine, 100_000);
    engine.stop();
    dummy::uninstall_capture();
    let planes = capture.lock().unwrap().clone();
    planes
}

fn rms(x: &[f64]) -> f64 {
    (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt()
}

#[test]
fn what_reaches_the_device_is_what_the_level_math_says() {
    let t = fresh("dreepy-engine");
    let path = t.dir.join("sine.wav");
    write_wav_f32(&path, RATE, 2, &sine(0.1, FRAMES));
    // an untagged song at full volume sits where nothing is boosted: 12 dB of preamp brings it below
    state::update(|s| s.preamp_db = -12.0);

    let planes = play(&path);
    let result = state::view().unwrap().result;
    let filters: Vec<_> = result
        .fixed
        .iter()
        .chain(result.groups.iter().flat_map(|g| &g.filters))
        .copied()
        .collect();
    // the fallback gain and the preamp, and the boost for how far below flat that is
    assert_eq!(result.replay_gain_db, -20.0);
    assert_eq!(result.below_flat_db, 12.0);
    assert!(result.groups[0].boost_db > 3.0);
    let want = result.replay_gain_db
        + result.clip_cut_db
        + result.cap_cut_db
        + result.player_volume_db
        + combined_response_db(filters, vec![1000.0], f64::from(RATE))[0];
    assert_eq!(planes[0].len(), FRAMES);
    let got = 20.0 * (rms(&planes[0][FRAMES / 2..]) / (0.1 / 2f64.sqrt())).log10();
    assert!((got - want).abs() < 0.05, "{got} dB is not {want} dB");
    assert!(state::audible());
}

#[test]
fn hummingbirds_equalizer_does_nothing_while_dreepy_is_on() {
    let t = fresh("dreepy-their-eq");
    let path = t.dir.join("sine.wav");
    write_wav_f32(&path, RATE, 2, &sine(0.01, FRAMES));
    let theirs = EqualizerSettings {
        enabled: true,
        bands: vec![EqBandSettings { kind: EqBandKind::Bell, frequency: 1000.0, gain_db: 24.0, q: 1.0, enabled: true }],
        ..Default::default()
    };
    // how much louder than the file the end of it reaches the device, dB
    let gain = |eq: &EqualizerSettings| {
        configure_dummy_device(RATE, "F32", 2);
        let capture = dummy::install_capture();
        let mut engine = engine_playing(&path);
        engine.set_equalizer(eq);
        run_to_eof(&mut engine, 100_000);
        engine.stop();
        dummy::uninstall_capture();
        let planes = capture.lock().unwrap().clone();
        20.0 * (rms(&planes[0][FRAMES / 2..]) / (0.01 / 2f64.sqrt())).log10()
    };

    state::set_enabled(false);
    assert!((gain(&theirs) - 24.0).abs() < 0.5);
    state::set_enabled(true);
    state::update(|s| s.preamp_db = -12.0);
    // the song's loudness is taken before, so that both plays that are compared know it
    crate::test_support::register_test_media_providers();
    measure::adopt(measure::key(&path, None).unwrap(), measure::measure(&path).unwrap());
    let without = gain(&EqualizerSettings::default());
    let with = gain(&theirs);
    assert!((with - without).abs() < 0.05, "{with} dB is not {without} dB");
}

#[test]
fn switched_off_every_sample_is_as_it_was_and_the_volume_is_upstreams() {
    let t = fresh("dreepy-off");
    state::set_enabled(false);
    assert_eq!(super::volume(0.5), 0.5);
    assert_eq!(state::set_volume(1.0), 1.0);
    let path = t.dir.join("sine.wav");
    let source = sine(0.1, 8192);
    write_wav_f32(&path, RATE, 2, &source);
    let planes = play(&path);
    assert!(!state::audible());
    assert_eq!(planes[0].len(), 8192);
    for (i, v) in planes[0].iter().enumerate() {
        assert_eq!(*v as f32, source[i * 2]);
    }
}

#[test]
fn the_volume_control_moves_into_dreepy_and_the_boost_follows_it() {
    let _t = fresh("dreepy-volume");
    state::set_format(RATE, 2);
    assert_eq!(super::volume(1.0), 1.0);
    let loud = state::view().unwrap().result;
    // upstream applies nothing: Dreepy does
    assert_eq!(super::volume(0.1), 1.0);
    let quiet = state::view().unwrap().result;
    assert_eq!(quiet.player_volume_db, -20.0);
    assert!(quiet.below_flat_db > loud.below_flat_db);
    assert_eq!(super::volume(0.0), 1.0);
    assert_eq!(state::view().unwrap().volume_db, -60.0);
}

#[test]
fn tags_decide_the_gain_and_album_mode_takes_the_album_tags() {
    let t = fresh("dreepy-tags");
    let path = t.dir.join("song.wav");
    write_wav_f32(&path, RATE, 2, &sine(0.5, 4800));
    let metadata = Metadata {
        replaygain_track_gain: Some(-6.0),
        replaygain_track_peak: Some(0.5),
        replaygain_album_gain: Some(-4.0),
        replaygain_album_peak: Some(1.0),
        ..Metadata::default()
    };
    super::track(Some(&path), &metadata);
    let track = state::view().unwrap().result;
    assert_eq!(track.replay_gain_db, -6.0);
    state::set_prefer_album(true);
    assert_eq!(state::view().unwrap().result.replay_gain_db, -4.0);
}

#[test]
fn a_song_without_tags_is_measured_for_the_next_time() {
    let t = fresh("dreepy-measure");
    let path = t.dir.join("quiet.wav");
    write_wav_f32(&path, RATE, 2, &sine(0.1, FRAMES * 2));
    crate::test_support::register_test_media_providers();
    let measured = measure::measure(&path).unwrap();
    // a 1 kHz sine at -20 dBFS in both channels
    assert!((measured.lufs.unwrap() + 20.0).abs() < 0.2, "{measured:?}");
    assert!((measured.peak_db.unwrap() + 20.0).abs() < 0.2);

    super::track(Some(&path), &Metadata::default());
    assert_eq!(state::view().unwrap().result.replay_gain_db, -8.0);
    let key = measure::key(&path, None).unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
    while measure::get(&key).is_none() {
        assert!(std::time::Instant::now() < deadline, "not measured");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    super::track(Some(&path), &Metadata::default());
    let gain = state::view().unwrap().result.replay_gain_db;
    assert!((gain - 2.0).abs() < 0.2, "{gain}");
}

#[test]
fn a_file_with_no_tags_does_not_keep_the_gain_of_the_one_before() {
    let t = fresh("dreepy-opened");
    let tagged = t.dir.join("tagged.wav");
    let bare = t.dir.join("bare.wav");
    for path in [&tagged, &bare] {
        write_wav_f32(path, RATE, 2, &sine(0.1, 4800));
    }
    let tags = Metadata {
        replaygain_track_gain: Some(-3.0),
        ..Metadata::default()
    };
    super::track(Some(&tagged), &tags);
    // the file that is already the song keeps what its tags said
    super::opened(Some(&tagged));
    assert_eq!(state::view().unwrap().song.unwrap().track_gain_db, Some(-3.0));
    super::opened(Some(&bare));
    let song = state::view().unwrap().song.unwrap();
    assert_eq!(song.path, bare);
    assert_eq!(song.track_gain_db, None);
}

#[test]
fn an_edit_of_the_built_in_profile_makes_its_own_and_is_saved() {
    let t = fresh("dreepy-settings");
    state::update(|s| s.groups[0].filters[0].gain_db = 5.0);
    let view = state::view().unwrap();
    assert_ne!(view.settings.profile_id, dreepy_core::builtin_profile_id());
    state::load(t.dir.path().to_path_buf());
    assert_eq!(state::view().unwrap().settings, view.settings);
}

#[test]
fn an_atmos_file_is_decoded_and_others_are_left_to_upstream() {
    let t = fresh("dreepy-atmos");
    let path = t.dir.join("atmos.m4a");
    std::fs::write(&path, M4A).unwrap();
    assert!(atmos::is_atmos(&path));
    let wav = t.dir.join("plain.wav");
    write_wav_f32(&wav, RATE, 2, &sine(0.1, 480));
    assert!(!atmos::is_atmos(&wav));

    // (asked directly: the other tests have filled the provider table already; main registers this one first)
    assert!(
        atmos::AtmosProvider
            .open(File::open(&wav).unwrap(), Some(OsStr::new("m4a")))
            .is_err()
    );
    state::update(|s| s.spatial_mode = "stereo".into());
    let mut stream = atmos::AtmosProvider
        .open(File::open(&path).unwrap(), Some(OsStr::new("m4a")))
        .unwrap();
    stream.start_playback().unwrap();
    assert_eq!(stream.sample_rate().unwrap(), 48_000);
    assert_eq!(stream.channels().unwrap().count(), 2);
    let duration = stream.duration_ms().unwrap();
    assert!((200..=300).contains(&duration), "{duration} ms");

    let mut decode_all = || {
        let mut block = AudioBlock::new(stream.channels().unwrap(), 48_000).unwrap();
        let mut samples = Vec::new();
        for _ in 0..1000 {
            block.clear();
            if stream.decode_into(&mut block).unwrap() == DecodeResult::Eof {
                break;
            }
            samples.extend_from_slice(&block.planes()[0][..block.frames()]);
        }
        stream.seek(0.0).unwrap();
        samples
    };
    let first = decode_all();
    assert!(
        first.len() >= 1500 && first.iter().any(|v| *v != 0.0),
        "{}",
        first.len()
    );
    let again = decode_all();
    assert_eq!(first, again);
    // from the middle it goes on, and the position says where it is (how much comes out of this very short stream is
    // OpenJOC's: it gives 1568 frames for all eight packets and for half of them)
    stream.seek(0.128).unwrap();
    let mut block = AudioBlock::new(stream.channels().unwrap(), 48_000).unwrap();
    let mut left = 0;
    let mut at = None;
    while stream.decode_into(&mut block).unwrap() != DecodeResult::Eof {
        at.get_or_insert(block.position_ms().unwrap());
        left += block.frames();
    }
    assert_eq!(at, Some(128));
    assert!(left > 0);
}

#[test]
fn a_binaural_render_without_its_head_model_plays_in_stereo() {
    let _t = fresh("dreepy-head");
    state::update(|s| s.spatial_mode = "binaural-ku100".into());
    assert_eq!(state::atmos_config().0, "stereo");
    state::update(|s| s.spatial_mode = "binaural-dreepy".into());
    let (mode, hrtf) = state::atmos_config();
    assert_eq!(mode, "binaural-dreepy");
    assert!(hrtf.is_some());
}

#[test]
fn the_page_reads_the_boost_at_another_level_and_set_by_ear_replaces_it() {
    let _t = fresh("dreepy-ear");
    state::set_format(RATE, 2);
    let now = state::view().unwrap().result;
    // nothing is boosted at full volume, and 12 dB further down it is
    assert_eq!(now.groups[0].boost_db, 0.0);
    let down = state::boosts_at(now.level_db - 12.0);
    assert!(down["bass"] > 3.0, "{down:?}");
    state::set_boost_override(Some(std::collections::HashMap::from([(
        "bass".into(),
        4.0,
    )])));
    assert_eq!(state::view().unwrap().result.groups[0].boost_db, 4.0);
    // the start of the sliders does not count what they are set to
    assert_eq!(state::boosts_at(now.level_db - 12.0), down);
    state::set_boost_override(None);
    assert_eq!(state::view().unwrap().result.groups[0].boost_db, 0.0);
}

#[test]
fn another_atmos_render_is_taken_while_the_song_plays() {
    let t = fresh("dreepy-switch");
    let path = t.dir.join("atmos.m4a");
    std::fs::write(&path, M4A).unwrap();
    let mut stream = atmos::AtmosProvider
        .open(File::open(&path).unwrap(), Some(OsStr::new("m4a")))
        .unwrap();
    super::track(Some(&path), &Metadata::default());
    stream.start_playback().unwrap();
    let mut block = AudioBlock::new(stream.channels().unwrap(), RATE).unwrap();
    assert_eq!(
        stream.decode_into(&mut block).unwrap(),
        DecodeResult::Decoded
    );
    state::set_spatial_mode("stereo".into());
    let view = state::view().unwrap();
    assert_eq!(view.song.unwrap().render.as_deref(), Some("stereo"));
    let mut frames = 0;
    loop {
        block.clear();
        if stream.decode_into(&mut block).unwrap() == DecodeResult::Eof {
            break;
        }
        frames += block.frames();
    }
    assert!(frames > 0);
}

#[test]
fn a_head_model_of_the_users_own_is_checked_and_kept() {
    let t = fresh("dreepy-sofa");
    let dir = t.dir.join("heads");
    let bad = t.dir.join("bad.sofa");
    std::fs::write(&bad, b"not a head model").unwrap();
    assert!(ui::room::add_sofa(&dir, &bad).is_err());
    let good = t.dir.join("My head.sofa");
    std::fs::write(&good, dreepy_core::bundled_hrtf("dreepy".into()).unwrap()).unwrap();
    let id = ui::room::add_sofa(&dir, &good).unwrap();
    assert_eq!(ui::room::own_heads(&dir), vec![(id, "My head".to_string())]);
}

// ---------- head tracking ----------

/// A scripted phone: the protocol of `docs/next/SYNC_AND_HEAD.md`, its bytes written out here rather than taken from the
/// core, so that both are checked.
struct Phone {
    address: String,
    /// Degrees the head is turned left; `None` sends nothing.
    yaw: Arc<Mutex<Option<f64>>>,
    said_bye: Arc<AtomicBool>,
    leave: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl Phone {
    fn start(code: &'static str, mounting: Mounting) -> Phone {
        let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
        socket.set_read_timeout(Some(Duration::from_millis(5))).unwrap();
        let address = socket.local_addr().unwrap().to_string();
        let yaw = Arc::new(Mutex::new(Some(0.0)));
        let (said_bye, leave, stop) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
        let (y, b, l, s) = (yaw.clone(), said_bye.clone(), leave.clone(), stop.clone());
        let thread = std::thread::spawn(move || {
            let packet = |kind: u8, body: &[u8]| [&[0x44, 0x52, 0x48, 0x54, 1, kind, 0, 0][..], body].concat();
            let session = 0xA1B2_C3D4u32.to_be_bytes();
            let (mut peer, mut sequence, mut buffer) = (None, u32::MAX - 20, [0u8; 64]);
            while !s.load(Ordering::Relaxed) {
                if let Ok((n, from)) = socket.recv_from(&mut buffer) {
                    let got = &buffer[..n];
                    assert_eq!(&got[..5], &[0x44, 0x52, 0x48, 0x54, 1]);
                    match (got[5], n) {
                        (1, 14) if &got[8..] == code.as_bytes() => {
                            peer = Some(from);
                            let welcome = [&session[..], &100u16.to_be_bytes(), &[0, 0]].concat();
                            socket.send_to(&packet(2, &welcome), from).unwrap();
                        }
                        (1, 14) => drop(socket.send_to(&packet(3, &[1]), from)),
                        (4, 16) if got[8..12] == session => {
                            socket.send_to(&packet(5, &got[8..16]), from).unwrap();
                        }
                        (7, 12) if got[8..12] == session => {
                            b.store(true, Ordering::Relaxed);
                            peer = None;
                        }
                        other => panic!("unexpected {other:?}"),
                    }
                }
                let Some(to) = peer else { continue };
                if l.swap(false, Ordering::Relaxed) {
                    socket.send_to(&packet(7, &session), to).unwrap();
                    peer = None;
                    continue;
                }
                if let Some(yaw) = *y.lock().unwrap() {
                    sequence = sequence.wrapping_add(1);
                    // the phone's own north is elsewhere
                    let head = Quat::about([0.0, 0.0, 1.0], (37.0 + yaw as f64).to_radians());
                    let q = head.mul(mounting.device_to_head());
                    let mut body = [&session[..], &sequence.to_be_bytes(), &1234u64.to_be_bytes()].concat();
                    for v in [q.w, q.x, q.y, q.z] {
                        body.extend_from_slice(&(v as f32).to_be_bytes());
                    }
                    socket.send_to(&packet(6, &body), to).unwrap();
                }
            }
        });
        Phone { address, yaw, said_bye, leave, stop, thread: Some(thread) }
    }

    fn turn(&self, yaw: Option<f64>) {
        *self.yaw.lock().unwrap() = yaw;
    }
}

impl Drop for Phone {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let failed = t.join().is_err();
            if !std::thread::panicking() {
                assert!(!failed, "the scripted phone failed");
            }
        }
    }
}

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < Duration::from_secs(8), "waited for {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn yaw() -> f64 {
    head::pose().yaw_pitch_roll_deg().0
}

#[test]
fn the_head_follows_the_phone_and_eases_back() {
    let _t = fresh("dreepy-head");
    let mounting = Mounting::new(Facing::Backward, Facing::Left).unwrap();
    state::set_mounting(mounting);
    let phone = Phone::start("246810", mounting);

    head::connect(&phone.address, "000000");
    until("the refusal", || matches!(head::status(), Status::Off(Some(_))));
    assert!(!head::tracking());

    head::connect(&phone.address, "246810");
    until("the connection", || head::status() == Status::Connected);
    until("a round trip", || head::latency().is_some());
    let delay = head::latency().unwrap();
    assert!(delay.round_trip < 100.0 && delay.total() > delay.sensor + 40.0, "{delay:?}");
    assert!(head::tracking());
    assert!(head::recentre());

    // the sequence numbers wrap on the way
    phone.turn(Some(90.0));
    until("the turn", || (yaw() - 90.0).abs() < 0.1);
    phone.turn(Some(-45.0));
    until("the other turn", || (yaw() + 45.0).abs() < 0.1);
    head::recentre();
    until("straight ahead", || yaw().abs() < 0.1);

    phone.turn(Some(30.0));
    until("75 degrees", || (yaw() - 75.0).abs() < 0.1);
    phone.turn(None);
    until("the ease back", || yaw().abs() < 1.0);
    until("the silence", || head::status() == Status::Waiting);
    phone.turn(Some(30.0));
    until("the return", || head::status() == Status::Connected && (yaw() - 75.0).abs() < 0.1);

    head::disconnect();
    assert_eq!(head::status(), Status::Off(None));
    until("the bye", || phone.said_bye.load(Ordering::Relaxed));
    until("the plain render", || !head::tracking() && yaw().abs() < 0.1);

    head::connect(&phone.address, "246810");
    until("the connection", || head::status() == Status::Connected);
    phone.leave.store(true, Ordering::Relaxed);
    until("the phone leaving", || matches!(head::status(), Status::Off(Some(_))));
    until("the plain render", || !head::tracking());
}

#[test]
fn queues_are_short_only_while_a_headphone_song_is_tracked() {
    let _t = fresh("dreepy-head-queues");
    head::set_headphone_song(true);
    assert!(!head::hold_decode(100_000) && !head::hold_device(100_000, 100), "not tracking");
    head::set_headphone_song(false);
}

#[test]
fn the_phone_address_takes_its_port() {
    assert_eq!(head::phone_address("192.168.1.20").unwrap().port(), 47810);
    assert_eq!(head::phone_address("192.168.1.20:5000").unwrap().port(), 5000);
    assert!(head::phone_address("8.8.8.8").is_none());
    let mounting = Mounting::new(Facing::Left, Facing::Down).unwrap();
    let t = fresh("dreepy-head-saved");
    state::set_mounting(mounting);
    state::set_head_address("192.168.1.20".into());
    state::load(t.dir.path().to_path_buf());
    let v = state::view().unwrap();
    assert_eq!((v.mounting, v.head_address.as_str()), (mounting, "192.168.1.20"));
}

/// The whole chain against a phone: a tracked Atmos render comes out of the player's stream, as long as the plain one.
#[test]
fn an_atmos_stream_is_tracked_while_a_phone_is_connected() {
    let t = fresh("dreepy-head-atmos");
    let path = t.dir.join("song.m4a");
    std::fs::write(&path, M4A).unwrap();
    state::update(|s| s.spatial_mode = "binaural-dreepy".into());
    let all = |turn: &dyn Fn()| {
        let mut stream = atmos::AtmosProvider
            .open(File::open(&path).unwrap(), Some(OsStr::new("m4a")))
            .unwrap();
        stream.start_playback().unwrap();
        let mut block = AudioBlock::new(stream.channels().unwrap(), 48_000).unwrap();
        let (mut frames, mut calls) = (0, 0);
        loop {
            turn();
            calls += 1;
            match stream.decode_into(&mut block).unwrap() {
                DecodeResult::Eof => break,
                DecodeResult::Decoded => frames += block.frames(),
            }
        }
        (frames, calls)
    };
    let (plain, plain_calls) = all(&|| {});

    let phone = Phone::start("135790", Mounting::default());
    state::set_mounting(Mounting::default());
    head::connect(&phone.address, "135790");
    until("the connection", || head::status() == Status::Connected);
    let (tracked, tracked_calls) = all(&|| phone.turn(Some(20.0)));
    assert_eq!(tracked, plain);
    assert!(tracked_calls > plain_calls, "pieces of a few ms: {tracked_calls} {plain_calls}");
    // upstream's engine, with its queues kept short as for this song: every frame still arrives, unchanged. (Its test
    // harness cannot open Atmos files, so a WAV stands in for the sound.)
    let wav = t.dir.join("sine.wav");
    write_wav_f32(&wav, RATE, 2, &sine(0.1, FRAMES));
    state::set_track(Some(&path), &Metadata::default());
    let short = play(&wav);
    assert!(head::latency().unwrap().measured, "the short queues were in use");
    head::disconnect();
    until("the plain render", || !head::tracking());
    assert!(short[0].len() >= FRAMES, "{}", short[0].len());
    assert_eq!(short, play(&wav));
}

/// Against the app's own `HeadLink` and `HeadServer` on a computer:
/// `cd android/tools/head-phone && ../../gradlew installDist`, then
/// `DREEPY_FAKE_PHONE=<that folder>/build/install/head-phone/bin/head-phone desktop/build.sh --test -- --ignored fake_phone`.
#[test]
#[ignore = "needs the fake phone, which needs a JDK"]
fn with_the_android_fake_phone() {
    let program = std::env::var("DREEPY_FAKE_PHONE").expect("DREEPY_FAKE_PHONE");
    let _t = fresh("dreepy-head-android");
    let mut phone = Command::new(program).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut said = BufReader::new(phone.stdout.take().unwrap()).lines();
    let mut tell = phone.stdin.take().unwrap();
    let mut value = |key: &str| loop {
        let line = said.next().unwrap().unwrap();
        if let Some(v) = line.strip_prefix(key) {
            return v.trim().to_string();
        }
    };
    let code = value("CODE");
    let address = format!("127.0.0.1:{}", value("PORT"));

    state::set_mounting(Mounting::default());
    let wrong = if code == "000000" { "000001" } else { "000000" };
    head::connect(&address, wrong);
    until("the refusal", || matches!(head::status(), Status::Off(Some(_))));
    head::connect(&address, &code);
    until("the connection", || head::status() == Status::Connected);
    until("a round trip", || head::latency().is_some());
    head::recentre();
    writeln!(tell, "SPIN 90").unwrap();
    until("a turn to the left", || (30.0..150.0).contains(&yaw()));
    writeln!(tell, "SPIN -90").unwrap();
    until("back to the right", || (-150.0..-30.0).contains(&yaw()));
    writeln!(tell, "SPIN 0").unwrap();
    head::recentre();
    until("straight ahead again", || yaw().abs() < 0.1);
    writeln!(tell, "PAUSE").unwrap();
    until("the silence", || head::status() == Status::Waiting);
    // longer than the phone waits for keepalives: they must have kept the session
    std::thread::sleep(Duration::from_secs(5));
    writeln!(tell, "RESUME").unwrap();
    until("the return", || head::status() == Status::Connected);
    writeln!(tell, "STOP").unwrap();
    until("the phone's goodbye", || matches!(head::status(), Status::Off(Some(_))));
    until("the plain render", || !head::tracking());
    assert!(phone.wait().unwrap().success());
}

/// The same song as a FLAC file, from `core`'s fixtures.
const FLAC: &[u8] = include_bytes!("testdata/tone.flac");

#[test]
fn measured_songs_get_tags_only_when_asked_and_play_as_loud_after() {
    let t = fresh("dreepy-write-tags");
    let path = t.dir.path().join("tone.flac");
    std::fs::write(&path, FLAC).unwrap();
    let key = measure::key(&path, None).unwrap();
    let measured = measure::measure(&path).unwrap();
    measure::adopt(key, measured);
    assert_eq!(measure::songs(), [path.clone()]);

    // off: nothing is touched
    assert!(!state::view().unwrap().write_replay_gain);
    state::set_track(Some(&path), &Metadata::default());
    state::set_track(Some(Path::new("/elsewhere.flac")), &Metadata::default());
    tags::step(&path);
    assert_eq!(std::fs::read(&path).unwrap(), FLAC);

    state::set_track(Some(&path), &Metadata::default());
    let before = state::view().unwrap().result.replay_gain_db;
    // the worker may take the song as well: it must leave the one that plays
    state::set_write_gain(true);
    tags::step(&path);
    assert_eq!(std::fs::read(&path).unwrap(), FLAC, "the song that plays is left alone");

    state::set_track(Some(Path::new("/elsewhere.flac")), &Metadata::default());
    until("the tags", || tags::status().written == 1);
    assert_ne!(std::fs::read(&path).unwrap(), FLAC);
    // the measurement moved to the file as it is now, so what was prepared before the write plays as before
    state::set_track(Some(&path), &Metadata::default());
    assert!((state::view().unwrap().result.replay_gain_db - before).abs() < 0.01);
    // and with the tags read back, also without what was kept
    std::fs::remove_file(t.dir.path().join("dreepy-measured.json")).ok();
    measure::load(t.dir.path());
    let tagged = Metadata {
        replaygain_track_gain: Some(5.0),
        ..Metadata::default()
    };
    state::set_track(Some(Path::new("/elsewhere.flac")), &Metadata::default());
    state::set_track(Some(&path), &tagged);
    assert!((state::view().unwrap().result.replay_gain_db - before).abs() < 0.01);

    // the setting is kept
    state::load(t.dir.path().to_path_buf());
    assert!(state::view().unwrap().write_replay_gain);
    state::set_write_gain(false);
}

// ---------- Library mode (made-up outputs; the dummy device) ----------

fn output(name: &str, form: &str, bus: &str, port: &str) -> Output {
    let [name, form, bus, port] = [name, form, bus, port].map(str::to_owned);
    Output { name, form, bus, port }
}

#[test]
fn only_headphones_are_private() {
    let allowed = [
        output("Laptop", "internal", "pci", "analog-output-headphones"),
        output("Buds", "headset", "bluetooth", "headset-output"),
        output("Cans", "headphone", "bluetooth", "headphone-output"),
        output("Aid", "hearing-aid", "bluetooth", ""),
        output("Some DAC", "", "usb", "analog-output"),
        output("Some DAC", "", "usb", "iec958-stereo-output"),
        output("Buds", "", "bluetooth", ""),
    ];
    for o in &allowed {
        assert_eq!(refusal(o), None, "{o:?}");
    }
    let refused = [
        output("Laptop", "internal", "pci", "analog-output-speaker"),
        output("Laptop", "internal", "pci", "analog-output-lineout"),
        output("Monitor", "internal", "pci", "hdmi-output-0"),
        output("Room box", "speaker", "bluetooth", "speaker-output"),
        output("Car", "car", "bluetooth", ""),
        output("Telly", "tv", "usb", ""),
        output("USB Speakers", "", "usb", "analog-output"),
        output("Desk", "speaker", "usb", "analog-output"),
        output("Virtual sink", "", "", ""),
        output("Something", "", "pci", ""),
    ];
    for o in &refused {
        assert!(refusal(o).is_some(), "{o:?}");
    }
    assert!(judge(&[], "Unknown").why.is_some());
    // two places at once: one speaker is enough
    let both = [allowed[0].clone(), refused[3].clone()];
    assert_eq!(judge(&both, "x").name, "Room box");
}

/// What `pw-dump` says, cut down to what is read: a laptop's card, a Bluetooth speaker, and our stream.
fn pipewire(route: &str, default: &str, link_to: Option<u32>) -> serde_json::Value {
    let mut objects = vec![
        serde_json::json!({"id": 30, "type": "PipeWire:Interface:Device", "info": {
            "props": {"device.bus": "pci", "device.api": "alsa", "device.form-factor": "internal"},
            "params": {"Route": [
                {"direction": "Input", "device": 4, "name": "analog-input-mic"},
                {"direction": "Output", "device": 4, "name": route}]}}}),
        serde_json::json!({"id": 40, "type": "PipeWire:Interface:Node", "info": {"props": {
            "media.class": "Audio/Sink", "node.name": "card", "node.description": "Built-in Audio",
            "device.id": 30, "card.profile.device": 4}}}),
        serde_json::json!({"id": 41, "type": "PipeWire:Interface:Node", "info": {"props": {
            "media.class": "Audio/Sink", "node.name": "bluez_output.x", "node.description": "Room box",
            "device.api": "bluez5", "device.form-factor": "speaker"}}}),
        serde_json::json!({"id": 50, "type": "PipeWire:Interface:Client", "info": {"props": {"pipewire.sec.pid": 7}}}),
        serde_json::json!({"id": 51, "type": "PipeWire:Interface:Node", "info": {"props": {
            "media.class": "Stream/Output/Audio", "client.id": 50}}}),
        serde_json::json!({"id": 60, "type": "PipeWire:Interface:Metadata", "props": {"metadata.name": "default"},
            "metadata": [{"subject": 0, "key": "default.audio.sink", "value": {"name": default}}]}),
    ];
    if let Some(to) = link_to {
        objects.push(serde_json::json!({"id": 70, "type": "PipeWire:Interface:Link",
            "info": {"output-node-id": 51, "input-node-id": to}}));
    }
    serde_json::Value::Array(objects)
}

#[test]
fn pipewire_says_where_the_sound_goes() {
    let any = Opened::default();
    let verdict = |dump, device: &Opened| judge(&library_mode::parse_pipewire(&dump, 7, device), "opened").why;
    let phones = "analog-output-headphones";
    assert_eq!(verdict(pipewire(phones, "card", None), &any), None);
    // unplugged: the card moves to its speaker
    assert!(verdict(pipewire("analog-output-speaker", "card", None), &any).is_some());
    // the default is a Bluetooth speaker; a chosen card with headphones is what is asked about instead
    assert!(verdict(pipewire(phones, "bluez_output.x", None), &any).is_some());
    let chosen = Opened { uid: "pipewire:card".into(), name: "Built-in Audio".into(), chosen: true };
    assert_eq!(verdict(pipewire(phones, "bluez_output.x", None), &chosen), None);
    // wherever our stream is linked counts, also when the user moved it
    assert!(verdict(pipewire(phones, "card", Some(41)), &chosen).is_some());
    assert_eq!(verdict(pipewire(phones, "bluez_output.x", Some(40)), &any), None);
    assert!(verdict(pipewire(phones, "card", Some(999)), &any).is_some());
    assert!(verdict(serde_json::json!([]), &any).is_some());
}

#[test]
fn mac_says_where_the_sound_goes() {
    let report = |source: &str, transport: &str| {
        serde_json::json!({"SPAudioDataType": [{"_items": [{"_name": "Out", "coreaudio_default_audio_output_device": "spaudio_yes",
            "coreaudio_output_source": source, "coreaudio_device_transport": format!("coreaudio_device_type_{transport}")}]}]})
    };
    let why = |r| judge(&library_mode::parse_mac(&r, &Opened::default()), "Out").why;
    assert_eq!(why(report("Headphones", "builtin")), None);
    assert!(why(report("MacBook Speakers", "builtin")).is_some());
    assert_eq!(why(report("", "bluetooth")), None);
    assert!(why(report("", "hdmi")).is_some());
    assert!(why(serde_json::json!({})).is_some());
}

#[test]
fn library_mode_lets_nothing_reach_a_speaker() {
    let t = fresh("dreepy-library");
    state::set_enabled(false);
    let path = t.dir.join("sine.wav");
    write_wav_f32(&path, RATE, 2, &sine(0.1, 8192));
    library_mode::set_fake_outputs(vec![output("Laptop speakers", "speaker", "pci", "")]);
    state::set_library_mode(true);

    configure_dummy_device(RATE, "F32", 2);
    let capture = dummy::install_capture();
    let mut engine = engine_playing(&path);
    for _ in 0..200 {
        // the short file is decoded to its end meanwhile; the harness is told as the player would be
        if engine.process_cycle() == EngineCycleResult::SourceEof {
            engine.finish_playback();
        }
        std::thread::sleep(Duration::from_micros(200));
    }
    assert!(capture.lock().unwrap().iter().all(Vec::is_empty), "something reached the speaker");
    assert!(super::library_refuses());
    assert!(library_mode::refused().is_some());

    // headphones are plugged in: it plays, every sample
    library_mode::set_fake_outputs(vec![output("Cans", "headphone", "usb", "")]);
    library_mode::check();
    assert!(!super::library_refuses());
    run_to_eof(&mut engine, 100_000);
    engine.stop();
    dummy::uninstall_capture();
    assert_eq!(capture.lock().unwrap()[0].len(), 8192);

    // the choice is kept; switched off, any output plays
    state::load(t.dir.path().to_path_buf());
    assert!(library_mode::on() && state::view().unwrap().library_mode);
    state::set_library_mode(false);
    library_mode::set_fake_outputs(Vec::new());
    assert!(library_mode::may_play());
}
