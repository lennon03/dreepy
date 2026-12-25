//! Which song on one device is which on the other. The files may be copies under other names or in another format (an Opus
//! copy of a FLAC), so tags and length count; where two songs could be meant, neither is taken.

use std::collections::HashMap;

use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Default)]
pub struct Meta {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub sec: f64,
    /// The file's name, without folders.
    pub file: String,
    pub size: u64,
    pub track: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Strength {
    /// The same names and lengths: the same recording, but maybe another encoding of it.
    Tags,
    /// The same file, byte for byte as far as name and size tell.
    File,
}

/// Case, accents and punctuation aside.
pub fn normal(text: &str) -> String {
    let plain: String = text
        .nfkd()
        .filter(|c| !unicode_normalization::char::is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
        .replace('&', " and ");
    let words = plain
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if words.is_empty() { plain.trim().to_string() } else { words }
}

fn stem(file: &str) -> String {
    normal(file.rsplit_once('.').map_or(file, |(s, _)| s))
}

type Key = fn(&Meta) -> Option<String>;

fn by_file(m: &Meta) -> Option<String> {
    (m.size > 0 && !m.file.is_empty()).then(|| format!("{}\u{0}{}", m.file.to_lowercase(), m.size))
}
fn by_tags(m: &Meta) -> Option<String> {
    let title = normal(&m.title);
    (!title.is_empty()).then(|| format!("{title}\u{0}{}\u{0}{}", normal(&m.artist), normal(&m.album)))
}
fn by_name(m: &Meta) -> Option<String> {
    let title = normal(&m.title);
    (!title.is_empty()).then(|| format!("{}\u{0}{title}\u{0}{}", stem(&m.file), normal(&m.artist)))
}

/// Pairs (index in `a`, index in `b`, how sure), each song at most once.
pub fn pairs(a: &[Meta], b: &[Meta]) -> Vec<(usize, usize, Strength)> {
    let mut used_a = vec![false; a.len()];
    let mut used_b = vec![false; b.len()];
    let mut out = Vec::new();
    let passes: [(Key, f64, Strength); 3] =
        [(by_file, 2.0, Strength::File), (by_tags, 2.0, Strength::Tags), (by_name, 1.0, Strength::Tags)];
    for (key, within, strength) in passes {
        let mut there: HashMap<String, Vec<usize>> = HashMap::new();
        for (j, m) in b.iter().enumerate().filter(|(j, _)| !used_b[*j]) {
            if let Some(k) = key(m) {
                there.entry(k).or_default().push(j);
            }
        }
        // the best candidate of each, when there is exactly one best; taken only if it is the other's too
        let close = |x: &Meta, y: &Meta| (x.sec - y.sec).abs() <= within || x.sec <= 0.0 && y.sec <= 0.0;
        let score = |x: &Meta, y: &Meta| (u8::from(x.track == y.track), u8::from(x.size == y.size));
        let best = |x: &Meta, side: &[Meta], among: &[usize]| -> Option<usize> {
            let near: Vec<usize> = among.iter().copied().filter(|&j| close(x, &side[j])).collect();
            let top = near.iter().map(|&j| score(x, &side[j])).max()?;
            let mut at_top = near.iter().copied().filter(|&j| score(x, &side[j]) == top);
            let first = at_top.next();
            if at_top.next().is_some() { None } else { first }
        };
        let mut here: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, m) in a.iter().enumerate().filter(|(i, _)| !used_a[*i]) {
            if let Some(k) = key(m) {
                here.entry(k).or_default().push(i);
            }
        }
        let mut found = Vec::new();
        for (k, mine) in &here {
            let Some(theirs) = there.get(k) else { continue };
            for &i in mine {
                if let Some(j) = best(&a[i], b, theirs)
                    && best(&b[j], a, mine) == Some(i)
                {
                    found.push((i, j));
                }
            }
        }
        for (i, j) in found {
            used_a[i] = true;
            used_b[j] = true;
            out.push((i, j, strength));
        }
    }
    out.sort_unstable();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(title: &str, album: &str, sec: f64, file: &str, size: u64) -> Meta {
        Meta { title: title.into(), artist: "Björk".into(), album: album.into(), sec, file: file.into(), size, track: 1 }
    }

    #[test]
    fn copies_in_other_formats_are_the_same_song() {
        let a = [m("Jóga", "Homogenic", 305.0, "01 Joga.flac", 900), m("Hunter", "Homogenic", 255.0, "h.flac", 800)];
        let b = [m("Hunter", "Homogenic", 255.4, "h.opus", 100), m("JOGA", "homogenic", 304.2, "01 Joga.opus", 90)];
        assert_eq!(pairs(&a, &b), vec![(0, 1, Strength::Tags), (1, 0, Strength::Tags)]);
    }

    #[test]
    fn the_same_file_wins_and_a_doubt_takes_neither() {
        let a = [m("X", "A", 100.0, "x.flac", 5), m("Y", "A", 100.0, "one.flac", 1), m("Y", "A", 100.0, "two.flac", 2)];
        let b = [m("X", "other", 100.0, "x.flac", 5), m("Y", "A", 100.0, "y.opus", 9)];
        assert_eq!(pairs(&a, &b), vec![(0, 0, Strength::File)]);
    }

    #[test]
    fn another_length_is_another_recording() {
        let a = [m("Song", "A", 200.0, "a.flac", 1)];
        let b = [m("Song", "A", 260.0, "a.opus", 2)];
        assert!(pairs(&a, &b).is_empty());
    }
}
