//! The wishlist: what the user wishes to have, how a song in a library is told to be it, how two devices keep one list, and
//! what Deezer's public catalogue answers. Pure: no files, no network. The phone's end is
//! `android/.../wishlist/Wishlist.kt`: a wish and the comparing of names are the same there.

use std::collections::{BTreeSet, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::matching::normal;

pub const API: &str = "https://api.deezer.com";

/// A whole release, or one song of one.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Wish {
    /// "release:<id>" or "track:<id>", with the source's ids: the same on every device.
    pub key: String,
    pub artist: String,
    pub title: String,
    /// The release a wished song is on; empty for a release.
    pub album: String,
    pub cover: String,
    pub page: String,
    /// When it was wished for, in ms.
    pub added: u64,
}

impl Wish {
    pub fn is_release(&self) -> bool {
        self.album.is_empty()
    }

    /// Whether it may be taken from another device.
    pub fn valid(&self) -> bool {
        let id = self.key.strip_prefix("release:").or_else(|| self.key.strip_prefix("track:"));
        id.is_some_and(|i| !i.is_empty() && i.len() <= 20 && i.bytes().all(|b| b.is_ascii_digit()))
            && !self.artist.is_empty()
            && !self.title.is_empty()
            && [&self.artist, &self.title, &self.album, &self.cover, &self.page].iter().all(|s| s.len() <= 2000)
    }
}

/// The names of one song of a library.
#[derive(Debug, Clone, Default)]
pub struct SongName {
    pub artists: Vec<String>,
    pub album: String,
    pub title: String,
}

const EXTRAS: [&str; 7] = ["remaster", "deluxe", "edition", "version", "feat.", "expanded", "anniversary"];

/// The title without brackets that only name an edition.
fn without_extras(title: &str) -> String {
    let mut out = String::new();
    let mut rest = title;
    while let Some(open) = rest.find(['(', '[']) {
        let after = &rest[open + 1..];
        let Some(close) = after.find([')', ']']) else { break };
        let inside = after[..close].to_lowercase();
        if EXTRAS.iter().any(|e| inside.contains(e)) {
            out.push_str(rest[..open].trim_end());
        } else {
            out.push_str(&rest[..open + close + 2]);
        }
        rest = &after[close + 1..];
    }
    out.push_str(rest);
    out
}

/// A title as it is compared: editions, case, accents and punctuation aside.
pub fn plain(title: &str) -> String {
    normal(&without_extras(title))
}

/// An artist as compared, a leading "The" aside too; None: no artist to look for.
pub fn artist_normal(name: &str) -> Option<String> {
    let words = normal(name);
    let words = words.strip_prefix("the ").unwrap_or(&words);
    let nobody = ["", "unknown", "unknown artist", "various artists", "various", "va"];
    (!nobody.contains(&words)).then(|| words.to_string())
}

/// Whether the song is the wish, or one of the release wished for.
pub fn is_wished(wish: &Wish, song: &SongName) -> bool {
    let Some(artist) = artist_normal(&wish.artist) else { return false };
    let by = song.artists.iter().any(|a| artist_normal(a).as_deref() == Some(artist.as_str()));
    let title = plain(&wish.title);
    by && !title.is_empty() && plain(if wish.is_release() { &song.album } else { &song.title }) == title
}

/// The keys of the wishes the library has by now.
pub fn owned(wishes: &[Wish], songs: &[SongName]) -> HashSet<String> {
    wishes.iter().filter(|w| songs.iter().any(|s| is_wished(w, s))).map(|w| w.key.clone()).collect()
}

/// What makes both lists one again.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Merge {
    pub add_here: Vec<Wish>,
    pub remove_here: Vec<String>,
    pub add_there: Vec<Wish>,
    pub remove_there: Vec<String>,
    /// What both have now: the base of the next merge.
    pub base: BTreeSet<String>,
}

/// `base`: what both had after the last merge. A wish on one side only was added there, unless it is in the base: then the
/// other side removed it.
pub fn merge(here: &[Wish], there: &[Wish], base: &BTreeSet<String>) -> Merge {
    let mine: HashSet<&str> = here.iter().map(|w| w.key.as_str()).collect();
    let theirs: HashSet<&str> = there.iter().map(|w| w.key.as_str()).collect();
    let mut out = Merge::default();
    for w in here {
        if theirs.contains(w.key.as_str()) {
            out.base.insert(w.key.clone());
        } else if base.contains(&w.key) {
            out.remove_here.push(w.key.clone());
        } else {
            out.base.insert(w.key.clone());
            out.add_there.push(w.clone());
        }
    }
    for w in there.iter().filter(|w| !mine.contains(w.key.as_str())) {
        if base.contains(&w.key) {
            out.remove_there.push(w.key.clone());
        } else {
            out.base.insert(w.key.clone());
            out.add_here.push(w.clone());
        }
    }
    out
}

// ---------- the source ----------

#[derive(Debug, Clone, PartialEq)]
pub struct Release {
    pub id: u64,
    pub title: String,
    /// "album", "ep", "single", "compile".
    pub kind: String,
    pub year: Option<u32>,
    pub cover: String,
    pub page: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Track {
    pub id: u64,
    pub title: String,
    pub number: u32,
    pub sec: u32,
    pub page: String,
}

/// Whether `url` is an https address of `domain` or below it.
pub fn at(url: &str, domain: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !host.contains('@') && (host == domain || host.ends_with(&format!(".{domain}")))
}

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_default().to_string()
}

fn page(v: &Value) -> String {
    Some(text(v, "link")).filter(|u| at(u, "deezer.com")).unwrap_or_default()
}

fn data(answer: &Value) -> impl Iterator<Item = &Value> {
    answer["data"].as_array().into_iter().flatten()
}

/// The source says what went wrong in a 200.
pub fn refusal(answer: &Value) -> Option<String> {
    answer.get("error").map(|e| text(e, "message"))
}

/// The artists of this name, the best known first: (id, the name as the source writes it).
pub fn namesakes(search: &Value, name: &str) -> Vec<(u64, String)> {
    let Some(wanted) = artist_normal(name) else { return Vec::new() };
    let mut found: Vec<(u64, u64, String)> = data(search)
        .filter(|a| artist_normal(&text(a, "name")).as_deref() == Some(wanted.as_str()))
        .filter_map(|a| Some((a["nb_fan"].as_u64().unwrap_or(0), a["id"].as_u64()?, text(a, "name"))))
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, id, name)| (id, name)).collect()
}

/// The next page of a list, only when it is at the source.
pub fn next_page(answer: &Value) -> Option<String> {
    Some(text(answer, "next")).filter(|u| at(u, "api.deezer.com"))
}

/// The releases in the pages of an artist's albums, newest first.
pub fn releases(pages: &[Value]) -> Vec<Release> {
    let mut seen = HashSet::new();
    let mut out: Vec<Release> = pages
        .iter()
        .flat_map(data)
        .filter_map(|o| {
            let id = o["id"].as_u64().filter(|id| seen.insert(*id))?;
            let title = text(o, "title");
            (!title.is_empty()).then(|| Release {
                id,
                title,
                kind: Some(text(o, "record_type")).filter(|k| !k.is_empty()).unwrap_or_else(|| "album".into()),
                year: text(o, "release_date").get(..4).and_then(|y| y.parse().ok()).filter(|&y| y > 1800),
                cover: Some(text(o, "cover_big")).filter(|u| at(u, "dzcdn.net") || at(u, "deezer.com")).unwrap_or_default(),
                page: page(o),
            })
        })
        .collect();
    out.sort_by(|a, b| b.year.unwrap_or(0).cmp(&a.year.unwrap_or(0)));
    out
}

pub fn tracks(answer: &Value) -> Vec<Track> {
    data(answer)
        .enumerate()
        .filter_map(|(i, o)| {
            Some(Track {
                id: o["id"].as_u64()?,
                title: text(o, "title"),
                number: o["track_position"].as_u64().unwrap_or(i as u64 + 1) as u32,
                sec: o["duration"].as_u64().unwrap_or(0) as u32,
                page: page(o),
            })
        })
        .filter(|t| !t.title.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn wish(key: &str, title: &str, album: &str) -> Wish {
        Wish { key: key.into(), artist: "The Cure".into(), title: title.into(), album: album.into(), ..Default::default() }
    }

    fn song(artist: &str, album: &str, title: &str) -> SongName {
        SongName { artists: vec![artist.into()], album: album.into(), title: title.into() }
    }

    #[test]
    fn editions_accents_and_the_are_set_aside() {
        assert_eq!(plain("Disintegration (Deluxe Edition)"), "disintegration");
        assert_eq!(plain("Lovesong [2010 Remaster] (Live)"), "lovesong live");
        assert_eq!(plain("Jóga (Howie B Main Mix"), "joga howie b main mix");
        assert_eq!(artist_normal("The Cure").as_deref(), Some("cure"));
        assert_eq!(artist_normal("Various Artists"), None);
    }

    #[test]
    fn a_release_is_owned_by_its_album_and_a_song_by_its_title() {
        let have = [song("Cure", "Disintegration (Remastered Version)", "Plainsong")];
        let wishes = [
            wish("release:1", "Disintegration", ""),
            wish("track:2", "Plainsong", "Disintegration"),
            wish("track:3", "Lullaby", "Disintegration"),
        ];
        let got = owned(&wishes, &have);
        assert!(got.contains("release:1") && got.contains("track:2") && !got.contains("track:3"));
        assert!(!is_wished(&wishes[0], &song("Another", "Disintegration", "Plainsong")));
    }

    #[test]
    fn removals_stay_removed_and_new_ones_cross() {
        let (a, b, c, d) = (wish("track:1", "a", "x"), wish("track:2", "b", "x"), wish("track:3", "c", "x"), wish("track:4", "d", "x"));
        let base: BTreeSet<String> = ["track:1", "track:2", "track:9"].map(String::from).into();
        // here: a removed on the phone, c new here. there: b removed here, d new there.
        let m = merge(&[a.clone(), c.clone()], &[b.clone(), d.clone()], &base);
        assert_eq!(m.remove_here, ["track:1"]);
        assert_eq!(m.remove_there, ["track:2"]);
        assert_eq!(m.add_there, [c]);
        assert_eq!(m.add_here, [d]);
        assert_eq!(m.base, ["track:3", "track:4"].map(String::from).into());
        // the first merge of two lists takes both
        let first = merge(&[a.clone()], &[b.clone()], &BTreeSet::new());
        assert_eq!((first.add_here, first.add_there), (vec![b], vec![a]));
    }

    #[test]
    fn only_wishes_of_the_source_are_taken() {
        assert!(wish("track:12", "a", "").valid());
        assert!(!wish("track:", "a", "").valid());
        assert!(!wish("file:/etc/passwd", "a", "").valid());
        assert!(!wish("release:1", "", "").valid());
    }

    #[test]
    fn what_the_source_answers_is_read() {
        let search = json!({"data": [
            {"id": 1, "name": "Cure", "nb_fan": 5},
            {"id": 2, "name": "The Cure", "nb_fan": 900},
            {"id": 3, "name": "Cure Tribute", "nb_fan": 9999},
        ]});
        assert_eq!(namesakes(&search, "the cure"), [(2, "The Cure".to_string()), (1, "Cure".to_string())]);
        let page = json!({"data": [
            {"id": 7, "title": "Old", "release_date": "1979-05-01", "link": "https://www.deezer.com/album/7",
             "cover_big": "https://e-cdns-images.dzcdn.net/x.jpg"},
            {"id": 8, "title": "New", "record_type": "ep", "release_date": "2024-01-01", "link": "https://evil.example/8"},
            {"id": 7, "title": "Old"},
        ], "next": "https://api.deezer.com/artist/2/albums?index=100"});
        let all = releases(std::slice::from_ref(&page));
        assert_eq!(all.iter().map(|r| r.id).collect::<Vec<_>>(), [8, 7]);
        assert_eq!((all[0].kind.as_str(), all[0].page.as_str()), ("ep", ""));
        assert_eq!(all[1].year, Some(1979));
        assert!(next_page(&page).is_some());
        assert!(next_page(&json!({"next": "https://api.deezer.com.evil.example/"})).is_none());
        let songs = tracks(&json!({"data": [{"id": 4, "title": "One", "duration": 61}]}));
        assert_eq!((songs[0].number, songs[0].sec), (1, 61));
        assert_eq!(refusal(&json!({"error": {"message": "Quota"}})).as_deref(), Some("Quota"));
    }
}
