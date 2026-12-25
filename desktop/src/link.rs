//! The lasting link with a paired phone, the player's side (the protocol is `dreepy-sync`'s `link`): the connection that is
//! kept up, the data sync (loudness, plays, likes), playing on each other and the phone's sound settings.

use std::{
    collections::{BTreeSet, HashMap},
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use dreepy_sync::{
    client::parse_address,
    link::{Keys, LINK_PORT, Link, LinkTrouble, pair},
    matching::{Meta, pairs},
    merge::{Entry, Loudness, merge},
    push::{self, Sent},
    wishlist::{self as wishes, Wish},
};
use gpui::App;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::SqlitePool;
use tracing::warn;

use crate::{
    library::db,
    playback::{interface::PlaybackInterface, queue::QueueItemData, thread::PlaybackState},
    ui::{
        app::Pool,
        models::{LIKED_SONGS_PLAYLIST_ID, Models, PlaybackInfo, PlaylistEvent},
    },
};

use super::{atmos, measure, wishlist};

/// How often the data goes both ways while the phone is there.
const SYNC_EVERY: Duration = Duration::from_secs(600);
/// A play counts after half the song, or after this long (as on the phone).
const PLAY_AFTER_SEC: f64 = 240.0;

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    keys: Option<Keys>,
    phone_name: String,
    address: String,
    /// Songs liked on both after the last sync, by path.
    liked_base: BTreeSet<PathBuf>,
    /// Plays on this computer alone.
    own_plays: HashMap<PathBuf, u32>,
    /// The phone's own plays, as of the last sync.
    phone_plays: HashMap<PathBuf, u32>,
    /// The wishes both had after the last sync.
    wish_base: BTreeSet<String>,
    /// Songs that went to the phone: one removed there is not sent again.
    sent: BTreeSet<PathBuf>,
}

/// What the page draws.
#[derive(Default, Clone)]
pub struct Status {
    pub paired: Option<String>,
    pub address: String,
    pub connected: bool,
    /// Pairing runs; the number to compare once there is one.
    pub pairing: bool,
    pub number: Option<u32>,
    pub syncing: bool,
    pub message: Option<String>,
    /// The phone's answer to "sound".
    pub sound: Option<Value>,
}

struct Play {
    paths: Vec<PathBuf>,
    index: usize,
    position: f64,
}

#[derive(Default)]
struct Shared {
    dir: Option<PathBuf>,
    saved: Saved,
    status: Status,
    pool: Option<SqlitePool>,
    link: Option<Link>,
    /// For the next tick of the app.
    play: Option<Play>,
    likes_changed: bool,
    /// Sync at this time, sooner than the usual one.
    due: Option<Instant>,
    /// New songs are going to the phone.
    pushing: bool,
}

static SHARED: Mutex<Option<Shared>> = Mutex::new(None);
static STOP_PAIRING: AtomicBool = AtomicBool::new(false);

fn with<T>(f: impl FnOnce(&mut Shared) -> T) -> T {
    let mut shared: MutexGuard<'_, Option<Shared>> = SHARED.lock().unwrap_or_else(|e| e.into_inner());
    f(shared.get_or_insert_with(Shared::default))
}

pub fn status() -> Status {
    with(|s| Status {
        paired: s.saved.keys.as_ref().map(|_| s.saved.phone_name.clone()),
        address: s.saved.address.clone(),
        ..s.status.clone()
    })
}

fn say(message: impl Into<String>) {
    let message = message.into();
    with(|s| s.status.message = Some(message));
}

fn save(s: &Shared) {
    let Some(dir) = &s.dir else { return };
    let write = || -> anyhow::Result<()> {
        std::fs::create_dir_all(dir)?;
        let part = dir.join("dreepy-link.json.part");
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        // the keys are in it
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        std::io::Write::write_all(&mut options.open(&part)?, &serde_json::to_vec(&s.saved)?)?;
        std::fs::rename(part, dir.join("dreepy-link.json"))?;
        Ok(())
    };
    if let Err(e) = write() {
        warn!("Could not save the phone link: {e}");
    }
}

pub fn load(data_dir: &Path) {
    let saved: Saved = std::fs::read(data_dir.join("dreepy-link.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    with(|s| {
        s.dir = Some(data_dir.to_path_buf());
        s.link = link_of(&saved);
        s.saved = saved;
    });
}

fn link_of(saved: &Saved) -> Option<Link> {
    Some(Link::new(address_of(&saved.address)?, saved.keys.clone()?))
}

/// "192.168.1.20" or with a port, of the local network only.
pub fn address_of(text: &str) -> Option<SocketAddr> {
    let text = text.trim();
    let with_port = if text.contains(':') { text.to_string() } else { format!("{text}:{LINK_PORT}") };
    parse_address(&with_port)
}

/// Something the phone should hear of changed.
pub fn sync_soon() {
    sync_in(Duration::ZERO);
}

pub fn sync_in(wait: Duration) {
    let at = Instant::now() + wait;
    with(|s| s.due = Some(s.due.map_or(at, |d| d.max(at))));
}

// ---------- the app's side ----------

/// Called once the player is up.
pub fn ready(cx: &mut App) {
    let pool = cx.global::<Pool>().0.clone();
    with(|s| s.pool = Some(pool));
    std::thread::Builder::new()
        .name("dreepy-link".into())
        .spawn(keep_connected)
        .map_err(|e| warn!("no phone link: {e}"))
        .ok();
    cx.spawn(async move |cx| {
        let mut counter = PlayCounter::default();
        let mut last = Instant::now();
        loop {
            cx.background_executor().timer(Duration::from_millis(500)).await;
            let passed = last.elapsed().min(Duration::from_secs(2)).as_secs_f64();
            last = Instant::now();
            cx.update(|cx| tick(cx, &mut counter, passed));
        }
    })
    .detach();
}

/// Counts a song once it has been heard long enough. The time is counted while it plays, so seeking to the end is no play.
#[derive(Default)]
pub struct PlayCounter {
    path: Option<PathBuf>,
    heard: f64,
    counted: bool,
    /// The status as it was last drawn.
    drawn: String,
}

impl PlayCounter {
    pub fn tick(&mut self, path: Option<&Path>, playing: bool, duration: f64, passed: f64) -> Option<PathBuf> {
        if path != self.path.as_deref() {
            (self.path, self.heard, self.counted) = (path.map(Path::to_path_buf), 0.0, false);
        }
        if !playing || self.counted || duration <= 0.0 {
            return None;
        }
        self.heard += passed;
        if self.heard < (duration / 2.0).min(PLAY_AFTER_SEC) {
            return None;
        }
        self.counted = true;
        self.path.clone()
    }
}

fn tick(cx: &mut App, counter: &mut PlayCounter, passed: f64) {
    let info = cx.global::<PlaybackInfo>().clone();
    let path = info.current_track.read(cx).as_ref().map(|t| t.get_path().clone());
    let playing = *info.playback_state.read(cx) == PlaybackState::Playing;
    let duration = *info.duration.read(cx) as f64 / 1000.0;
    if let Some(path) = counter.tick(path.as_deref(), playing, duration, passed) {
        with(|s| {
            *s.saved.own_plays.entry(path).or_default() += 1;
            save(s);
        });
    }
    wishlist::tick(cx);
    let (play, likes) = with(|s| (s.play.take(), std::mem::take(&mut s.likes_changed)));
    if let Some(play) = play {
        let items: Vec<QueueItemData> =
            play.paths.into_iter().map(|p| QueueItemData::new(cx, p, None, None)).collect();
        let playback = cx.global::<PlaybackInterface>();
        playback.replace_queue_with_index(items, play.index);
        if play.position > 0.0 {
            playback.seek(play.position);
        }
    }
    if likes {
        let tracker = cx.global::<Models>().playlist_tracker.clone();
        tracker.update(cx, |_, cx| cx.emit(PlaylistEvent::PlaylistUpdated(LIKED_SONGS_PLAYLIST_ID)));
    }
    // drawn again only when the page would look different
    let now = status();
    let now = format!(
        "{:?}{}{}{:?}{}{:?}{:?}{}",
        now.paired,
        now.connected,
        now.pairing,
        now.number,
        now.syncing,
        now.message,
        now.sound,
        wishlist::revision(),
    );
    if now != counter.drawn {
        counter.drawn = now;
        cx.refresh_windows();
    }
}

// ---------- the connection ----------

fn paired_link() -> Option<Link> {
    with(|s| s.link.clone())
}

fn keep_connected() {
    let mut synced: Option<Instant> = None;
    let mut wait = Duration::from_secs(2);
    loop {
        let Some(link) = paired_link() else {
            synced = None;
            std::thread::sleep(Duration::from_secs(1));
            continue;
        };
        let due = with(|s| s.due.take_if(|at| *at <= Instant::now()).is_some());
        if due || synced.is_none_or(|t| t.elapsed() >= SYNC_EVERY) {
            match sync_data(&link) {
                Ok(summary) => {
                    synced = Some(Instant::now());
                    with(|s| s.status.connected = true);
                    say(summary);
                }
                Err(e) if e.downcast_ref::<LinkTrouble>().is_none() => {
                    // the phone answered: something else went wrong, not to be tried again at once
                    synced = Some(Instant::now());
                    say(format!("Sync with the phone failed: {e:#}"));
                }
                Err(_) => {}
            }
        }
        match link.request(&json!({"op": "poll"}), Duration::from_secs(35)) {
            Ok(command) => {
                with(|s| s.status.connected = true);
                wait = Duration::from_secs(2);
                if command["cmd"] == "play" {
                    let answer = play_from_phone(&command).map(|()| (true, String::new()));
                    let (ok, message) = answer.unwrap_or_else(|e| (false, format!("{e:#}")));
                    let _ = link.request(&json!({"op": "done", "ok": ok, "message": message}), Duration::from_secs(10));
                }
            }
            Err(e) => {
                with(|s| s.status.connected = false);
                if e.downcast_ref::<LinkTrouble>() == Some(&LinkTrouble::Unpaired) {
                    say(LinkTrouble::Unpaired.to_string());
                    std::thread::sleep(Duration::from_secs(30));
                } else {
                    std::thread::sleep(wait);
                    wait = (wait * 2).min(Duration::from_secs(30));
                    // its address may be another one now
                    if let Some(found) = link.find().filter(|a| *a != link.address) {
                        with(|s| {
                            if s.saved.keys.as_ref() == Some(&link.keys) {
                                s.saved.address = found.to_string();
                                s.link = link_of(&s.saved);
                                save(s);
                            }
                        });
                    }
                }
            }
        }
    }
}

// ---------- pairing ----------

pub fn start_pairing(address: String) {
    let Some(to) = address_of(&address) else {
        say("That is not an address of your network. It looks like 192.168.1.20.");
        return;
    };
    if with(|s| std::mem::replace(&mut s.status.pairing, true)) {
        return;
    }
    STOP_PAIRING.store(false, Ordering::Relaxed);
    with(|s| {
        s.status.number = None;
        s.status.message = None;
    });
    std::thread::spawn(move || {
        let name = std::env::var("COMPUTERNAME")
            .or_else(|_| std::fs::read_to_string("/etc/hostname"))
            .map(|n| n.trim().to_string())
            .ok()
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "Computer".into());
        let result = pair(to, &name, |n| with(|s| s.status.number = Some(n)), &|| {
            STOP_PAIRING.load(Ordering::Relaxed)
        });
        with(|s| {
            s.status.pairing = false;
            s.status.number = None;
            match result {
                Ok(paired) => {
                    s.saved.keys = Some(paired.keys);
                    s.saved.phone_name = paired.phone_name.clone();
                    s.saved.address = to.to_string();
                    // what an earlier pairing had in common says nothing about this phone
                    s.saved.wish_base.clear();
                    s.saved.sent.clear();
                    s.link = link_of(&s.saved);
                    s.status.message = Some(format!("Paired with {}.", paired.phone_name));
                    save(s);
                }
                Err(e) => s.status.message = Some(format!("{e:#}")),
            }
        });
    });
}

pub fn stop_pairing() {
    STOP_PAIRING.store(true, Ordering::Relaxed);
}

/// Forgets the phone and its key. Plays stay.
pub fn unpair() {
    with(|s| {
        s.saved.keys = None;
        s.saved.liked_base.clear();
        s.saved.wish_base.clear();
        s.saved.sent.clear();
        s.link = None;
        s.status = Status::default();
        save(s);
    });
}

// ---------- the library as the link sees it ----------

struct Row {
    id: i64,
    path: PathBuf,
    meta: Meta,
    liked: bool,
}

async fn rows(pool: &SqlitePool) -> sqlx::Result<Vec<Row>> {
    type Raw = (i64, String, String, Option<String>, Option<String>, i64, Option<i64>);
    let tracks: Vec<Raw> = sqlx::query_as(
        "SELECT t.id, t.location, t.title, t.artists, a.title, t.duration, t.track_number FROM track t \
         LEFT JOIN album a ON a.id = t.album_id",
    )
    .fetch_all(pool)
    .await?;
    let liked: Vec<(i64,)> = sqlx::query_as("SELECT track_id FROM playlist_item WHERE playlist_id = $1")
        .bind(LIKED_SONGS_PLAYLIST_ID)
        .fetch_all(pool)
        .await?;
    let liked: BTreeSet<i64> = liked.into_iter().map(|r| r.0).collect();
    Ok(tracks
        .into_iter()
        .map(|(id, location, title, artists, album, duration, track)| {
            let path = PathBuf::from(location);
            let artist = artists
                .map(|a| serde_json::from_str::<Vec<String>>(&a).map_or(a, |l| l.join(", ")))
                .unwrap_or_default();
            let meta = Meta {
                title,
                artist,
                album: album.unwrap_or_default(),
                sec: duration as f64,
                file: path.file_name().map_or_else(String::new, |f| f.to_string_lossy().into_owned()),
                size: std::fs::metadata(&path).map_or(0, |m| m.len()),
                track: track.and_then(|t| u32::try_from(t).ok()).unwrap_or(0),
            };
            Row { id, path, meta, liked: liked.contains(&id) }
        })
        .collect())
}

fn library() -> anyhow::Result<Vec<Row>> {
    let pool = with(|s| s.pool.clone()).ok_or_else(|| anyhow::anyhow!("the library is not open yet"))?;
    Ok(crate::RUNTIME.block_on(async move { rows(&pool).await })?)
}

fn entry(row: &Row, saved: &Saved) -> Entry {
    // what was measured here: tagged songs carry their gain in the file, which the phone reads itself
    let loudness = measure::key(&row.path, None)
        .and_then(|k| measure::get(&k))
        .and_then(|m| Some(Loudness { lufs: m.lufs?, peak_db: m.peak_db }));
    Entry {
        id: row.id,
        meta: row.meta.clone(),
        loudness,
        spatial: atmos::is_atmos(&row.path),
        own_plays: saved.own_plays.get(&row.path).copied().unwrap_or(0),
        other_plays: saved.phone_plays.get(&row.path).copied().unwrap_or(0),
        liked: row.liked,
    }
}

fn meta_of(song: &Value) -> Meta {
    let text = |k: &str| song[k].as_str().unwrap_or_default().to_string();
    Meta {
        title: text("title"),
        artist: text("artist"),
        album: text("album"),
        sec: song["sec"].as_f64().unwrap_or(0.0),
        file: text("file"),
        size: song["size"].as_u64().unwrap_or(0),
        track: song["track"].as_u64().unwrap_or(0) as u32,
    }
}

fn phone_entry(song: &Value) -> Entry {
    Entry {
        id: song["id"].as_i64().unwrap_or(0),
        meta: meta_of(song),
        loudness: song["lufs"].as_f64().map(|lufs| Loudness { lufs, peak_db: song["peak"].as_f64() }),
        spatial: song["spatial"].as_bool().unwrap_or(false),
        own_plays: song["own"].as_u64().unwrap_or(0) as u32,
        other_plays: song["other"].as_u64().unwrap_or(0) as u32,
        liked: song["liked"].as_bool().unwrap_or(false),
    }
}

fn ask(link: &Link, message: Value) -> anyhow::Result<Value> {
    let answer = link.request(&message, Duration::from_secs(60))?;
    if answer["ok"] == false {
        anyhow::bail!("{}", answer["message"].as_str().unwrap_or("the phone could not do that"));
    }
    Ok(answer)
}

fn phone_songs(link: &Link) -> anyhow::Result<Vec<Value>> {
    let data = ask(link, json!({"op": "data"}))?;
    Ok(data["songs"].as_array().cloned().unwrap_or_default())
}

/// The phone's wishlist, when it has one that is on. An older app says nothing, which is not the same as an empty list.
fn phone_wishes(data: &Value) -> Option<Vec<Wish>> {
    let list = &data["wishlist"];
    if list["on"] != true {
        return None;
    }
    let items = list["items"].as_array()?;
    Some(items.iter().filter_map(|w| serde_json::from_value::<Wish>(w.clone()).ok()).filter(Wish::valid).collect())
}

/// Both ways: loudness that is missing, play counts, likes, the wishlist. Gives a line about it.
fn sync_data(link: &Link) -> anyhow::Result<String> {
    let data = ask(link, json!({"op": "data"}))?;
    let there: Vec<Entry> =
        data["songs"].as_array().map(|a| a.iter().map(phone_entry).collect()).unwrap_or_default();
    let rows = library()?;
    let saved = with(|s| s.saved.clone());
    let here: Vec<Entry> = rows.iter().map(|r| entry(r, &saved)).collect();
    let by_id: HashMap<i64, &Row> = rows.iter().map(|r| (r.id, r)).collect();
    let base: BTreeSet<i64> = rows.iter().filter(|r| saved.liked_base.contains(&r.path)).map(|r| r.id).collect();
    let m = merge(&here, &there, &base);
    let wished = wishlist::for_phone()
        .zip(phone_wishes(&data))
        .map(|(mine, theirs)| wishes::merge(&mine, &theirs, &saved.wish_base));

    ask(
        link,
        json!({
            "op": "apply",
            "loudness": m.phone.loudness.iter()
                .map(|(id, l)| json!({"id": id, "lufs": l.lufs, "peak": l.peak_db})).collect::<Vec<_>>(),
            "plays": m.phone.other_plays.iter().map(|(id, n)| json!({"id": id, "n": n})).collect::<Vec<_>>(),
            "like": m.phone.like,
            "unlike": m.phone.unlike,
            "wishAdd": wished.as_ref().map(|w| w.add_there.as_slice()).unwrap_or_default(),
            "wishRemove": wished.as_ref().map(|w| w.remove_there.as_slice()).unwrap_or_default(),
        }),
    )?;
    let wish_base = wished.map(|w| {
        wishlist::apply_merge(w.add_here, &w.remove_here);
        w.base
    });

    for (id, l) in &m.computer.loudness {
        if let Some(key) = by_id.get(id).and_then(|r| measure::key(&r.path, None)) {
            measure::adopt(key, measure::SongLoudness { lufs: Some(l.lufs), peak_db: l.peak_db });
        }
    }
    let pool = with(|s| s.pool.clone()).ok_or_else(|| anyhow::anyhow!("the library is not open yet"))?;
    let (like, unlike) = (m.computer.like.clone(), m.computer.unlike.clone());
    let changed = !like.is_empty() || !unlike.is_empty();
    crate::RUNTIME.block_on(async move { set_likes(&pool, &like, &unlike).await })?;

    let liked: BTreeSet<PathBuf> =
        m.liked.iter().filter_map(|id| by_id.get(id)).map(|r| r.path.clone()).collect();
    with(|s| {
        // unpaired while it ran: nothing is kept for that phone
        if s.saved.keys.as_ref() != Some(&link.keys) {
            return;
        }
        for (id, n) in &m.computer.other_plays {
            if let Some(row) = by_id.get(id) {
                s.saved.phone_plays.insert(row.path.clone(), *n);
            }
        }
        s.saved.liked_base = liked;
        s.likes_changed |= changed;
        if let Some(base) = wish_base {
            s.saved.wish_base = base;
        }
        save(s);
    });
    if data["receive"] == true && wishlist::send_to_phone() {
        push_new(link.clone(), there.into_iter().map(|e| e.meta).collect());
    }
    Ok(format!("Synced: {} songs are on both.", m.matched))
}

// ---------- new songs to the phone ----------

/// Sends the wished songs the phone has not got, on a thread of its own: the connection goes on meanwhile.
fn push_new(link: Link, phone: Vec<Meta>) {
    if with(|s| std::mem::replace(&mut s.pushing, true)) {
        return;
    }
    std::thread::spawn(move || {
        match send_wished(&link, &phone) {
            Ok(0) => {}
            Ok(n) => {
                say(match n {
                    1 => "Sent 1 new song to the phone.".to_string(),
                    n => format!("Sent {n} new songs to the phone."),
                });
                // for the loudness and likes of what arrived
                sync_in(Duration::from_secs(20));
            }
            Err(e) => say(format!("Songs did not go to the phone: {e:#}")),
        }
        with(|s| s.pushing = false);
    });
}

fn send_wished(link: &Link, phone: &[Meta]) -> anyhow::Result<usize> {
    let Some(list) = wishlist::for_phone().filter(|l| !l.is_empty()) else { return Ok(0) };
    let pool = with(|s| s.pool.clone()).ok_or_else(|| anyhow::anyhow!("the library is not open yet"))?;
    let songs: Vec<(PathBuf, wishes::SongName)> = crate::RUNTIME
        .block_on(async move { wishlist::library_songs(&pool).await })?
        .into_iter()
        .map(|s| (s.path, s.names))
        .collect();
    let rows = library()?;
    let here: Vec<Meta> = rows.iter().map(|r| r.meta.clone()).collect();
    let paired: BTreeSet<&Path> = pairs(&here, phone).into_iter().map(|(c, _, _)| rows[c].path.as_path()).collect();
    let on_phone = (0..songs.len()).filter(|&i| paired.contains(songs[i].0.as_path())).collect();
    let sent = with(|s| s.saved.sent.clone());

    let mut request = |message: Value| link.request(&message, Duration::from_secs(60));
    let mut copied = 0;
    let mut result = Ok(());
    for i in push::wanted(&list, &songs, &on_phone, &sent) {
        let path = &songs[i].0;
        // switched off, or unpaired, meanwhile
        if !wishlist::send_to_phone() || with(|s| s.saved.keys.as_ref() != Some(&link.keys)) {
            break;
        }
        let Some(inside) = wishlist::inside_library(path) else { continue };
        if !dreepy_sync::paths::safe_path(&inside) {
            continue;
        }
        say(format!("Sending {inside} to the phone…"));
        match push::send(path, &inside, &mut request) {
            Ok(outcome) => {
                copied += usize::from(outcome == Sent::Copied);
                for other in push::companions(path) {
                    if let Some(inside) = wishlist::inside_library(&other) {
                        // lyrics and covers are extras: a song without them has still arrived
                        let _ = push::send(&other, &inside, &mut request);
                    }
                }
                with(|s| {
                    s.saved.sent.insert(path.clone());
                    save(s);
                });
            }
            Err(e) => {
                result = Err(e);
                break;
            }
        }
    }
    // what arrived is read into the phone's library, also when a later one failed
    if copied > 0 {
        ask(link, json!({"op": "file.done"}))?;
    }
    result.map(|()| copied)
}

async fn set_likes(pool: &SqlitePool, like: &[i64], unlike: &[i64]) -> sqlx::Result<()> {
    for &track in like {
        db::add_tracks_to_playlist_if_missing(pool, LIKED_SONGS_PLAYLIST_ID, &[track]).await?;
    }
    for &track in unlike {
        let items: Vec<(i64,)> =
            sqlx::query_as("SELECT id FROM playlist_item WHERE playlist_id = $1 AND track_id = $2")
                .bind(LIKED_SONGS_PLAYLIST_ID)
                .bind(track)
                .fetch_all(pool)
                .await?;
        for (item,) in items {
            db::remove_playlist_item(pool, item).await?;
        }
    }
    Ok(())
}

/// The songs both have played most: (title, artist, plays on both).
pub fn most_played(n: usize) -> Vec<(String, u32)> {
    let saved = with(|s| s.saved.clone());
    let mut plays: HashMap<&PathBuf, u32> = HashMap::new();
    for (path, count) in saved.own_plays.iter().chain(&saved.phone_plays) {
        *plays.entry(path).or_default() += count;
    }
    let mut out: Vec<(String, u32)> = plays
        .into_iter()
        .map(|(p, n)| (p.file_stem().map_or_else(String::new, |s| s.to_string_lossy().into_owned()), n))
        .collect();
    out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    out.truncate(n);
    out
}

// ---------- playing on each other ----------

/// The phone asks for its queue to be played here.
fn play_from_phone(command: &Value) -> anyhow::Result<()> {
    let songs: Vec<Meta> = command["songs"].as_array().map(|a| a.iter().map(meta_of).collect()).unwrap_or_default();
    let start = command["index"].as_u64().unwrap_or(0) as usize;
    let rows = library()?;
    let here: Vec<Meta> = rows.iter().map(|r| r.meta.clone()).collect();
    let found: HashMap<usize, usize> = pairs(&songs, &here).into_iter().map(|(p, c, _)| (p, c)).collect();
    let paths: Vec<(usize, PathBuf)> =
        (0..songs.len()).filter_map(|i| found.get(&i).map(|&c| (i, rows[c].path.clone()))).collect();
    let index = paths
        .iter()
        .position(|(i, _)| *i == start)
        .ok_or_else(|| anyhow::anyhow!("That song is not on the computer."))?;
    let play = Play {
        paths: paths.into_iter().map(|p| p.1).collect(),
        index,
        position: command["position"].as_f64().unwrap_or(0.0),
    };
    with(|s| s.play = Some(play));
    Ok(())
}

/// The computer's queue (paths) from the song at `index`, to play on the phone.
pub fn play_on_phone(paths: Vec<PathBuf>, index: usize, position: f64) {
    let Some(link) = paired_link() else { return };
    std::thread::spawn(move || {
        let send = || -> anyhow::Result<()> {
            let phone = phone_songs(&link)?;
            let there: Vec<Meta> = phone.iter().map(meta_of).collect();
            let rows = library()?;
            let by_path: HashMap<&Path, usize> =
                rows.iter().enumerate().map(|(i, r)| (r.path.as_path(), i)).collect();
            let here: Vec<Meta> = rows.iter().map(|r| r.meta.clone()).collect();
            let found: HashMap<usize, usize> = pairs(&here, &there).into_iter().map(|(c, p, _)| (c, p)).collect();
            let from = index.saturating_sub(20);
            let ids: Vec<(usize, i64)> = paths
                .iter()
                .enumerate()
                .skip(from)
                .take(220)
                .filter_map(|(i, p)| {
                    let song = found.get(by_path.get(p.as_path())?)?;
                    Some((i, phone[*song]["id"].as_i64()?))
                })
                .collect();
            let start = ids
                .iter()
                .position(|(i, _)| *i == index)
                .ok_or_else(|| anyhow::anyhow!("That song is not on the phone."))?;
            let ids: Vec<i64> = ids.into_iter().map(|p| p.1).collect();
            ask(&link, json!({"op": "play", "ids": ids, "index": start, "position": position}))?;
            Ok(())
        };
        match send() {
            Ok(()) => say("Playing on the phone."),
            Err(e) => say(format!("{e:#}")),
        }
    });
}

/// Stops this computer and remembers nothing else: the phone has it now.
pub fn send_current(cx: &mut App) {
    let info = cx.global::<PlaybackInfo>().clone();
    let position = *info.position.read(cx) as f64 / 1000.0;
    let queue = cx.global::<Models>().queue.read(cx);
    let index = queue.position;
    let paths: Vec<PathBuf> =
        queue.data.read().unwrap_or_else(|e| e.into_inner()).iter().map(|i| i.get_path().clone()).collect();
    if paths.is_empty() {
        say("Nothing is playing.");
        return;
    }
    cx.global::<PlaybackInterface>().pause();
    say("Sending to the phone…");
    play_on_phone(paths, index, position);
}

// ---------- the phone's sound ----------

/// Sends a sound request (`sound`, `sound.edit`, ...) and keeps the answer for the page.
pub fn sound(message: Value) {
    let Some(link) = paired_link() else { return };
    std::thread::spawn(move || match ask(&link, message) {
        Ok(answer) => with(|s| {
            s.status.sound = Some(answer);
            s.status.message = None;
        }),
        Err(e) => say(format!("{e:#}")),
    });
}

pub fn sync_now() {
    let Some(link) = paired_link() else { return };
    if with(|s| std::mem::replace(&mut s.status.syncing, true)) {
        return;
    }
    std::thread::spawn(move || {
        let result = sync_data(&link);
        with(|s| s.status.syncing = false);
        match result {
            Ok(summary) => say(summary),
            Err(e) => say(format!("{e:#}")),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestDatabase;

    #[test]
    fn a_play_counts_after_half_the_song_of_listening() {
        let mut c = PlayCounter::default();
        let a = Path::new("/a.flac");
        assert_eq!(c.tick(Some(a), true, 10.0, 2.0), None);
        assert_eq!(c.tick(Some(a), false, 10.0, 60.0), None);
        assert_eq!(c.tick(Some(a), true, 10.0, 2.0), None);
        assert_eq!(c.tick(Some(a), true, 10.0, 2.0), Some(a.to_path_buf()));
        assert_eq!(c.tick(Some(a), true, 10.0, 2.0), None);
        // a long song needs four minutes, not half
        let b = Path::new("/b.flac");
        assert_eq!(c.tick(Some(b), true, 3600.0, 239.0), None);
        assert_eq!(c.tick(Some(b), true, 3600.0, 2.0), Some(b.to_path_buf()));
    }

    #[test]
    fn only_local_addresses() {
        assert_eq!(address_of("192.168.1.20").unwrap().port(), LINK_PORT);
        assert_eq!(address_of("10.0.0.2:47822").unwrap().port(), 47822);
        assert!(address_of("8.8.8.8").is_none());
        assert!(address_of("example.com").is_none());
    }

    #[tokio::test]
    async fn the_library_is_read_and_likes_are_set() {
        let db = TestDatabase::new("dreepy-link").await;
        let pool = db.pool();
        sqlx::query(
            "INSERT INTO track (id, title, title_sortable, duration, location, artists) \
             VALUES (1, 'One', 'one', 100, '/music/one.flac', '[\"A\",\"B\"]')",
        )
        .execute(pool)
        .await
        .unwrap();
        set_likes(pool, &[1], &[]).await.unwrap();
        set_likes(pool, &[1], &[]).await.unwrap();
        let all = rows(pool).await.unwrap();
        assert_eq!(all[0].meta.artist, "A, B");
        assert_eq!(all[0].meta.file, "one.flac");
        assert!(all[0].liked);
        set_likes(pool, &[], &[1]).await.unwrap();
        assert!(!rows(pool).await.unwrap()[0].liked);
        db.close().await;
    }
}
