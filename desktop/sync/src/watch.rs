//! The watched folder: where bought files land. A song that is wished for is copied into the library; the original stays
//! where it is.

use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use lofty::{
    file::TaggedFileExt,
    probe::Probe,
    tag::{Accessor, ItemKey},
};

use crate::{
    files::{Temp, temp_name},
    paths::{Kind, extension, kind_of},
    wishlist::{SongName, Wish, is_wished},
};

/// How deep below the watched folder files are looked for.
const DEPTH: usize = 4;
/// A file must have been seen unchanged this long: a download under way is not taken.
pub const STILL: Duration = Duration::from_secs(20);

/// A copied file, so that it is not copied again: its path, size and time of change.
pub type Seen = (PathBuf, u64, u64);

/// The files that are being watched for a change, with when each was first seen as it is now. Its own times do not tell
/// that: Windows gives a copy the old time of the file it is made from.
pub type Waiting = BTreeMap<Seen, SystemTime>;

/// The song files under `folder` that have lain still and are not in `seen`.
pub fn candidates(folder: &Path, seen: &BTreeSet<Seen>, waiting: &mut Waiting, now: SystemTime) -> Vec<Seen> {
    fn walk(dir: &Path, depth: usize, out: &mut Vec<(PathBuf, fs::Metadata)>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            // links are not followed: only what lies in the folder
            let Ok(meta) = fs::symlink_metadata(&path) else { continue };
            if meta.is_dir() && depth > 0 {
                walk(&path, depth - 1, out);
            } else if meta.is_file() {
                out.push((path, meta));
            }
        }
    }
    let mut found = Vec::new();
    walk(folder, DEPTH, &mut found);
    let present: Vec<Seen> = found
        .into_iter()
        .filter(|(p, _)| p.to_str().is_some_and(|p| kind_of(p) == Some(Kind::Song)))
        .filter_map(|(path, meta)| {
            let changed = meta.modified().ok()?;
            if meta.len() == 0 {
                return None;
            }
            let at = changed.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_secs();
            Some((path, meta.len(), at))
        })
        .filter(|s| !seen.contains(s))
        .collect();
    // what has changed or gone starts over
    *waiting = present.into_iter().map(|s| (s.clone(), waiting.get(&s).copied().unwrap_or(now))).collect();
    waiting
        .iter()
        .filter(|(s, first)| now.duration_since(**first).unwrap_or_default() >= STILL && !in_use(&s.0))
        .map(|(s, _)| s.clone())
        .collect()
}

/// Someone still writes it. A slow copy under Windows shows its full size from the start, so it is asked for alone,
/// which is refused while another program has it open. Elsewhere its size and time go on changing.
#[cfg(windows)]
fn in_use(path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    fs::OpenOptions::new().read(true).share_mode(0).open(path).is_err()
}

#[cfg(not(windows))]
fn in_use(_: &Path) -> bool {
    false
}

/// What the file's tags call it; None when it has no title and artist.
pub fn names(path: &Path) -> Option<SongName> {
    let file = Probe::open(path).ok()?.guess_file_type().ok()?.read().ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag())?;
    let mut artists: Vec<String> = tag.artist().map(|a| a.into_owned()).into_iter().collect();
    artists.extend(tag.get_string(ItemKey::AlbumArtist).map(String::from));
    let song = SongName {
        artists,
        album: tag.album().map(|a| a.into_owned()).unwrap_or_default(),
        title: tag.title().map(|t| t.into_owned()).unwrap_or_default(),
    };
    (!song.artists.is_empty() && !song.title.is_empty()).then_some(song)
}

/// A tag as a folder name both this computer and the phone can hold.
fn folder_name(text: &str) -> String {
    let clean: String = text
        .chars()
        .map(|c| if c.is_control() || "\"*:<>?\\|/".contains(c) { '_' } else { c })
        .take(60)
        .collect();
    let clean = clean.trim().trim_matches('.').trim();
    let reserved = ["con", "prn", "aux", "nul"];
    if clean.is_empty() || reserved.contains(&clean.to_lowercase().as_str()) {
        "Unknown".into()
    } else {
        clean.into()
    }
}

/// Where a bought song goes inside the library folder: artist / album / its own file name.
pub fn place(library: &Path, song: &SongName, file: &Path) -> Option<PathBuf> {
    let name = file.file_name()?;
    // the album's artist, when there is one, keeps a compilation together
    let artist = song.artists.last()?;
    let mut to = library.join(folder_name(artist));
    if !song.album.is_empty() {
        to.push(folder_name(&song.album));
    }
    Some(to.join(name))
}

/// Copies `file` to `to`; false when something is there already (it is left as it is).
pub fn copy(file: &Path, to: &Path) -> std::io::Result<bool> {
    let dir = to.parent().ok_or_else(|| std::io::Error::other("no folder"))?;
    fs::create_dir_all(dir)?;
    if to.exists() {
        return Ok(false);
    }
    let temp = Temp(temp_name(dir));
    fs::copy(file, &temp.0)?;
    fs::rename(&temp.0, to)?;
    Ok(true)
}

/// One look at the watched folder: copies what is wished for into `library`. Every file looked at and decided on goes into
/// `seen`; a file of no wish stays out, so a wish made later still finds it. Gives the songs that arrived.
pub fn take(
    folder: &Path,
    library: &Path,
    wishes: &[Wish],
    seen: &mut BTreeSet<Seen>,
    waiting: &mut Waiting,
    now: SystemTime,
) -> (Vec<PathBuf>, Option<String>) {
    let (mut arrived, mut problem) = (Vec::new(), None);
    // a folder inside the library, or around it, would be copied into itself
    if wishes.is_empty() || library.starts_with(folder) || folder.starts_with(library) {
        return (arrived, problem);
    }
    for found in candidates(folder, seen, waiting, now) {
        let Some(song) = names(&found.0) else { continue };
        if !wishes.iter().any(|w| is_wished(w, &song)) {
            continue;
        }
        let Some(to) = place(library, &song, &found.0) else { continue };
        match copy(&found.0, &to) {
            Ok(new) => {
                if new {
                    arrived.push(to);
                }
                seen.insert(found);
            }
            Err(e) => problem = Some(format!("Could not copy {}: {e}", extension_free(&found.0))),
        }
    }
    (arrived, problem)
}

fn extension_free(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let e = extension(&name);
    name.strip_suffix(&format!(".{e}")).map_or(name.clone(), String::from)
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    #[test]
    fn a_wished_file_is_copied_once_and_the_original_stays() {
        let root = std::env::temp_dir().join(format!("dreepy-watch-{}", std::process::id()));
        // a failed run before this one may have left it
        let _ = fs::remove_dir_all(&root);
        let (from, library) = (root.join("Downloads"), root.join("Music"));
        fs::create_dir_all(from.join("bought")).unwrap();
        fs::create_dir_all(&library).unwrap();
        let tagged = from.join("bought/tone.flac");
        fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("testdata/tone.flac"), &tagged).unwrap();
        fs::write(from.join("half.flac"), b"not a song").unwrap();
        let song = names(&tagged).expect("the test tone has tags");
        let wish = Wish {
            key: "track:1".into(),
            artist: song.artists[0].clone(),
            title: song.title.clone(),
            album: "x".into(),
            ..Default::default()
        };

        // as Windows leaves a copy: it has the old time of the file it was made from, which says nothing
        let day = Duration::from_secs(86_400);
        fs::File::options().write(true).open(&tagged).unwrap().set_modified(SystemTime::now() - day).unwrap();

        let (mut seen, mut waiting) = (BTreeSet::new(), Waiting::new());
        let mut look = |seen: &mut BTreeSet<Seen>, at: SystemTime| take(&from, &library, std::slice::from_ref(&wish), seen, &mut waiting, at);
        // just appeared: it may still be arriving
        let now = SystemTime::now();
        assert!(look(&mut seen, now).0.is_empty());
        assert!(look(&mut seen, now + STILL / 2).0.is_empty());
        // it grew: the wait starts over
        fs::File::options().append(true).open(&tagged).unwrap().write_all(&[0]).unwrap();
        assert!(look(&mut seen, now + STILL).0.is_empty());
        let later = now + STILL * 3;
        #[cfg(windows)]
        {
            let writing = fs::File::options().append(true).open(&tagged).unwrap();
            assert!(look(&mut seen, later).0.is_empty());
            drop(writing);
        }
        let (arrived, problem) = look(&mut seen, later);
        assert_eq!(problem, None);
        assert_eq!(arrived.len(), 1);
        assert!(arrived[0].starts_with(&library) && arrived[0].exists() && tagged.exists());
        assert!(look(&mut seen, later).0.is_empty());
        // nothing is taken from a folder that holds the library
        let (mut seen, mut waiting) = (BTreeSet::new(), Waiting::new());
        for at in [now, later] {
            assert!(take(&root, &library, std::slice::from_ref(&wish), &mut seen, &mut waiting, at).0.is_empty());
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn folder_names_are_safe_on_both_sides() {
        assert_eq!(folder_name("AC/DC"), "AC_DC");
        assert_eq!(folder_name(".."), "Unknown");
        assert_eq!(folder_name("con"), "Unknown");
        assert_eq!(folder_name("What?."), "What_");
    }
}
