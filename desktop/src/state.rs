//! What Dreepy knows (settings, the song, the volume, the output format) and the processor it keeps up to date with it.
//!
//! The playback thread calls in through the hooks and the settings page from the UI thread. The audio itself goes through
//! `process`, which only takes the processor, never the state.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};

use dreepy_core::{
    ApplyOptions, HeadroomChain, LevelInput, MathResult, Settings, TrackLevel, compute_level,
    dsp::{MAX_CHANNELS, Shared},
    head::{Facing, Mounting},
    headroom_peak_db, original_level, settings_from_json, settings_to_json, spatial,
};
use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::media::metadata::Metadata;

use super::{atmos, head, library_mode, measure, tags};

/// The computer's volume is not read on the desktop: the boost follows the player's volume, the computer is taken to be at
/// 100 %. So the "volume limit" starts at 100, where it never cuts.
pub const VOLUME_LIMIT_PERCENT: f64 = 100.0;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Saved {
    enabled: bool,
    room_file: Option<PathBuf>,
    /// `dreepy_core::settings_to_json`, as the web version saves them.
    settings: serde_json::Value,
    /// Head tracking: the phone's address as last typed, and how the phone sits on the head.
    head_address: String,
    head_screen: String,
    head_top: String,
    /// Measured ReplayGain goes into the music files' tags.
    write_replay_gain: bool,
    /// Only headphones may be played to.
    library_mode: bool,
}

impl Default for Saved {
    fn default() -> Self {
        Saved {
            enabled: true,
            room_file: None,
            settings: serde_json::Value::Null,
            head_address: String::new(),
            head_screen: String::new(),
            head_top: String::new(),
            write_replay_gain: false,
            library_mode: false,
        }
    }
}

/// The song that is being decoded.
#[derive(Debug, Clone, Default)]
pub struct Song {
    pub path: PathBuf,
    pub track_gain_db: Option<f64>,
    pub album_gain_db: Option<f64>,
    /// linear, as in ReplayGain tags
    pub track_peak: Option<f64>,
    pub album_peak: Option<f64>,
    /// The render an Atmos song plays in; None for other songs.
    pub render: Option<String>,
    /// (LUFS, peak in dBFS) from a file whose gain tags Dreepy wrote: what it measured, exactly.
    pub written: Option<(f64, f64)>,
}

struct State {
    data_dir: PathBuf,
    saved_enabled: bool,
    room_file: Option<PathBuf>,
    room: Option<Vec<u8>>,
    pub settings: Settings,
    head_address: String,
    mounting: Mounting,
    write_replay_gain: bool,
    library_mode: bool,
    volume_db: f64,
    prefer_album: bool,
    song: Option<Song>,
    sample_rate: u32,
    last: Option<MathResult>,
    boost_override: Option<HashMap<String, f64>>,
    hold_original: bool,
    no_cap: bool,
    problem: Option<String>,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
static PROCESSOR: Mutex<Option<(u32, usize, Arc<Shared>)>> = Mutex::new(None);
static ENABLED: AtomicBool = AtomicBool::new(false);
static SOURCE_CHANNELS: AtomicUsize = AtomicUsize::new(2);
/// Counts changes of the Atmos render, so that a song that plays takes the new one.
static SPATIAL: AtomicUsize = AtomicUsize::new(0);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> Option<T> {
    lock(&STATE).as_mut().map(f)
}

fn processor() -> Option<(u32, usize, Arc<Shared>)> {
    lock(&PROCESSOR).clone()
}

/// What the settings page draws.
#[derive(Clone)]
pub struct View {
    pub enabled: bool,
    pub settings: Settings,
    pub result: MathResult,
    pub song: Option<Song>,
    pub room_file: Option<PathBuf>,
    pub volume_db: f64,
    pub data_dir: PathBuf,
    pub hold_original: bool,
    pub head_address: String,
    pub mounting: Mounting,
    pub write_replay_gain: bool,
    pub library_mode: bool,
    /// The last thing that went wrong, for the page to show.
    pub problem: Option<String>,
}

pub fn view() -> Option<View> {
    with(|st| {
        let result = match &st.last {
            Some(r) => r.clone(),
            None => level(st),
        };
        View {
            enabled: st.saved_enabled,
            settings: st.settings.clone(),
            result,
            song: st.song.clone(),
            room_file: st.room_file.clone(),
            volume_db: st.volume_db,
            data_dir: st.data_dir.clone(),
            hold_original: st.hold_original,
            head_address: st.head_address.clone(),
            mounting: st.mounting,
            write_replay_gain: st.write_replay_gain,
            library_mode: st.library_mode,
            problem: st.problem.clone(),
        }
    })
}

pub fn load(data_dir: PathBuf) {
    let saved: Saved = std::fs::read(data_dir.join("dreepy.json"))
        .ok()
        .and_then(|bytes| {
            serde_json::from_slice(&bytes)
                .inspect_err(|e| warn!("Dreepy's settings file is damaged: {e}"))
                .ok()
        })
        .unwrap_or_default();
    let settings = if saved.settings.is_null() {
        dreepy_core::default_settings(Some(VOLUME_LIMIT_PERCENT))
    } else {
        settings_from_json(saved.settings.to_string(), Some(VOLUME_LIMIT_PERCENT))
    };
    measure::load(&data_dir);
    let room = saved
        .room_file
        .as_deref()
        .and_then(|p| std::fs::read(p).ok());
    let mounting = Facing::from_name(&saved.head_screen)
        .zip(Facing::from_name(&saved.head_top))
        .and_then(|(screen, top)| Mounting::new(screen, top))
        .unwrap_or_default();
    head::set_mounting(mounting);
    ENABLED.store(saved.enabled, Ordering::Release);
    *lock(&STATE) = Some(State {
        data_dir,
        saved_enabled: saved.enabled,
        room_file: saved.room_file,
        room,
        settings,
        head_address: saved.head_address,
        mounting,
        write_replay_gain: saved.write_replay_gain,
        library_mode: saved.library_mode,
        volume_db: 0.0,
        prefer_album: false,
        song: None,
        sample_rate: 48_000,
        last: None,
        boost_override: None,
        hold_original: false,
        no_cap: false,
        problem: None,
    });
    library_mode::set(saved.library_mode);
    if saved.write_replay_gain {
        tags::all();
    }
}

fn save(st: &mut State) {
    let saved = Saved {
        enabled: st.saved_enabled,
        room_file: st.room_file.clone(),
        settings: serde_json::from_str(&settings_to_json(st.settings.clone())).unwrap_or_default(),
        head_address: st.head_address.clone(),
        head_screen: st.mounting.screen().name().into(),
        head_top: st.mounting.top().name().into(),
        write_replay_gain: st.write_replay_gain,
        library_mode: st.library_mode,
    };
    let write = || -> anyhow::Result<()> {
        std::fs::create_dir_all(&st.data_dir)?;
        let path = st.data_dir.join("dreepy.json");
        let part = st.data_dir.join("dreepy.json.part");
        std::fs::write(&part, serde_json::to_vec_pretty(&saved)?)?;
        std::fs::rename(part, path)?;
        Ok(())
    };
    if let Err(e) = write() {
        warn!("Could not save Dreepy's settings: {e}");
        st.problem = Some(format!("Could not save the settings: {e}"));
    }
}

pub fn enabled() -> bool {
    ENABLED.load(Ordering::Acquire)
}

/// The song as `compute_level` takes it: (loudness, peak in dBFS).
fn song_level(st: &State) -> (Option<TrackLevel>, Option<f64>) {
    let Some(song) = &st.song else {
        return (None, None);
    };
    let album = st.prefer_album && song.album_gain_db.is_some();
    let (tag_gain, tag_peak) = if album {
        (song.album_gain_db, song.album_peak)
    } else {
        (song.track_gain_db, song.track_peak)
    };
    let measured = measure::key(&song.path, song.render.as_deref()).and_then(|k| measure::get(&k));
    let to_db = |peak: f64| (peak > 0.0).then(|| 20.0 * peak.log10());
    let from_measure = |m: measure::SongLoudness| TrackLevel {
        track_gain_db: m.lufs.map(|l| dreepy_core::reference_lufs() - l),
        loudness_lufs: m.lufs,
    };
    // the file says what Dreepy measured (other players read R128, used in Opus, to another reference)
    if let (None, false, Some((lufs, peak))) = (&song.render, album, song.written) {
        let level = from_measure(measure::SongLoudness {
            lufs: Some(lufs),
            peak_db: Some(peak),
        });
        return (Some(level), Some(peak));
    }
    match &song.render {
        // an Atmos song: the gain of the render that plays, or a guarded stand-in until it is measured
        Some(render) => match measured {
            Some(m) => (Some(from_measure(m)), m.peak_db),
            None => {
                let gain = spatial::spatial_gain(tag_gain, None, render).gain_db;
                let level = TrackLevel {
                    track_gain_db: Some(gain),
                    loudness_lufs: None,
                };
                (Some(level), None)
            }
        },
        None => match (tag_gain, measured) {
            (Some(gain), _) => {
                let level = TrackLevel {
                    track_gain_db: Some(gain),
                    loudness_lufs: None,
                };
                (Some(level), tag_peak.and_then(to_db))
            }
            (None, Some(m)) => (
                Some(from_measure(m)),
                m.peak_db.or(tag_peak.and_then(to_db)),
            ),
            (None, None) => (Some(TrackLevel::default()), tag_peak.and_then(to_db)),
        },
    }
}

/// True when the song that plays is rendered for headphones already: no room on top of it.
fn for_headphones(st: &State) -> bool {
    st.song
        .as_ref()
        .and_then(|s| s.render.as_deref())
        .is_some_and(|r| spatial::hrtf_of(r).is_some())
}

/// What `compute_level` gets now, with `settings` in place of the saved ones.
fn input(st: &State, mut settings: Settings) -> LevelInput {
    settings.player_volume_db = st.volume_db;
    let (track, peak) = song_level(st);
    let chain = HeadroomChain {
        lab_gain: false,
        convolution: st.room.is_some() && !for_headphones(st),
        multichannel: SOURCE_CHANNELS.load(Ordering::Relaxed) > 2,
    };
    LevelInput {
        system_volume_db: dreepy_core::unread_system_db(settings.clone()),
        settings,
        track,
        sample_rate: f64::from(st.sample_rate),
        silent: false,
        peak_db: Some(headroom_peak_db(peak, chain)),
        no_cap: st.no_cap,
        dac_db: None,
        boost_override: st.boost_override.clone(),
    }
}

fn level(st: &State) -> MathResult {
    let result = compute_level(input(st, st.settings.clone()));
    if st.hold_original {
        original_level(result)
    } else {
        result
    }
}

/// What the chain would do at another level at the ear, without "Set by ear" and the volume limit (the graphs). `volume_eq`
/// switches the boost on or off; None leaves it as set.
pub fn result_at(level_db: f64, volume_eq: Option<bool>) -> Option<MathResult> {
    with(|st| {
        let mut settings = st.settings.clone();
        if let Some(on) = volume_eq {
            settings.volume_eq_enabled = on;
        }
        let mut at = input(st, settings);
        at.boost_override = None;
        at.no_cap = true;
        let base = compute_level(at.clone()).level_db;
        at.system_volume_db += level_db - base;
        compute_level(at)
    })
}

/// The boost the groups have at another level (Set by ear: where its sliders start).
pub fn boosts_at(level_db: f64) -> HashMap<String, f64> {
    result_at(level_db, Some(true))
        .map(|r| r.groups.into_iter().map(|g| (g.id, g.boost_db)).collect())
        .unwrap_or_default()
}

/// Works the level out again and gives it to the processor.
fn recompute(st: &mut State) {
    head::set_headphone_song(for_headphones(st));
    let result = level(st);
    if let Some((_, _, p)) = processor() {
        p.set_convolution_enabled(!for_headphones(st) && !st.hold_original);
        p.apply(
            &result,
            ApplyOptions {
                apply_volume: true,
                apply_replay_gain: true,
            },
        );
    }
    st.last = Some(result);
}

fn load_room(st: &mut State, p: &Shared) {
    if let Err(e) = p.set_impulse_response(st.room.as_deref()) {
        warn!("Dreepy's room file: {e}");
        st.problem = Some(e.to_string());
    }
}

pub fn set_format(sample_rate: u32, channels: usize) {
    if sample_rate == 0 || channels == 0 || channels > MAX_CHANNELS {
        return;
    }
    if processor().is_some_and(|(r, c, _)| r == sample_rate && c == channels) {
        return;
    }
    let p = Shared::new(sample_rate, channels as u32);
    *lock(&PROCESSOR) = Some((sample_rate, channels, p.clone()));
    head::set_rate(sample_rate);
    with(|st| {
        st.sample_rate = sample_rate;
        load_room(st, &p);
        recompute(st);
    });
}

pub fn set_source_channels(channels: usize) {
    if SOURCE_CHANNELS.swap(channels, Ordering::Relaxed) != channels {
        with(recompute);
    }
}

pub fn process(planes: &mut [Vec<f64>], frames: usize) {
    if !enabled() {
        return;
    }
    let Some((_, channels, p)) = processor() else {
        return;
    };
    if planes.len() != channels || planes.iter().any(|plane| plane.len() < frames) {
        return;
    }
    let mut refs: [&mut [f64]; MAX_CHANNELS] = std::array::from_fn(|_| <&mut [f64]>::default());
    for (r, plane) in refs.iter_mut().zip(planes.iter_mut()) {
        *r = &mut plane[..frames];
    }
    p.process_planar(&mut refs[..channels]);
}

pub fn audible() -> bool {
    enabled() && processor().is_some_and(|(_, _, p)| !p.is_transparent())
}

pub fn set_volume(gain: f64) -> f64 {
    with(|st| {
        st.volume_db = if gain > 0.0 {
            (20.0 * gain.log10()).clamp(-60.0, 0.0)
        } else {
            -60.0
        };
        recompute(st);
    });
    if enabled() { 1.0 } else { gain }
}

pub fn set_prefer_album(prefer: bool) {
    with(|st| {
        if st.prefer_album != prefer {
            st.prefer_album = prefer;
            recompute(st);
        }
    });
}

pub fn set_opened(path: Option<&Path>) {
    let unknown = with(|st| st.song.as_ref().map(|song| song.path.as_path()) != path).unwrap_or(false);
    if unknown {
        set_track(path, &Metadata::default());
    }
}

pub fn set_track(path: Option<&Path>, metadata: &Metadata) {
    let Some(path) = path else {
        return;
    };
    // outside the lock: it reads the file's header
    let atmos = atmos::is_atmos(path);
    let written = dreepy_core::tagwrite::written(path);
    with(|st| {
        let song = Song {
            path: path.to_path_buf(),
            track_gain_db: metadata.replaygain_track_gain,
            album_gain_db: metadata.replaygain_album_gain,
            track_peak: metadata.replaygain_track_peak,
            album_peak: metadata.replaygain_album_peak,
            render: atmos.then(|| render_of(st).0),
            written,
        };
        // what the tags do not say is measured in the background, for the next time
        let untagged =
            (song.track_gain_db.is_none() && song.written.is_none()) || song.render.is_some();
        if st.saved_enabled
            && untagged
            && let Some(key) = measure::key(path, song.render.as_deref())
        {
            measure::request(path, key);
        }
        st.song = Some(song);
        recompute(st);
    });
    tags::song_changed();
}

/// Where the downloaded head models are kept.
pub fn hrtf_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("dreepy-hrtf")
}

/// The render Atmos songs play in now, with its head model: the chosen one, or stereo while its head model is missing.
fn render_of(st: &State) -> (String, Option<Vec<u8>>) {
    let mode = st.settings.spatial_mode.clone();
    let Some(id) = spatial::hrtf_of(&mode).map(String::from) else {
        return (mode, None);
    };
    let file = spatial::assets()
        .into_iter()
        .find(|a| a.id == id)
        .map_or_else(|| format!("{id}.sofa"), |a| a.file);
    let bytes = spatial::bundled(&id)
        .or_else(|| std::fs::read(hrtf_dir(&st.data_dir).join(file)).ok())
        .filter(|bytes| spatial::hrtf_valid(&id, bytes));
    match bytes {
        Some(bytes) => (mode, Some(bytes)),
        None => ("stereo".into(), None),
    }
}

pub fn atmos_config() -> (String, Option<Vec<u8>>) {
    with(|st| render_of(st)).unwrap_or_else(|| ("stereo".into(), None))
}

// ---------- from the settings page ----------

/// A change to the settings: an edit of the built-in profile's sound moves to a profile of its own, then it is saved and
/// applied.
pub fn update(change: impl FnOnce(&mut Settings)) {
    with(|st| {
        change(&mut st.settings);
        let id = new_id("p");
        dreepy_core::profiles::fork_builtin(&mut st.settings, &id);
        st.problem = None;
        save(st);
        recompute(st);
    });
}

/// An id nothing else has.
pub fn new_id(prefix: &str) -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    format!("{prefix}{now:x}")
}

pub fn set_head_address(address: String) {
    with(|st| {
        st.head_address = address;
        save(st);
    });
}

pub fn set_mounting(mounting: Mounting) {
    head::set_mounting(mounting);
    with(|st| {
        st.mounting = mounting;
        save(st);
    });
}

/// The caller then gives upstream its volume and ReplayGain settings again, so they are applied by whoever should.
pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::Release);
    with(|st| {
        st.saved_enabled = on;
        save(st);
        recompute(st);
    });
}

pub fn writes_gain() -> bool {
    with(|st| st.write_replay_gain).unwrap_or(false)
}

/// True for the song that is being decoded.
pub fn playing(path: &Path) -> bool {
    with(|st| st.song.as_ref().is_some_and(|s| s.path == path)).unwrap_or(false)
}

pub fn set_library_mode(on: bool) {
    with(|st| {
        st.library_mode = on;
        save(st);
    });
    library_mode::set(on);
}

pub fn set_write_gain(on: bool) {
    with(|st| {
        st.write_replay_gain = on;
        save(st);
    });
    if on {
        tags::all();
    } else {
        tags::clear();
    }
}

pub fn set_room_file(path: Option<PathBuf>) {
    with(|st| {
        st.problem = None;
        let bytes = match &path {
            Some(p) => match std::fs::read(p) {
                Ok(bytes) => match dreepy_core::convolution::info(&bytes) {
                    Ok(_) => Some(bytes),
                    Err(e) => {
                        st.problem = Some(e.to_string());
                        return;
                    }
                },
                Err(e) => {
                    st.problem = Some(format!("Could not read the file: {e}"));
                    return;
                }
            },
            None => None,
        };
        st.room_file = path;
        st.room = bytes;
        if let Some((_, _, p)) = processor() {
            load_room(st, &p);
        }
        save(st);
        recompute(st);
    });
}

/// Set by ear: what the sliders say replaces the curves' boost until None.
pub fn set_boost_override(boost: Option<HashMap<String, f64>>) {
    with(|st| {
        if st.boost_override != boost {
            st.boost_override = boost;
            recompute(st);
        }
    });
}

/// The share of the boost while a change that raises it comes in; never saved.
pub fn set_boost_ease(share: Option<f64>) {
    with(|st| {
        st.settings.boost_ease = share;
        recompute(st);
    });
}

/// Another render for Atmos songs, also for the one that plays.
pub fn set_spatial_mode(mode: String) {
    update(|s| s.spatial_mode = dreepy_core::clean_spatial_mode(mode));
    spatial_changed();
}

/// The render or its head model changed (a download finished).
pub fn spatial_changed() {
    with(|st| {
        let render = render_of(st).0;
        if let Some(song) = &mut st.song
            && song.render.is_some()
        {
            song.render = Some(render);
        }
        recompute(st);
    });
    SPATIAL.fetch_add(1, Ordering::Release);
}

pub fn spatial_generation() -> usize {
    SPATIAL.load(Ordering::Acquire)
}

/// "Hold for original".
pub fn set_hold_original(on: bool) {
    with(|st| {
        st.hold_original = on;
        recompute(st);
    });
}

/// While a marker's level is measured the volume limit does not apply.
pub fn set_no_cap(on: bool) {
    with(|st| {
        if st.no_cap != on {
            st.no_cap = on;
            recompute(st);
        }
    });
}

pub fn set_problem(problem: Option<String>) {
    with(|st| st.problem = problem);
}
