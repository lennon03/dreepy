//! Dreepy's hooks, through upstream's own engine and media layer, on its dummy device. No real audio device is opened.

use std::{f64::consts::TAU, ffi::OsStr, fs::File, sync::MutexGuard};

use dreepy_core::combined_response_db;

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
    test_support::TestDir,
};

use super::{atmos, measure, state, ui};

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
