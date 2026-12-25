//! Loudness and true peak of songs whose tags do not say (and of Atmos songs, in the render that plays), measured once in the
//! background and kept. A result counts from the next time the song starts: the gain never changes while a song plays.

use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{
        Mutex, OnceLock,
        mpsc::{Sender, channel},
    },
    time::UNIX_EPOCH,
};

use dreepy_core::loudness::Meter;
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use crate::{
    devices::format::ChannelSpec,
    media::{
        lookup_table::try_open_media,
        pipeline::{AudioBlock, DecodeResult},
        traits::MediaProviderFeatures,
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SongLoudness {
    pub lufs: Option<f64>,
    pub peak_db: Option<f64>,
}

#[derive(Default)]
struct Cache {
    path: Option<PathBuf>,
    results: HashMap<String, SongLoudness>,
    queued: HashSet<String>,
}

static CACHE: Mutex<Option<Cache>> = Mutex::new(None);
static WORKER: OnceLock<Sender<(PathBuf, String)>> = OnceLock::new();

fn with_cache<T>(f: impl FnOnce(&mut Cache) -> T) -> T {
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    f(cache.get_or_insert_with(Cache::default))
}

pub fn load(data_dir: &Path) {
    let path = data_dir.join("dreepy-measured.json");
    let results = std::fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    with_cache(|c| {
        c.path = Some(path);
        c.results = results;
    });
}

/// The file as it is now (and the render, for an Atmos song): another file at the same path is measured again.
pub fn key(path: &Path, render: Option<&str>) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    Some(format!(
        "{}|{}|{modified}|{}",
        path.display(),
        meta.len(),
        render.unwrap_or("")
    ))
}

/// The songs measured so far that are still as they were then (not the Atmos renders).
pub fn songs() -> Vec<PathBuf> {
    let keys: Vec<String> = with_cache(|c| c.results.keys().cloned().collect());
    keys.iter()
        .filter_map(|k| {
            let path = Path::new(k.strip_suffix('|')?.rsplitn(3, '|').nth(2)?);
            (key(path, None).as_deref() == Some(k)).then(|| path.to_path_buf())
        })
        .collect()
}

/// The file was rewritten with the same sound (tags): its measurement is that of the new file.
pub fn moved(old: &str, new: String) {
    if let Some(result) = get(old) {
        with_cache(|c| c.results.remove(old));
        keep(new, result);
    }
}

/// What the paired phone measured, where nothing is known here.
pub fn adopt(key: String, result: SongLoudness) {
    if get(&key).is_none() {
        keep(key, result);
    }
}

pub fn get(key: &str) -> Option<SongLoudness> {
    with_cache(|c| c.results.get(key).copied())
}

/// Measure this song when its turn comes, unless it is measured or waiting already.
pub fn request(path: &Path, key: String) {
    let new = with_cache(|c| !c.results.contains_key(&key) && c.queued.insert(key.clone()));
    if !new {
        return;
    }
    let worker = WORKER.get_or_init(|| {
        let (tx, rx) = channel::<(PathBuf, String)>();
        std::thread::Builder::new()
            .name("dreepy-measure".into())
            .spawn(move || {
                for (path, key) in rx {
                    match measure(&path) {
                        Ok(result) => {
                            keep(key, result);
                            super::tags::request(&path);
                        }
                        Err(e) => {
                            warn!("could not measure {}: {e}", path.display());
                            with_cache(|c| c.queued.remove(&key));
                        }
                    }
                }
            })
            .expect("unable to spawn the measuring thread");
        tx
    });
    worker.send((path.to_path_buf(), key)).ok();
}

fn keep(key: String, result: SongLoudness) {
    debug!("measured {key}: {result:?}");
    with_cache(|c| {
        c.queued.remove(&key);
        c.results.insert(key, result);
        if let Some(path) = &c.path
            && let Ok(json) = serde_json::to_vec(&c.results)
            && let Err(e) = std::fs::write(path, json)
        {
            warn!("could not keep the measured loudness: {e}");
        }
    });
}

/// Decodes the whole song with the player's own decoders.
pub fn measure(path: &Path) -> anyhow::Result<SongLoudness> {
    let mut stream = try_open_media(path, MediaProviderFeatures::PROVIDES_DECODER)?
        .ok_or_else(|| anyhow::anyhow!("no decoder"))?;
    stream.start_playback()?;
    let channels: ChannelSpec = stream.channels()?;
    let mut rate = stream.sample_rate()?;
    let count = usize::from(channels.count());
    let mut block = AudioBlock::new(channels.clone(), rate)
        .map_err(|e| anyhow::anyhow!("audio block: {e:?}"))?;
    let mut meter = Meter::new(rate, count as u32);
    let mut interleaved = Vec::new();
    loop {
        block.clear();
        let done = stream.decode_into(&mut block)? == DecodeResult::Eof;
        let frames = block.frames();
        if frames > 0 {
            if block.sample_rate() != rate {
                // a chained stream that changes its rate: measure what came after on its own meter's terms
                rate = block.sample_rate();
                meter = Meter::new(rate, count as u32);
            }
            interleaved.clear();
            let planes = block.planes();
            for i in 0..frames {
                interleaved.extend(planes.iter().map(|p| p[i] as f32));
            }
            meter.push_interleaved(&interleaved);
        }
        if done {
            break;
        }
    }
    stream.close();
    let measured = meter.finish();
    Ok(SongLoudness {
        lufs: measured.lufs,
        peak_db: measured.peak_db,
    })
}
