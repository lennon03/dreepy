//! The wishlist, the player's side: artists' discographies from Deezer's public catalogue, the list of what the user wishes
//! for, and the watched folder where bought files land. Off until switched on; then only the artist's name and the
//! source's own ids are sent, and only when the page asks. No shop in the app: the searches open in the browser. The names
//! and the merging are `dreepy-sync`'s `wishlist`.

use std::{
    collections::{BTreeSet, HashSet},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use dreepy_sync::{
    watch::{self, Seen, Waiting},
    wishlist::{self as wishes, API, Release, SongName, Track, Wish},
};
use gpui::App;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;
use tracing::warn;

use crate::{library::scan::ScanInterface, settings::SettingsGlobal, ui::app::Pool};

/// How often the watched folder is looked into.
const LOOK_EVERY: Duration = Duration::from_secs(15);
/// The largest answer and cover taken.
const ANSWER: usize = 2 << 20;
const COVER: usize = 4 << 20;
/// The source gives a hundred releases at a time.
const PAGES: usize = 8;

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    enabled: bool,
    /// Newest first.
    wishes: Vec<Wish>,
    /// Where bought files land.
    watch: Option<PathBuf>,
    /// The library folder they are copied into; None: the first.
    into: Option<PathBuf>,
    /// The files of the watched folder that were copied already.
    seen: BTreeSet<Seen>,
    /// New songs are not sent to the phone.
    keep_off_phone: bool,
}

/// What a lookup of an artist has come to.
#[derive(Default, Clone, Copy, PartialEq, Debug)]
pub enum Looking {
    #[default]
    Nothing,
    Busy,
    Found,
    NotFound,
    Offline,
}

#[derive(Default, Clone)]
pub struct Browse {
    pub state: Looking,
    pub artist: String,
    pub releases: Vec<Release>,
    /// The release whose songs are shown; `tracks` is None while they are fetched.
    pub open: Option<u64>,
    pub tracks: Option<Vec<Track>>,
    /// Answers to an older question are dropped.
    asked: u64,
}

/// What the page draws.
#[derive(Default, Clone)]
pub struct View {
    pub enabled: bool,
    pub wishes: Vec<Wish>,
    /// The keys of the wishes the library has by now.
    pub owned: HashSet<String>,
    pub browse: Browse,
    pub watch: Option<PathBuf>,
    pub into: Option<PathBuf>,
    pub to_phone: bool,
    pub message: Option<String>,
}

/// A song of the library, as the wishlist and the phone see it.
#[derive(Debug, Clone, Default)]
pub struct LibrarySong {
    pub path: PathBuf,
    pub names: SongName,
}

#[derive(Default)]
struct Shared {
    dir: Option<PathBuf>,
    saved: Saved,
    songs: Vec<SongName>,
    owned: HashSet<String>,
    /// The library's folders, as the settings have them.
    roots: Vec<PathBuf>,
    pool: Option<SqlitePool>,
    browse: Browse,
    message: Option<String>,
    /// Files were copied in: the library is to read them.
    scan_due: bool,
    /// Goes up with every change the page would show.
    revision: u64,
}

static SHARED: Mutex<Option<Shared>> = Mutex::new(None);

fn with<T>(f: impl FnOnce(&mut Shared) -> T) -> T {
    let mut shared: MutexGuard<'_, Option<Shared>> = SHARED.lock().unwrap_or_else(|e| e.into_inner());
    f(shared.get_or_insert_with(Shared::default))
}

fn save(s: &Shared) {
    let Some(dir) = &s.dir else { return };
    let write = || -> anyhow::Result<()> {
        std::fs::create_dir_all(dir)?;
        let part = dir.join("dreepy-wishlist.json.part");
        std::fs::write(&part, serde_json::to_vec(&s.saved)?)?;
        std::fs::rename(part, dir.join("dreepy-wishlist.json"))?;
        Ok(())
    };
    if let Err(e) = write() {
        warn!("Could not save the wishlist: {e}");
    }
}

/// The list or the library changed: what is owned is worked out again.
fn changed(s: &mut Shared) {
    s.owned = wishes::owned(&s.saved.wishes, &s.songs);
    s.revision += 1;
}

pub fn load(data_dir: &Path) {
    let saved: Saved = std::fs::read(data_dir.join("dreepy-wishlist.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    with(|s| {
        s.dir = Some(data_dir.to_path_buf());
        s.saved = saved;
    });
}

pub fn view() -> View {
    with(|s| View {
        enabled: s.saved.enabled,
        wishes: s.saved.wishes.clone(),
        owned: s.owned.clone(),
        browse: s.browse.clone(),
        watch: s.saved.watch.clone(),
        into: into_of(s),
        to_phone: !s.saved.keep_off_phone,
        message: s.message.clone(),
    })
}

pub fn enabled() -> bool {
    with(|s| s.saved.enabled)
}

pub fn revision() -> u64 {
    with(|s| s.revision)
}

pub fn set_enabled(on: bool) {
    with(|s| {
        s.saved.enabled = on;
        if !on {
            s.browse = Browse { asked: s.browse.asked + 1, ..Browse::default() };
            s.message = None;
        }
        s.revision += 1;
        save(s);
    });
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn insert(s: &mut Shared, wish: Wish) {
    if s.saved.wishes.iter().any(|w| w.key == wish.key) {
        return;
    }
    s.saved.wishes.push(wish);
    s.saved.wishes.sort_by(|a, b| b.added.cmp(&a.added));
}

fn add(wish: Wish) {
    with(|s| {
        insert(s, wish);
        changed(s);
        save(s);
    });
    super::link::sync_soon();
}

pub fn add_release(artist: &str, r: &Release) {
    add(Wish {
        key: format!("release:{}", r.id),
        artist: artist.into(),
        title: r.title.clone(),
        album: String::new(),
        cover: r.cover.clone(),
        page: r.page.clone(),
        added: now_ms(),
    });
}

pub fn add_track(artist: &str, t: &Track, of: &Release) {
    add(Wish {
        key: format!("track:{}", t.id),
        artist: artist.into(),
        title: t.title.clone(),
        album: of.title.clone(),
        cover: of.cover.clone(),
        page: t.page.clone(),
        added: now_ms(),
    });
}

pub fn remove(key: &str) {
    with(|s| {
        s.saved.wishes.retain(|w| w.key != key);
        changed(s);
        save(s);
    });
    super::link::sync_soon();
}

/// The list as the phone is told it; None while the wishlist is off (nothing is exchanged then).
pub fn for_phone() -> Option<Vec<Wish>> {
    with(|s| s.saved.enabled.then(|| s.saved.wishes.clone()))
}

pub fn send_to_phone() -> bool {
    with(|s| s.saved.enabled && !s.saved.keep_off_phone)
}

pub fn set_send_to_phone(on: bool) {
    with(|s| {
        s.saved.keep_off_phone = !on;
        s.revision += 1;
        save(s);
    });
    super::link::sync_soon();
}

/// What the phone's side of the list asks for.
pub fn apply_merge(add: Vec<Wish>, remove: &[String]) {
    if add.is_empty() && remove.is_empty() {
        return;
    }
    with(|s| {
        s.saved.wishes.retain(|w| !remove.contains(&w.key));
        for w in add.into_iter().filter(Wish::valid) {
            insert(s, w);
        }
        changed(s);
        save(s);
    });
}

/// Which of an artist's releases and of the open release's songs the library has, by their names as compared.
#[derive(Default)]
pub struct OwnedOf {
    pub releases: HashSet<String>,
    pub songs: HashSet<String>,
}

pub fn owned_of(artist: &str, releases: &[Release], tracks: &[Track], open: Option<u64>) -> OwnedOf {
    let wanted = wishes::artist_normal(artist);
    with(|s| {
        let by = s.songs.iter().filter(|song| {
            wanted.is_some() && song.artists.iter().any(|a| wishes::artist_normal(a) == wanted)
        });
        let albums: HashSet<String> = by.clone().map(|song| wishes::plain(&song.album)).collect();
        let titles: HashSet<String> = by.map(|song| wishes::plain(&song.title)).collect();
        OwnedOf {
            releases: releases.iter().map(|r| wishes::plain(&r.title)).filter(|t| albums.contains(t)).collect(),
            songs: if open.is_some() {
                tracks.iter().map(|t| wishes::plain(&t.title)).filter(|t| titles.contains(t)).collect()
            } else {
                HashSet::new()
            },
        }
    })
}

// ---------- the searches ----------

fn query(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// A web search for where to buy it, and the same at two shops of their own.
pub fn searches(w: &Wish) -> [(&'static str, String); 3] {
    let what = format!("{} {}", w.artist, w.title);
    [
        ("Search to buy", format!("https://duckduckgo.com/?q={}", query(&format!("{what} buy download")))),
        ("Beatport", format!("https://www.beatport.com/search?q={}", query(&what))),
        ("Melon", format!("https://www.melon.com/search/total/index.htm?q={}", query(&what))),
    ]
}

// ---------- the source ----------

async fn get(url: &str, limit: usize) -> anyhow::Result<Vec<u8>> {
    let client = zed_reqwest::Client::builder()
        .user_agent("Dreepy")
        .timeout(Duration::from_secs(10))
        .redirect_policy(zed_reqwest::redirect::Policy::none())
        .build()?;
    let mut response = client.get(url).send().await?.error_for_status()?;
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if out.len() + chunk.len() > limit {
            anyhow::bail!("the answer is too large");
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

async fn ask(url: &str) -> anyhow::Result<Value> {
    let answer: Value = serde_json::from_slice(&get(url, ANSWER).await?)?;
    if let Some(why) = wishes::refusal(&answer) {
        anyhow::bail!("the source refused: {why}");
    }
    Ok(answer)
}

/// The releases of the artist of this name; None: the source has nobody of it.
async fn discography(name: &str, have: &[SongName]) -> anyhow::Result<Option<(String, Vec<Release>)>> {
    let search = ask(&format!("{API}/search/artist?limit=25&q={}", query(name.trim()))).await?;
    let namesakes = wishes::namesakes(&search, name);
    // several artists can share a name: the one whose releases the library knows, else the best known
    let known: HashSet<String> = have
        .iter()
        .filter(|s| s.artists.iter().any(|a| wishes::artist_normal(a) == wishes::artist_normal(name)))
        .map(|s| wishes::plain(&s.album))
        .collect();
    let mut first = None;
    for (id, shown) in namesakes.into_iter().take(if known.is_empty() { 1 } else { 3 }) {
        let mut pages = Vec::new();
        let mut url = Some(format!("{API}/artist/{id}/albums?limit=100"));
        while let Some(at) = url.take().filter(|_| pages.len() < PAGES) {
            let page = ask(&at).await?;
            url = wishes::next_page(&page);
            pages.push(page);
        }
        let releases = wishes::releases(&pages);
        if releases.iter().any(|r| known.contains(&wishes::plain(&r.title))) {
            return Ok(Some((shown, releases)));
        }
        first.get_or_insert((shown, releases));
    }
    Ok(first)
}

/// Looks the artist up, for the page.
pub fn look_up(name: String) {
    let name = name.trim().to_string();
    let Some((asked, have)) = with(|s| {
        if !s.saved.enabled || name.is_empty() {
            return None;
        }
        let asked = s.browse.asked + 1;
        s.browse = Browse { state: Looking::Busy, artist: name.clone(), asked, ..Browse::default() };
        s.revision += 1;
        Some((asked, s.songs.clone()))
    }) else {
        return;
    };
    crate::RUNTIME.spawn(async move {
        let found = discography(&name, &have).await;
        with(|s| {
            if s.browse.asked != asked {
                return;
            }
            match found {
                Ok(Some((artist, releases))) => {
                    (s.browse.state, s.browse.artist, s.browse.releases) = (Looking::Found, artist, releases);
                }
                Ok(None) => s.browse.state = Looking::NotFound,
                Err(e) => {
                    warn!("Discography not fetched: {e:#}");
                    s.browse.state = Looking::Offline;
                }
            }
            s.revision += 1;
        });
    });
}

/// Shows the songs of a release, or hides them.
pub fn open_release(id: Option<u64>) {
    let Some((asked, id)) = with(|s| {
        s.browse.open = id;
        s.browse.tracks = None;
        s.revision += 1;
        id.filter(|_| s.saved.enabled).map(|id| (s.browse.asked, id))
    }) else {
        return;
    };
    crate::RUNTIME.spawn(async move {
        let got = ask(&format!("{API}/album/{id}/tracks?limit=100")).await;
        with(|s| {
            if s.browse.asked != asked || s.browse.open != Some(id) {
                return;
            }
            match got {
                Ok(answer) => s.browse.tracks = Some(wishes::tracks(&answer)),
                Err(e) => {
                    warn!("Songs of the release not fetched: {e:#}");
                    (s.browse.open, s.message) = (None, Some("The songs could not be fetched.".into()));
                }
            }
            s.revision += 1;
        });
    });
}

/// The cover on this computer; None while it is not there, and then it is fetched.
pub fn cover(url: &str) -> Option<PathBuf> {
    static ASKED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
    if !(wishes::at(url, "dzcdn.net") || wishes::at(url, "deezer.com")) {
        return None;
    }
    let dir = with(|s| s.dir.clone().filter(|_| s.saved.enabled))?.join("dreepy-covers");
    let name: String = url.chars().rev().filter(char::is_ascii_alphanumeric).take(100).collect();
    let file = dir.join(name);
    if file.is_file() {
        return Some(file);
    }
    if !ASKED.lock().unwrap_or_else(|e| e.into_inner()).insert(url.to_string()) {
        return None;
    }
    let (url, to) = (url.to_string(), file);
    crate::RUNTIME.spawn(async move {
        let Ok(bytes) = get(&url, COVER).await else { return };
        let part = to.with_extension("part");
        if std::fs::create_dir_all(&dir).is_ok()
            && std::fs::write(&part, bytes).is_ok()
            && std::fs::rename(part, &to).is_ok()
        {
            with(|s| s.revision += 1);
        }
    });
    None
}

// ---------- the library ----------

/// Every song of the library with its names.
pub async fn library_songs(pool: &SqlitePool) -> sqlx::Result<Vec<LibrarySong>> {
    type Raw = (String, String, Option<String>, Option<String>, String);
    let rows: Vec<Raw> = sqlx::query_as(
        "SELECT t.location, t.title, t.artists, a.title, \
         (SELECT json_group_array(ar.name) FROM album_artist aa JOIN artist ar ON ar.id = aa.artist_id \
          WHERE aa.album_id = t.album_id) \
         FROM track t LEFT JOIN album a ON a.id = t.album_id",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(location, title, artists, album, album_artists)| {
            let list = |json: &str| serde_json::from_str::<Vec<String>>(json).unwrap_or_else(|_| vec![json.to_string()]);
            let mut names: Vec<String> = artists.as_deref().map(list).unwrap_or_default();
            names.extend(list(&album_artists));
            LibrarySong {
                path: PathBuf::from(location),
                names: SongName { artists: names, album: album.unwrap_or_default(), title },
            }
        })
        .collect())
}

fn into_of(s: &Shared) -> Option<PathBuf> {
    s.saved.into.clone().filter(|f| s.roots.contains(f)).or_else(|| s.roots.first().cloned())
}

/// The library folder a song is in, and its path inside it with forward slashes.
pub fn inside_library(path: &Path) -> Option<String> {
    let roots = with(|s| s.roots.clone());
    let rest = roots.iter().find_map(|r| path.strip_prefix(r).ok())?;
    let parts: Option<Vec<&str>> = rest.components().map(|c| c.as_os_str().to_str()).collect();
    parts.filter(|p| !p.is_empty()).map(|p| p.join("/"))
}

pub fn set_watch(folder: Option<PathBuf>) {
    with(|s| {
        // what was copied from another folder may be taken again from this one
        s.saved.watch = folder;
        s.message = None;
        s.revision += 1;
        save(s);
    });
}

pub fn set_into(folder: PathBuf) {
    with(|s| {
        s.saved.into = Some(folder);
        s.revision += 1;
        save(s);
    });
}

pub fn say(message: impl Into<String>) {
    let message = message.into();
    with(|s| {
        s.message = Some(message);
        s.revision += 1;
    });
}

// ---------- the app's side ----------

/// Called once the player is up: the library is read and the watched folder looked into, now and then.
pub fn ready(cx: &mut App) {
    let pool = cx.global::<Pool>().0.clone();
    // known before the link's first sync, which sends songs by their place in these
    let roots = library_roots(cx);
    with(|s| (s.pool, s.roots) = (Some(pool), roots));
    std::thread::Builder::new()
        .name("dreepy-wishlist".into())
        .spawn(keep_looking)
        .map_err(|e| warn!("no watched folder: {e}"))
        .ok();
}

fn keep_looking() {
    let mut looked: Option<(Instant, u64)> = None;
    let mut waiting = Waiting::new();
    loop {
        std::thread::sleep(Duration::from_secs(1));
        let (on, pool, revision) = with(|s| (s.saved.enabled, s.pool.clone(), s.revision));
        let Some(pool) = pool.filter(|_| on) else { continue };
        // at once after the list changed, else now and then
        if looked.is_some_and(|(at, seen)| seen == revision && at.elapsed() < LOOK_EVERY) {
            continue;
        }
        match crate::RUNTIME.block_on(library_songs(&pool)) {
            Ok(songs) => with(|s| {
                s.songs = songs.into_iter().map(|l| l.names).collect();
                let owned = wishes::owned(&s.saved.wishes, &s.songs);
                if owned != s.owned {
                    s.owned = owned;
                    s.revision += 1;
                }
            }),
            Err(e) => warn!("The wishlist could not read the library: {e}"),
        }
        look_into_watched(&mut waiting);
        looked = Some((Instant::now(), with(|s| s.revision)));
    }
}

fn look_into_watched(waiting: &mut Waiting) {
    let Some((folder, into, wishes, mut seen)) = with(|s| {
        let folder = s.saved.watch.clone()?;
        let into = into_of(s)?;
        // what the library has already is not copied in again
        let open: Vec<Wish> = s.saved.wishes.iter().filter(|w| w.is_release() || !s.owned.contains(&w.key)).cloned().collect();
        Some((folder, into, open, s.saved.seen.clone()))
    }) else {
        return;
    };
    let (arrived, problem) = watch::take(&folder, &into, &wishes, &mut seen, waiting, SystemTime::now());
    with(|s| {
        if seen != s.saved.seen {
            s.saved.seen = seen;
            save(s);
        }
        if let Some(problem) = problem {
            s.message = Some(problem);
            s.revision += 1;
        }
        if !arrived.is_empty() {
            s.message = Some(match arrived.len() {
                1 => "Copied 1 new song into the library.".to_string(),
                n => format!("Copied {n} new songs into the library."),
            });
            s.scan_due = true;
            s.revision += 1;
        }
    });
}

pub fn library_roots(cx: &App) -> Vec<PathBuf> {
    let paths = &cx.global::<SettingsGlobal>().model.read(cx).scanning.paths;
    paths.iter().map(|p| p.as_std_path().to_path_buf()).collect()
}

/// On the app's side, every tick: the library's folders are noted, and what was copied in is read.
pub fn tick(cx: &mut App) {
    let roots = library_roots(cx);
    let scan = with(|s| {
        if s.roots != roots {
            s.roots = roots;
            s.revision += 1;
        }
        std::mem::take(&mut s.scan_due)
    });
    if scan {
        cx.global::<ScanInterface>().scan();
        // the phone gets them once they are in the library
        super::link::sync_in(Duration::from_secs(30));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestDatabase;

    #[test]
    fn a_search_is_safe_in_an_address() {
        let w = Wish { artist: "AC/DC".into(), title: "T&N #1".into(), ..Default::default() };
        let [(_, buy), ..] = searches(&w);
        assert_eq!(buy, "https://duckduckgo.com/?q=AC%2FDC%20T%26N%20%231%20buy%20download");
    }

    #[tokio::test]
    async fn the_library_gives_artists_and_album() {
        let db = TestDatabase::new("dreepy-wishlist").await;
        let pool = db.pool();
        sqlx::query(
            "INSERT INTO track (id, title, title_sortable, duration, location, artists) \
             VALUES (1, 'One', 'one', 100, '/music/one.flac', '[\"A\",\"B\"]')",
        )
        .execute(pool)
        .await
        .unwrap();
        let songs = library_songs(pool).await.unwrap();
        assert_eq!(songs[0].names.artists, ["A", "B"]);
        assert_eq!(songs[0].names.title, "One");
        db.close().await;
    }
}
