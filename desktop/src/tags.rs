//! "Write ReplayGain into music files" (off unless asked for): what has been measured here goes into the songs' own tags,
//! one file at a time in the background. The writing and its checks are `dreepy_core::tagwrite`.
//!
//! The song that plays is left until another one does. A file that was written keeps its measurement under its new size
//! and time, so it plays at the same level as before.

use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::{Condvar, Mutex, MutexGuard, OnceLock},
};

use dreepy_core::tagwrite::{self, Gain, TagError};
use tracing::{debug, warn};

use super::{measure, state};

#[derive(Default)]
struct Queue {
    waiting: BTreeSet<PathBuf>,
    /// The song that played when its turn came.
    held: BTreeSet<PathBuf>,
    busy: bool,
    written: usize,
    /// Files that could not be written, with why.
    left: BTreeMap<PathBuf, String>,
}

static QUEUE: Mutex<Option<Queue>> = Mutex::new(None);
static MORE: Condvar = Condvar::new();
static WORKER: OnceLock<()> = OnceLock::new();

/// What the settings page says.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Status {
    pub written: usize,
    pub waiting: usize,
    pub left: Vec<(PathBuf, String)>,
}

fn queue() -> MutexGuard<'static, Option<Queue>> {
    let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    q.get_or_insert_with(Queue::default);
    q
}

fn with<T>(f: impl FnOnce(&mut Queue) -> T) -> T {
    f(queue().get_or_insert_with(Queue::default))
}

pub fn status() -> Status {
    with(|q| Status {
        written: q.written,
        waiting: q.waiting.len() + q.held.len() + usize::from(q.busy),
        left: q.left.iter().map(|(p, r)| (p.clone(), r.clone())).collect(),
    })
}

/// This song has been measured: write it when its turn comes, if the setting asks for it.
pub fn request(path: &Path) {
    if !state::writes_gain() {
        return;
    }
    with(|q| q.waiting.insert(path.to_path_buf()));
    start();
    MORE.notify_one();
}

/// Everything measured so far (the setting was just switched on, or the player started with it on).
pub fn all() {
    with(|q| q.left.clear());
    for path in measure::songs() {
        request(&path);
    }
}

/// Another song plays: what waited for the last one can be written.
pub fn song_changed() {
    with(|q| {
        let held = std::mem::take(&mut q.held);
        q.waiting.extend(held);
    });
    MORE.notify_one();
}

/// The setting was switched off.
pub fn clear() {
    with(|q| {
        q.waiting.clear();
        q.held.clear();
    });
}

fn start() {
    WORKER.get_or_init(|| {
        let spawned = std::thread::Builder::new()
            .name("dreepy-tags".into())
            .spawn(|| {
                loop {
                    let path = {
                        let mut guard = queue();
                        loop {
                            let next = guard.as_mut().and_then(|q| {
                                let path = q.waiting.pop_first();
                                q.busy = path.is_some();
                                path
                            });
                            match next {
                                Some(path) => break path,
                                None => guard = MORE.wait(guard).unwrap_or_else(|e| e.into_inner()),
                            }
                        }
                    };
                    step(&path);
                    with(|q| q.busy = false);
                }
            });
        if let Err(e) = spawned {
            warn!("could not start writing tags: {e}");
        }
    });
}

/// One file.
pub(super) fn step(path: &Path) {
    if !state::writes_gain() {
        return;
    }
    if state::playing(path) {
        with(|q| q.held.insert(path.to_path_buf()));
        return;
    }
    // only what was measured of the file as it is now; an Atmos song's level is that of one render, so it has no tag
    let Some(key) = measure::key(path, None) else {
        return;
    };
    let Some(m) = measure::get(&key) else {
        return;
    };
    if super::atmos::is_atmos(path) || tagwrite::tagged(path) {
        return;
    }
    // silence has no level
    let Some(lufs) = m.lufs else {
        return;
    };
    let gain = Gain {
        gain_db: dreepy_core::reference_lufs() - lufs,
        lufs: Some(lufs),
        peak_db: m.peak_db,
    };
    match tagwrite::replace_in_place(path, &gain) {
        Ok(()) => {
            debug!("wrote ReplayGain into {}", path.display());
            if let Some(new) = measure::key(path, None) {
                measure::moved(&key, new);
            }
            with(|q| {
                q.written += 1;
                q.left.remove(path);
            });
        }
        Err(TagError::AlreadyTagged) => {}
        Err(e) => {
            warn!("no ReplayGain tags for {}: {e}", path.display());
            with(|q| q.left.insert(path.to_path_buf(), e.to_string()));
        }
    }
}
