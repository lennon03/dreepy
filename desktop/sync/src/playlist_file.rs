//! Playlist files (M3U, M3U8) made elsewhere, such as Mornye's: which songs of the library they mean. A path written on
//! another device rarely exists here, so the end of the path and then the names decide. Pure.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

use crate::{
    paths::key,
    wishlist::{SongName, artist_normal, plain},
};

/// One entry: its path line, and what `#EXTINF` calls it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Entry {
    pub path: String,
    pub artist: String,
    pub title: String,
}

/// An HLS stream is an M3U too, and no playlist of songs.
fn is_stream(text: &str) -> bool {
    text.lines().any(|l| l.starts_with("#EXT-X-"))
}

pub fn parse(text: &str) -> Vec<Entry> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    if is_stream(text) {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut next = Entry::default();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some(info) = line.strip_prefix("#EXTINF:") {
            if let Some((_, shown)) = info.split_once(',') {
                // "artist - title"; a hyphen inside a name has no spaces around it
                let (artist, title) = shown.split_once(" - ").unwrap_or(("", shown));
                (next.artist, next.title) = (artist.trim().into(), title.trim().into());
            }
        } else if !line.starts_with('#') {
            next.path = line.into();
            out.push(std::mem::take(&mut next));
        }
    }
    out
}

fn parts(path: &str) -> Vec<String> {
    let path = path.strip_prefix("file://").map_or_else(|| path.to_string(), decoded);
    path.replace('\\', "/").split('/').filter(|p| !p.is_empty() && *p != "." && *p != "..").map(key).collect()
}

/// `%20` and the like, as `file://` addresses have them.
fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(b)) => {
                out.push(b);
                i += 3;
            }
            (b, _) => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The songs the entries mean, as places in `songs`, in the playlist's order and each once; and how many were not found.
pub fn resolve(entries: &[Entry], songs: &[(PathBuf, SongName)]) -> (Vec<usize>, usize) {
    let paths: Vec<Vec<String>> = songs.iter().map(|s| parts(&s.0.to_string_lossy())).collect();
    let mut by_name: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, p) in paths.iter().enumerate() {
        if let Some(name) = p.last() {
            by_name.entry(name.as_str()).or_default().push(i);
        }
    }
    let same_end = |a: &[String], b: &[String]| a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();

    let mut found = Vec::new();
    let mut missing = 0;
    for e in entries {
        let wanted = parts(&e.path);
        // the file's name and at least its folder, more of the path winning
        let by_path = wanted.last().and_then(|name| {
            let among = by_name.get(name.as_str())?;
            let best = among.iter().map(|&i| same_end(&wanted, &paths[i])).max()?;
            let mut at_best = among.iter().copied().filter(|&i| same_end(&wanted, &paths[i]) == best);
            let first = at_best.next()?;
            (best >= 2 && at_best.next().is_none()).then_some(first)
        });
        let by_tags = || {
            let (artist, title) = (artist_normal(&e.artist)?, plain(&e.title));
            songs.iter().position(|(_, s)| {
                plain(&s.title) == title && s.artists.iter().any(|a| artist_normal(a).as_deref() == Some(artist.as_str()))
            })
        };
        match by_path.or_else(by_tags) {
            Some(i) if !found.contains(&i) => found.push(i),
            Some(_) => {}
            None => missing += 1,
        }
    }
    (found, missing)
}

/// The playlist's name: the file's, without its ending.
pub fn name_of(file: &Path) -> String {
    file.file_stem().map(|s| s.to_string_lossy().trim().to_string()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(path: &str, artist: &str, title: &str) -> (PathBuf, SongName) {
        (path.into(), SongName { artists: vec![artist.into()], album: String::new(), title: title.into() })
    }

    #[test]
    fn a_playlist_of_another_device_finds_the_songs_here() {
        let songs = [
            song("/home/me/Music/A/Al/01 One.flac", "A", "One"),
            song("/home/me/Music/B/Bl/01 One.flac", "B", "One"),
            song("/home/me/Music/C/two.opus", "The C", "Two (2011 Remaster)"),
        ];
        let text = "\u{feff}#EXTM3U\r\n#EXTINF:200,B - One\r\nMusic/B/Bl/01 One.flac\r\n\
                    #EXTINF:180,C - Two\r\n/storage/emulated/0/Music/C/two.flac\r\n\
                    #EXTINF:1,X - Gone\r\ngone.flac\r\n\
                    file:///sdcard/Music/A/Al/01%20One.flac\r\n\
                    #EXTINF:200,B - One\r\n01 One.flac\r\n";
        let entries = parse(text);
        assert_eq!(entries.len(), 5);
        assert_eq!((entries[0].artist.as_str(), entries[0].title.as_str()), ("B", "One"));
        assert_eq!(resolve(&entries, &songs), (vec![1, 2, 0], 1));
        // a bare file name that two songs have is not guessed at
        assert_eq!(resolve(&parse("01 One.flac"), &songs), (vec![], 1));
    }

    #[test]
    fn a_stream_is_no_playlist() {
        assert!(parse("#EXTM3U\n#EXT-X-VERSION:3\na.ts\n").is_empty());
        assert_eq!(name_of(Path::new("/x/Road trip.m3u8")), "Road trip");
    }
}
