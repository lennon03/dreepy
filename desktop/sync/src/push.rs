//! Sending new songs to the phone over the link: which ones, and the transfer in pieces. The phone's end is
//! `android/.../link/Inbox.kt`. Nothing on the phone is ever replaced.

use std::{
    collections::{BTreeSet, HashSet},
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, bail};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

use crate::{
    paths::{Kind, kind_of, safe_path, split},
    wishlist::{SongName, Wish, is_wished},
};

/// One piece of a file: it fits a request of the link with room to spare.
pub const PIECE: usize = 1024 * 1024;

/// The songs to send: those that are wished for, not on the phone, and not sent before (one removed on the phone stays
/// removed). Gives their places in `songs`.
pub fn wanted(
    wishes: &[Wish],
    songs: &[(PathBuf, SongName)],
    on_phone: &HashSet<usize>,
    sent: &BTreeSet<PathBuf>,
) -> Vec<usize> {
    (0..songs.len())
        .filter(|i| !on_phone.contains(i) && !sent.contains(&songs[*i].0))
        .filter(|&i| wishes.iter().any(|w| is_wished(w, &songs[i].1)))
        .collect()
}

/// The lyrics of a song and the covers of its folder.
pub fn companions(song: &Path) -> Vec<PathBuf> {
    let (Some(dir), Some(stem)) = (song.parent(), song.file_stem()) else { return Vec::new() };
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<PathBuf> = entries
        .filter_map(|e| Some(e.ok()?.path()))
        .filter(|p| p.is_file())
        .filter(|p| {
            let Some(name) = p.file_name().and_then(|n| n.to_str()) else { return false };
            match kind_of(name) {
                Some(Kind::Cover) => true,
                Some(Kind::Lyrics) => split(name).stem == stem.to_string_lossy(),
                _ => false,
            }
        })
        .collect();
    out.sort();
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sent {
    Copied,
    /// A file of that name is there: it is left as it is.
    There,
}

fn ok(answer: Value) -> Result<Value> {
    if answer["ok"] == false {
        bail!("{}", answer["message"].as_str().unwrap_or("the phone could not take it"));
    }
    Ok(answer)
}

/// Sends `file` to `path` inside the phone's folder. `ask` is one request of the link.
pub fn send(file: &Path, path: &str, ask: &mut dyn FnMut(Value) -> Result<Value>) -> Result<Sent> {
    if !safe_path(path) {
        bail!("{path} is not a name the phone can hold");
    }
    let mut input = File::open(file).with_context(|| format!("could not read {}", file.display()))?;
    let size = input.metadata()?.len();
    let begun = ok(ask(json!({"op": "file.begin", "path": path, "size": size}))?)?;
    if begun["skip"] == true {
        return Ok(Sent::There);
    }
    let mut piece = vec![0; PIECE];
    let mut at = 0u64;
    while at < size {
        let want = piece.len().min((size - at) as usize);
        input.read_exact(&mut piece[..want]).context("the file changed while it was sent")?;
        ok(ask(json!({"op": "file.put", "at": at, "data": STANDARD.encode(&piece[..want])}))?)?;
        at += want as u64;
    }
    ok(ask(json!({"op": "file.end"}))?)?;
    Ok(Sent::Copied)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(path: &str, title: &str) -> (PathBuf, SongName) {
        (path.into(), SongName { artists: vec!["A".into()], album: "Al".into(), title: title.into() })
    }

    #[test]
    fn only_wished_songs_the_phone_has_not() {
        let wishes =
            [Wish { key: "release:1".into(), artist: "A".into(), title: "Al".into(), ..Default::default() }];
        let mut songs = vec![song("/m/1.flac", "one"), song("/m/2.flac", "two"), song("/m/3.flac", "three")];
        songs.push((
            "/m/other.flac".into(),
            SongName { artists: vec!["A".into()], album: "Else".into(), title: "x".into() },
        ));
        let on_phone = HashSet::from([0]);
        let sent = BTreeSet::from([PathBuf::from("/m/2.flac")]);
        assert_eq!(wanted(&wishes, &songs, &on_phone, &sent), [2]);
    }

    #[test]
    fn a_file_goes_over_in_pieces() {
        let dir = std::env::temp_dir().join(format!("dreepy-push-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("s.flac");
        let bytes: Vec<u8> = (0..PIECE * 2 + 5).map(|i| i as u8).collect();
        std::fs::write(&file, &bytes).unwrap();
        std::fs::write(dir.join("s.lrc"), "x").unwrap();
        std::fs::write(dir.join("other.lrc"), "x").unwrap();
        std::fs::write(dir.join("cover.jpg"), "x").unwrap();
        assert_eq!(companions(&file), [dir.join("cover.jpg"), dir.join("s.lrc")]);

        let mut got = Vec::new();
        let mut ops = Vec::new();
        let sent = send(&file, "A/Al/s.flac", &mut |q| {
            ops.push(q["op"].as_str().unwrap().to_string());
            if q["op"] == "file.put" {
                assert_eq!(q["at"], got.len());
                got.extend(STANDARD.decode(q["data"].as_str().unwrap()).unwrap());
            }
            Ok(json!({"ok": true}))
        })
        .unwrap();
        assert_eq!(sent, Sent::Copied);
        assert_eq!(got, bytes);
        assert_eq!(ops, ["file.begin", "file.put", "file.put", "file.put", "file.end"]);

        let skipped = send(&file, "s.flac", &mut |_| Ok(json!({"ok": true, "skip": true}))).unwrap();
        assert_eq!(skipped, Sent::There);
        assert!(send(&file, "s.flac", &mut |_| Ok(json!({"ok": false, "message": "full"}))).is_err());
        assert!(send(&file, "../s.flac", &mut |_| panic!("not asked")).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
