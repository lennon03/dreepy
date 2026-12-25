//! Sync with the phone, the player's side: its settings, the job that runs, and the playlists and Liked Songs in upstream's
//! database. The sync itself is the `dreepy-sync` crate (`desktop/sync`).

use std::{
    collections::HashMap,
    path::{Component, Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use dreepy_sync::{
    encode::DEFAULT_KBPS,
    paths::key,
    playlist_file,
    plan::{Actions, Choice, LIKES, ListOp, Options, Side, SyncList, apply_op, resolve},
    run::{self, Outcome, Progress, Session, Setup},
};
use gpui::{App, AsyncApp, PathPromptOptions};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tracing::warn;

use super::wishlist;

use crate::{
    library::{
        db,
        scan::{ScanEvent, ScanInterface},
    },
    ui::{
        app::Pool,
        models::{LIKED_SONGS_PLAYLIST_ID, Models, PlaylistEvent},
    },
};

use super::state;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    /// The side with the main library.
    pub main: Side,
    /// The other side gets Opus copies.
    pub compress: bool,
    /// Their bitrate, kb/s.
    pub kbps: u32,
    /// The library folder that is synced.
    pub folder: Option<PathBuf>,
    /// The phone's address as last typed.
    pub address: String,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs {
            main: Side::Computer,
            compress: false,
            kbps: DEFAULT_KBPS,
            folder: None,
            address: String::new(),
        }
    }
}

fn data_dir() -> Option<PathBuf> {
    state::view().map(|v| v.data_dir)
}

pub fn prefs() -> Prefs {
    data_dir()
        .and_then(|d| std::fs::read(d.join("dreepy-sync.json")).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

pub fn set_prefs(change: impl FnOnce(&mut Prefs)) {
    let mut prefs = prefs();
    change(&mut prefs);
    let Some(dir) = data_dir() else {
        return;
    };
    let write = || -> anyhow::Result<()> {
        std::fs::create_dir_all(&dir)?;
        let part = dir.join("dreepy-sync.json.part");
        std::fs::write(&part, serde_json::to_vec_pretty(&prefs)?)?;
        std::fs::rename(part, dir.join("dreepy-sync.json"))?;
        Ok(())
    };
    if let Err(e) = write() {
        warn!("Could not save the sync settings: {e}");
    }
}

// ---------- the job ----------

pub struct Review {
    pub session: Session,
    pub choices: HashMap<String, Choice>,
    /// What would be replaced is shown, to be agreed to.
    pub confirming: bool,
}

impl Review {
    pub fn actions(&self) -> Actions {
        resolve(&self.session.plan, &self.choices)
    }

    fn new(session: Session) -> Self {
        let choices = session
            .plan
            .conflicts
            .iter()
            .map(|c| (c.id().to_string(), c.default_choice()))
            .collect();
        Review {
            session,
            choices,
            confirming: false,
        }
    }
}

pub struct Done {
    pub outcome: Outcome,
    /// Songs that arrived but the library did not read.
    pub unread: usize,
    /// Why the playlists here were not changed.
    pub lists_problem: Option<String>,
}

pub enum Job {
    /// Nothing runs; why the last try failed.
    Idle(Option<String>),
    Busy {
        step: String,
        progress: Option<Progress>,
        cancel: Arc<AtomicBool>,
    },
    Review(Box<Review>),
    /// The files are moved; the library and playlists here are next.
    Arrived(Box<(Session, Actions, Outcome)>),
    Done(Box<Done>),
}

static JOB: Mutex<Job> = Mutex::new(Job::Idle(None));

pub fn job() -> MutexGuard<'static, Job> {
    JOB.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn cancel() {
    if let Job::Busy { cancel, step, .. } = &mut *job() {
        cancel.store(true, Ordering::Relaxed);
        *step = "Cancelling…".into();
    }
}

pub fn close() {
    let mut job = job();
    if !matches!(*job, Job::Busy { .. } | Job::Arrived(_)) {
        *job = Job::Idle(None);
    }
}

fn set_step(text: String) {
    if let Job::Busy { step, .. } = &mut *job() {
        *step = text;
    }
}

fn busy(step: &str, cancel: Arc<AtomicBool>) {
    *job() = Job::Busy {
        step: step.into(),
        progress: None,
        cancel,
    };
}

/// Draws the page again while a job runs.
async fn watch(cx: &mut AsyncApp) {
    loop {
        cx.background_executor()
            .timer(Duration::from_millis(150))
            .await;
        cx.update(|cx| cx.refresh_windows());
        if !matches!(*job(), Job::Busy { .. }) {
            break;
        }
    }
}

pub fn compare(cx: &mut App, folder: PathBuf, code: String) {
    if matches!(*job(), Job::Busy { .. } | Job::Arrived(_)) {
        return;
    }
    let Some(dir) = data_dir() else {
        return;
    };
    let prefs = prefs();
    let pool = cx.global::<Pool>().0.clone();
    let cancel = Arc::new(AtomicBool::new(false));
    busy("Reading this computer's playlists…", cancel.clone());
    // left by a sync that the app did not live to finish
    let _ = std::fs::remove_dir_all(dir.join("dreepy-sync-work"));
    let lists = crate::RUNTIME.spawn({
        let folder = folder.clone();
        async move { read_lists(&pool, &folder).await }
    });
    cx.spawn(async move |cx| {
        let (playlists, likes) = match lists.await {
            Ok(Ok(lists)) => lists,
            Ok(Err(e)) => return fail(cx, format!("Could not read the playlists: {e}")),
            Err(e) => return fail(cx, e.to_string()),
        };
        let setup = Setup {
            address: prefs.address,
            code,
            folder,
            options: Options {
                main: prefs.main,
                compress: prefs.compress,
            },
            kbps: prefs.kbps,
            memory_file: dir.join("dreepy-sync-memory.json"),
            playlists,
            likes,
        };
        std::thread::spawn(move || {
            let cancelled = cancel.clone();
            let result = run::compare(setup, cancel, &mut set_step);
            *job() = match result {
                _ if cancelled.load(Ordering::Relaxed) => Job::Idle(None),
                Ok(session) => Job::Review(Box::new(Review::new(session))),
                Err(e) => Job::Idle(Some(format!("{e:#}"))),
            };
        });
        watch(cx).await;
    })
    .detach();
    cx.refresh_windows();
}

fn fail(cx: &mut AsyncApp, why: String) {
    *job() = Job::Idle(Some(why));
    cx.update(|cx| cx.refresh_windows());
}

/// The differences kept on purpose are asked about again.
pub fn forget() {
    let mut job = job();
    if let Job::Review(review) = &mut *job {
        review.session.forget();
        review.choices = review
            .session
            .plan
            .conflicts
            .iter()
            .map(|c| (c.id().to_string(), c.default_choice()))
            .collect();
    }
}

pub fn execute(cx: &mut App) {
    let review = {
        let mut job = job();
        match std::mem::replace(&mut *job, Job::Idle(None)) {
            Job::Review(review) => review,
            other => {
                *job = other;
                return;
            }
        }
    };
    let actions = review.actions();
    let mut session = review.session;
    let cancel = session.cancel_flag();
    cancel.store(false, Ordering::Relaxed);
    busy("Copying…", cancel);
    std::thread::spawn(move || {
        let outcome = session.execute(&actions, &mut |p| {
            if let Job::Busy { progress, .. } = &mut *job() {
                *progress = Some(p.clone());
            }
        });
        *job() = Job::Arrived(Box::new((session, actions, outcome)));
    });
    cx.spawn(async move |cx| {
        watch(cx).await;
        finish(cx).await;
    })
    .detach();
    cx.refresh_windows();
}

/// The computer's end: the library reads what arrived, then the playlists change.
async fn finish(cx: &mut AsyncApp) {
    let arrived = {
        let mut job = job();
        match std::mem::replace(&mut *job, Job::Idle(None)) {
            Job::Arrived(arrived) => arrived,
            other => {
                *job = other;
                return;
            }
        }
    };
    let (mut session, actions, mut outcome) = *arrived;
    let folder = session.folder().to_path_buf();
    let pool = cx.update(|cx| cx.global::<Pool>().0.clone());
    let cancel = Arc::new(AtomicBool::new(false));
    busy("Adding what arrived to the library…", cancel.clone());
    cx.update(|cx| cx.refresh_windows());
    let unread = read_into_library(cx, &pool, &folder, &outcome.received, &cancel).await;

    set_step("Updating the playlists…".into());
    cx.update(|cx| cx.refresh_windows());
    let ops = std::mem::take(&mut outcome.computer_lists);
    let task = crate::RUNTIME.spawn({
        let pool = pool.clone();
        async move { apply_lists(&pool, &folder, &ops).await }
    });
    let lists_problem = match task.await {
        Ok(Ok(changed)) => {
            cx.update(|cx| {
                let tracker = cx.global::<Models>().playlist_tracker.clone();
                tracker.update(cx, |_, cx| {
                    for id in changed {
                        cx.emit(PlaylistEvent::PlaylistUpdated(id));
                    }
                });
            });
            None
        }
        Ok(Err(e)) => Some(e.to_string()),
        Err(e) => Some(e.to_string()),
    };
    if lists_problem.is_none() {
        session.finish(&actions, &outcome);
    }
    *job() = Job::Done(Box::new(Done {
        outcome,
        unread,
        lists_problem,
    }));
    cx.update(|cx| cx.refresh_windows());
}

/// Asks for a scan and waits until the songs are in the library. Gives how many are not.
async fn read_into_library(
    cx: &mut AsyncApp,
    pool: &SqlitePool,
    folder: &Path,
    received: &[String],
    cancel: &AtomicBool,
) -> usize {
    if received.is_empty() {
        return 0;
    }
    cx.update(|cx| cx.global::<ScanInterface>().scan());
    let (mut missing, mut since) = (received.len(), Instant::now());
    loop {
        cx.background_executor().timer(Duration::from_secs(1)).await;
        let task = crate::RUNTIME.spawn({
            let (pool, folder) = (pool.clone(), folder.to_path_buf());
            async move { tracks(&pool, &folder).await }
        });
        let Ok(Ok(known)) = task.await else {
            return missing;
        };
        let by_path: HashMap<String, i64> = known.iter().map(|(id, p)| (key(p), *id)).collect();
        let now = received
            .iter()
            .filter(|p| !by_path.contains_key(&key(p)))
            .count();
        if now != missing {
            (missing, since) = (now, Instant::now());
        }
        let idle = cx.update(|cx| {
            matches!(
                cx.global::<Models>().scan_state.read(cx),
                ScanEvent::ScanCompleteIdle
                    | ScanEvent::ScanCompleteWatching
                    | ScanEvent::TargetedRescanComplete
            )
        });
        // a song the player cannot read never turns up
        let quiet = since.elapsed();
        if missing == 0
            || cancel.load(Ordering::Relaxed)
            || (idle && quiet > Duration::from_secs(15))
            || quiet > Duration::from_secs(300)
        {
            return missing;
        }
    }
}

// ---------- playlist files ----------

static IMPORTED: Mutex<Option<String>> = Mutex::new(None);

/// What the last import of playlist files came to.
pub fn imported() -> Option<String> {
    IMPORTED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Asks for M3U files (Mornye exports them) and makes a playlist of each, of the songs the library has. A playlist of the
/// same name gets what it lacks; nothing is taken out of one.
pub fn import_playlists(cx: &mut App) {
    let picked = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: true,
        prompt: Some("Choose playlist files".into()),
    });
    let pool = cx.global::<Pool>().0.clone();
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(files))) = picked.await else {
            return;
        };
        let task = crate::RUNTIME.spawn(async move { import_files(&pool, &files).await });
        let (changed, said) = match task.await {
            Ok(Ok(done)) => done,
            Ok(Err(e)) => (Vec::new(), format!("The playlists could not be imported: {e:#}")),
            Err(e) => (Vec::new(), e.to_string()),
        };
        *IMPORTED.lock().unwrap_or_else(|e| e.into_inner()) = Some(said);
        cx.update(|cx| {
            let tracker = cx.global::<Models>().playlist_tracker.clone();
            tracker.update(cx, |_, cx| {
                for id in changed {
                    cx.emit(PlaylistEvent::PlaylistUpdated(id));
                }
            });
            cx.refresh_windows();
        });
    })
    .detach();
}

/// A playlist file is a list of names: anything larger is something else.
const PLAYLIST_BYTES: u64 = 16 << 20;

async fn import_files(pool: &SqlitePool, files: &[PathBuf]) -> anyhow::Result<(Vec<i64>, String)> {
    let songs: Vec<_> = wishlist::library_songs(pool).await?.into_iter().map(|s| (s.path, s.names)).collect();
    let ids: Vec<(i64, String)> = sqlx::query_as("SELECT id, location FROM track").fetch_all(pool).await?;
    let ids: HashMap<PathBuf, i64> = ids.into_iter().map(|(id, l)| (PathBuf::from(l), id)).collect();
    let (mut changed, mut lines) = (Vec::new(), Vec::new());
    for file in files {
        let name = playlist_file::name_of(file);
        if std::fs::metadata(file)?.len() > PLAYLIST_BYTES || name.is_empty() {
            lines.push(format!("{}: not a playlist file.", file.display()));
            continue;
        }
        let text = String::from_utf8_lossy(&std::fs::read(file)?).into_owned();
        let entries = playlist_file::parse(&text);
        let (found, missing) = playlist_file::resolve(&entries, &songs);
        let tracks: Vec<i64> = found.iter().filter_map(|&i| ids.get(&songs[i].0).copied()).collect();
        if tracks.is_empty() {
            lines.push(format!("{name}: none of its songs are in the library."));
            continue;
        }
        let existing = playlists(pool)
            .await?
            .into_iter()
            .find(|p| p.0 != LIKED_SONGS_PLAYLIST_ID && key(p.1.trim()) == key(&name));
        let id = match existing {
            Some(p) => p.0,
            None => db::create_playlist(pool, &name).await?,
        };
        for &track in &tracks {
            db::add_tracks_to_playlist_if_missing(pool, id, &[track]).await?;
        }
        changed.push(id);
        lines.push(match missing {
            0 => format!("{name}: {} songs.", tracks.len()),
            n => format!("{name}: {} songs, {n} not in the library.", tracks.len()),
        });
    }
    Ok((changed, lines.join("\n")))
}

// ---------- the database ----------

/// The path of a library file inside `folder`, with forward slashes; None when it is not in it.
fn inside(location: &str, folder: &Path) -> Option<String> {
    let location = Path::new(location);
    let rest = match location.strip_prefix(folder) {
        Ok(rest) => rest.to_path_buf(),
        Err(_) => {
            let folder = std::fs::canonicalize(folder).ok()?;
            std::fs::canonicalize(location)
                .ok()?
                .strip_prefix(folder)
                .ok()?
                .to_path_buf()
        }
    };
    let parts: Option<Vec<&str>> = rest
        .components()
        .map(|c| match c {
            Component::Normal(part) => part.to_str(),
            _ => None,
        })
        .collect();
    parts.filter(|p| !p.is_empty()).map(|p| p.join("/"))
}

/// The library's songs in the folder: (track id, path inside it).
async fn tracks(pool: &SqlitePool, folder: &Path) -> sqlx::Result<Vec<(i64, String)>> {
    let rows: Vec<(i64, String)> = sqlx::query_as("SELECT id, location FROM track")
        .fetch_all(pool)
        .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(id, location)| Some((id, inside(&location, folder)?)))
        .collect())
}

/// (playlist id, name, the track ids in order)
async fn playlists(pool: &SqlitePool) -> sqlx::Result<Vec<(i64, String, Vec<i64>)>> {
    let rows: Vec<(i64, String, Option<i64>)> = sqlx::query_as(
        "SELECT p.id, p.name, i.track_id FROM playlist p \
         LEFT JOIN playlist_item i ON i.playlist_id = p.id \
         ORDER BY p.position, p.id, i.position",
    )
    .fetch_all(pool)
    .await?;
    let mut out: Vec<(i64, String, Vec<i64>)> = Vec::new();
    for (id, name, track) in rows {
        if out.last().is_none_or(|p| p.0 != id) {
            out.push((id, name, Vec::new()));
        }
        if let (Some(track), Some(list)) = (track, out.last_mut()) {
            list.2.push(track);
        }
    }
    Ok(out)
}

/// The playlists and Liked Songs as the sync takes them: songs by their path inside the folder.
async fn read_lists(
    pool: &SqlitePool,
    folder: &Path,
) -> sqlx::Result<(Vec<SyncList>, Vec<String>)> {
    let paths: HashMap<i64, String> = tracks(pool, folder).await?.into_iter().collect();
    let (mut lists, mut likes) = (Vec::new(), Vec::new());
    for (id, name, ids) in playlists(pool).await? {
        let songs: Vec<String> = ids.iter().filter_map(|i| paths.get(i).cloned()).collect();
        if id == LIKED_SONGS_PLAYLIST_ID {
            likes = songs;
        } else {
            lists.push(SyncList { name, songs });
        }
    }
    Ok((lists, likes))
}

/// Makes the changes the sync asked for. Gives the playlists that changed.
async fn apply_lists(pool: &SqlitePool, folder: &Path, ops: &[ListOp]) -> sqlx::Result<Vec<i64>> {
    let known = tracks(pool, folder).await?;
    let by_path: HashMap<String, i64> = known.iter().map(|(id, p)| (key(p), *id)).collect();
    let by_id: HashMap<i64, String> = known.into_iter().collect();
    let mut changed = Vec::new();
    for op in ops {
        let all = playlists(pool).await?;
        let have = if op.name() == LIKES {
            all.iter().find(|p| p.0 == LIKED_SONGS_PLAYLIST_ID)
        } else {
            all.iter().find(|p| {
                p.0 != LIKED_SONGS_PLAYLIST_ID && key(p.1.trim()) == key(op.name().trim())
            })
        };
        if have.is_some() && matches!(op, ListOp::Create { .. }) {
            continue; // made meanwhile: it is not touched
        }
        let (id, now) = match have {
            Some(p) => (p.0, p.2.clone()),
            None => (db::create_playlist(pool, op.name()).await?, Vec::new()),
        };
        let next = apply_op(
            &now,
            op,
            |i| by_id.get(&i).cloned(),
            |p| by_path.get(&key(p)).copied(),
        );
        if let Some(added) = next.strip_prefix(now.as_slice()) {
            // only more at the end: what is there stays as it is, with the day it was added
            db::add_tracks_to_playlist_if_missing(pool, id, added).await?;
        } else {
            let mut tx = pool.begin().await?;
            sqlx::query(include_str!("../../queries/playlist/empty_playlist.sql"))
                .bind(id)
                .execute(&mut *tx)
                .await?;
            for track in &next {
                sqlx::query(include_str!("../../queries/playlist/add_track.sql"))
                    .bind(id)
                    .bind(*track)
                    .execute(&mut *tx)
                    .await?;
            }
            tx.commit().await?;
        }
        changed.push(id);
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestDatabase;

    async fn track(pool: &SqlitePool, id: i64, location: &str) {
        sqlx::query("INSERT INTO track (id, title, title_sortable, duration, location) VALUES ($1, 't', 't', 1, $2)")
            .bind(id)
            .bind(location)
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn playlists_and_likes_are_read_and_changed_by_path() {
        let db = TestDatabase::new("dreepy-sync-lists").await;
        let pool = db.pool();
        let folder = Path::new("/music");
        track(pool, 1, "/music/A/one.flac").await;
        track(pool, 2, "/music/two.mp3").await;
        track(pool, 3, "/elsewhere/three.mp3").await;
        let mix = db::create_playlist(pool, "Mix").await.unwrap();
        for id in [2, 3, 1] {
            db::add_playlist_item(pool, mix, id).await.unwrap();
        }
        db::add_playlist_item(pool, LIKED_SONGS_PLAYLIST_ID, 1)
            .await
            .unwrap();

        let (lists, likes) = read_lists(pool, folder).await.unwrap();
        assert_eq!(likes, ["A/one.flac"]);
        assert_eq!(lists[0].name, "Mix");
        assert_eq!(lists[0].songs, ["two.mp3", "A/one.flac"]);

        let song = |p: &str| p.to_string();
        let ops = [
            ListOp::Add {
                name: LIKES.into(),
                songs: vec![song("two.mp3")],
            },
            // the other side's order, the song outside the folder stays
            ListOp::Set {
                name: "mix".into(),
                songs: vec![song("a/ONE.flac")],
                over: vec![song("a/one.flac"), song("two.mp3")],
            },
            ListOp::Create {
                name: "New".into(),
                songs: vec![song("two.mp3"), song("gone.mp3")],
            },
            ListOp::Create {
                name: "Mix".into(),
                songs: vec![],
            },
        ];
        assert_eq!(apply_lists(pool, folder, &ops).await.unwrap().len(), 3);
        let all = playlists(pool).await.unwrap();
        let of = |name: &str| {
            all.iter()
                .find(|p| p.1 == name)
                .map(|p| p.2.clone())
                .unwrap()
        };
        assert_eq!(of("Liked Songs"), [1, 2]);
        assert_eq!(of("Mix"), [1, 3]);
        assert_eq!(of("New"), [2]);
        db.close().await;
    }

    #[tokio::test]
    async fn an_imported_playlist_holds_what_the_library_has_and_is_not_doubled() {
        let db = TestDatabase::new("dreepy-import").await;
        let pool = db.pool();
        for (id, title) in [(1, "One"), (2, "Two")] {
            sqlx::query(
                "INSERT INTO track (id, title, title_sortable, duration, location, artists) \
                 VALUES ($1, $2, $2, 100, $3, '[\"A\"]')",
            )
            .bind(id)
            .bind(title)
            .bind(format!("/music/A/{title}.flac"))
            .execute(pool)
            .await
            .unwrap();
        }
        let file = std::env::temp_dir().join(format!("dreepy-import-{}.m3u8", std::process::id()));
        std::fs::write(&file, "#EXTM3U\n#EXTINF:100,A - Two\n/sdcard/Music/x.flac\nMusic/A/One.flac\ngone.flac\n").unwrap();
        let name = playlist_file::name_of(&file);

        for _ in 0..2 {
            let (changed, said) = import_files(pool, std::slice::from_ref(&file)).await.unwrap();
            assert_eq!(said, format!("{name}: 2 songs, 1 not in the library."));
            let tracks: Vec<i64> = sqlx::query_scalar("SELECT track_id FROM playlist_item WHERE playlist_id = $1 ORDER BY position")
                .bind(changed[0])
                .fetch_all(pool)
                .await
                .unwrap();
            assert_eq!(tracks, [2, 1]);
        }
        assert_eq!(playlists(pool).await.unwrap().iter().filter(|p| p.1 == name).count(), 1);
        std::fs::remove_file(file).unwrap();
        db.close().await;
    }
}
