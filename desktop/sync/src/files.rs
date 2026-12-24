//! The synced folder on the computer: listing, fingerprints, and writing what arrives. The port of `web/core/sync/files.ts`,
//! with the phone's care: written under a temporary name, checked, then renamed.

use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::{Context as _, bail};
use sha2::{Digest, Sha256};

use crate::paths::{Kind, key, kind_of, safe_path, stem_key};

#[derive(Debug, Clone)]
pub struct Listed {
    pub path: String,
    pub file: PathBuf,
    pub size: u64,
    /// In ms.
    pub mtime: u64,
}

/// The songs, lyrics and covers of a folder. The second value: files the other device could not hold under their names.
pub fn list_files(root: &Path) -> anyhow::Result<(Vec<Listed>, Vec<String>)> {
    let mut found = Vec::new();
    let mut bad = Vec::new();
    walk(root, "", 0, &mut found, &mut bad)
        .with_context(|| format!("could not read {}", root.display()))?;
    // a .txt or .lrc is lyrics only beside a song of its name
    let songs: HashSet<String> = found
        .iter()
        .filter(|f: &&Listed| kind_of(&f.path) == Some(Kind::Song))
        .map(|f| stem_key(&f.path))
        .collect();
    found.retain(|f| kind_of(&f.path) != Some(Kind::Lyrics) || songs.contains(&stem_key(&f.path)));
    found.sort_by(|a, b| a.path.cmp(&b.path));
    // the phone holds one of two names that differ only in case: the other is left alone
    let mut seen = HashSet::new();
    found.retain(|f| {
        seen.insert(key(&f.path)) || {
            bad.push(f.path.clone());
            false
        }
    });
    Ok((found, bad))
}

fn walk(
    dir: &Path,
    at: &str,
    depth: usize,
    found: &mut Vec<Listed>,
    bad: &mut Vec<String>,
) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            bad.push(format!("{at}{}", name.to_string_lossy()));
            continue;
        };
        if name.starts_with('.') {
            continue; // hidden, and our own temporary files
        }
        let path = format!("{at}{name}");
        // follows links, as the player's scan does; the depth limit ends loops
        let Ok(meta) = fs::metadata(entry.path()) else {
            continue;
        };
        if meta.is_dir() {
            if depth < 16 {
                walk(&entry.path(), &format!("{path}/"), depth + 1, found, bad)?;
            }
        } else if meta.is_file() && kind_of(&path).is_some() {
            if safe_path(&path) {
                found.push(Listed {
                    path,
                    file: entry.path(),
                    size: meta.len(),
                    mtime: mtime(&meta),
                });
            } else {
                bad.push(path);
            }
        }
    }
    Ok(())
}

fn mtime(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

const SAMPLE: u64 = 64 * 1024;

/// A fingerprint of the content: the start, the middle and the end, where tags and sound both show a change. Not the whole
/// song. The same as the phone's and the web version's.
pub fn fingerprint(file: &Path) -> io::Result<String> {
    let mut f = File::open(file)?;
    let size = f.metadata()?.len();
    let whole = size <= 3 * SAMPLE;
    let at: &[u64] = if whole {
        &[0]
    } else {
        &[0, (size - SAMPLE) / 2, size - SAMPLE]
    };
    let take = if whole { size } else { SAMPLE };
    let mut hash = Sha256::new();
    let mut buf = vec![0; take as usize];
    for &from in at {
        f.seek(SeekFrom::Start(from))?;
        f.read_exact(&mut buf)?;
        hash.update(&buf);
    }
    Ok(hash.finalize()[..16]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// The entry of that name, also when only the case or the accents' form differ.
fn entry(dir: &Path, name: &str) -> io::Result<Option<PathBuf>> {
    let exact = dir.join(name);
    let wanted = key(name);
    let mut close = None;
    for e in fs::read_dir(dir)? {
        let e = e?;
        let Some(n) = e.file_name().to_str().map(String::from) else {
            continue;
        };
        if n == name {
            return Ok(Some(exact));
        }
        if key(&n) == wanted {
            close = Some(e.path());
        }
    }
    Ok(close)
}

/// A temporary file of ours in `dir`: hidden, so neither side syncs it.
pub fn temp_name(dir: &Path) -> PathBuf {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let mut n = now as u64 ^ (u64::from(std::process::id()) << 40);
    loop {
        let path = dir.join(format!(".dreepy-{n:016x}.part"));
        if !path.exists() {
            return path;
        }
        n = n.wrapping_add(1);
    }
}

fn is_temp(name: &str) -> bool {
    name.strip_prefix(".dreepy-")
        .and_then(|s| s.strip_suffix(".part"))
        .is_some_and(|n| n.len() == 16 && n.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// Removed when dropped, unless it was put in place.
pub struct Temp(pub PathBuf);

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Folders that were made for a file: removed again when dropped, if nothing was put in them.
#[derive(Default)]
pub struct Made(Vec<PathBuf>);

impl Drop for Made {
    fn drop(&mut self) {
        for dir in self.0.iter().rev() {
            // only an empty folder can be removed
            let _ = fs::remove_dir(dir);
        }
    }
}

/// The folder a file of `path` goes into, made if needed.
pub fn folder_for(root: &Path, path: &str) -> anyhow::Result<(PathBuf, String, Made)> {
    if !safe_path(path) || kind_of(path).is_none() {
        bail!("this file name is not allowed");
    }
    if !root.is_dir() {
        bail!("the music folder is not there");
    }
    let mut parts: Vec<&str> = path.split('/').collect();
    let name = parts.pop().unwrap_or_default();
    let mut dir = root.to_path_buf();
    let mut made = Made::default();
    for part in parts {
        dir = match entry(&dir, part)? {
            Some(there) if there.is_dir() => there,
            Some(_) => bail!("a file is where a folder should be"),
            None => {
                let new = dir.join(part);
                fs::create_dir(&new)?;
                made.0.push(new.clone());
                new
            }
        };
    }
    // left by a sync that the app did not live to clean up
    for e in fs::read_dir(&dir)?.flatten() {
        if e.file_name().to_str().is_some_and(is_temp) {
            let old = e
                .metadata()
                .and_then(|m| m.modified())
                .is_ok_and(|t| t.elapsed().is_ok_and(|d| d.as_secs() > 24 * 3600));
            if old {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    Ok((dir, name.to_string(), made))
}

/// Gives `temp` the name `name` in `dir`. Nothing is replaced unless `replace`; a replaced file keeps the name it had.
pub fn put_in_place(temp: &Temp, dir: &Path, name: &str, replace: bool) -> anyhow::Result<PathBuf> {
    File::options().write(true).open(&temp.0)?.sync_all()?;
    let there = entry(dir, name)?;
    if let Some(old) = &there {
        let meta = fs::symlink_metadata(old)?;
        if meta.is_dir() || (!replace && meta.len() > 0) {
            bail!("a file with this name is there already");
        }
        // one step: the old file is there until the new one has its name
        fs::rename(&temp.0, old)?;
        return Ok(old.clone());
    }
    let target = dir.join(name);
    // a link cannot take a name that has been taken meanwhile; not every file system has links
    match fs::hard_link(&temp.0, &target) {
        Ok(()) => {
            let _ = fs::remove_file(&temp.0);
        }
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            bail!("a file with this name is there already")
        }
        Err(_) => {
            if target.exists() {
                bail!("a file with this name is there already");
            }
            fs::rename(&temp.0, &target)?;
        }
    }
    Ok(target)
}

/// Writes exactly `size` bytes from `body` into a new temporary file in `dir`.
pub fn receive(
    dir: &Path,
    body: &mut dyn Read,
    size: u64,
    progress: &mut dyn FnMut(u64),
) -> anyhow::Result<Temp> {
    let temp = Temp(temp_name(dir));
    let mut out = File::options().write(true).create_new(true).open(&temp.0)?;
    let mut buf = vec![0; 64 * 1024];
    let mut got = 0;
    loop {
        let n = body.read(&mut buf)?;
        if n == 0 {
            break;
        }
        got += n as u64;
        if got > size {
            break;
        }
        io::Write::write_all(&mut out, &buf[..n])?;
        progress(n as u64);
    }
    if got != size {
        bail!("the file did not arrive whole");
    }
    Ok(temp)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dreepy-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut all: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        all.sort();
        all
    }

    fn write(
        root: &Path,
        path: &str,
        body: &[u8],
        size: u64,
        replace: bool,
    ) -> anyhow::Result<PathBuf> {
        let (dir, name, _made) = folder_for(root, path)?;
        let temp = receive(&dir, &mut &body[..], size, &mut |_| {})?;
        put_in_place(&temp, &dir, &name, replace)
    }

    #[test]
    fn a_broken_transfer_leaves_nothing_and_nothing_is_replaced_unasked() {
        let root = folder("write");
        fs::create_dir(root.join("Album")).unwrap();
        fs::write(root.join("Album/Song.flac"), "old").unwrap();
        // cut off, or longer than announced
        assert!(write(&root, "album/new.flac", b"abc", 5, false).is_err());
        assert!(write(&root, "new/deep/x.flac", b"abc", 5, false).is_err());
        assert!(write(&root, "album/new.flac", b"abcdef", 5, false).is_err());
        assert!(write(&root, "album/song.flac", b"ab", 5, true).is_err());
        assert_eq!(names(&root), ["Album"]);
        assert_eq!(names(&root.join("Album")), ["Song.flac"]);
        assert_eq!(fs::read(root.join("Album/Song.flac")).unwrap(), b"old");
        // the same name in another case is the same file
        assert!(write(&root, "album/song.flac", b"new", 3, false).is_err());
        write(&root, "album/song.flac", b"new!", 4, true).unwrap();
        assert_eq!(names(&root.join("Album")), ["Song.flac"]);
        assert_eq!(fs::read(root.join("Album/Song.flac")).unwrap(), b"new!");
        write(&root, "album/b.flac", b"b", 1, false).unwrap();
        assert_eq!(names(&root.join("Album")), ["Song.flac", "b.flac"]);
        for bad in ["../x.flac", "a/../../x.flac", "/x.flac", "x.exe", ".x.flac"] {
            assert!(write(&root, bad, b"x", 1, true).is_err(), "{bad}");
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn listing_leaves_out_what_is_not_music() {
        let root = folder("list");
        fs::create_dir(root.join("a")).unwrap();
        for f in [
            "a/1.flac",
            "a/1.lrc",
            "a/2.txt",
            "a/cover.jpg",
            "a/x.jpg",
            ".hidden.mp3",
            "b.MP3",
        ] {
            fs::write(root.join(f), "x").unwrap();
        }
        let (files, bad) = list_files(&root).unwrap();
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["a/1.flac", "a/1.lrc", "a/cover.jpg", "b.MP3"]);
        assert!(bad.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn fingerprints_are_the_web_versions() {
        let root = folder("print");
        fs::write(root.join("s"), "same").unwrap();
        // SHA-256("same"), the first 16 bytes
        assert_eq!(
            fingerprint(&root.join("s")).unwrap(),
            "0967115f2813a3541eaef77de9d9d577"
        );
        fs::remove_dir_all(&root).unwrap();
    }
}
