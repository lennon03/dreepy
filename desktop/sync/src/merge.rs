//! What a data sync changes on each side: measured loudness, play counts and likes of the songs both have.
//!
//! - Loudness only fills what is missing, never replaces: a gain that is there stays.
//! - Plays: each side keeps its own count and the other side's, so syncing again adds nothing twice.
//! - Likes: three-way against what both had after the last sync, so a removed like stays removed.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::matching::{Meta, Strength, pairs};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
pub struct Loudness {
    pub lufs: f64,
    pub peak_db: Option<f64>,
}

#[derive(Debug, Clone, Default)]
pub struct Entry {
    /// The side's own id of the song.
    pub id: i64,
    pub meta: Meta,
    /// Known loudness; None where it has to be measured.
    pub loudness: Option<Loudness>,
    /// Spatial (Atmos) songs have a loudness per render: left out.
    pub spatial: bool,
    /// Plays on this device alone.
    pub own_plays: u32,
    /// The other device's plays as last synced.
    pub other_plays: u32,
    pub liked: bool,
}

#[derive(Debug, Default, PartialEq)]
pub struct Changes {
    pub loudness: Vec<(i64, Loudness)>,
    /// The other device's own count, to be kept as such.
    pub other_plays: Vec<(i64, u32)>,
    pub like: Vec<i64>,
    pub unlike: Vec<i64>,
}

#[derive(Debug, Default)]
pub struct Merge {
    pub matched: usize,
    pub computer: Changes,
    pub phone: Changes,
    /// The computer's ids of the songs liked after this sync.
    pub liked: BTreeSet<i64>,
}

/// `base`: the computer's ids of the songs both liked after the last sync.
pub fn merge(computer: &[Entry], phone: &[Entry], base: &BTreeSet<i64>) -> Merge {
    let metas = |s: &[Entry]| s.iter().map(|e| e.meta.clone()).collect::<Vec<_>>();
    let found = pairs(&metas(computer), &metas(phone));
    let mut out = Merge { matched: found.len(), liked: base.clone(), ..Default::default() };
    for (i, j, strength) in found {
        let (c, p) = (&computer[i], &phone[j]);
        if !c.spatial && !p.spatial {
            // another encoding of the song has the same loudness but its own peak
            let carry = |from: Loudness| {
                let same_length = (c.meta.sec - p.meta.sec).abs() <= 1.0;
                (strength == Strength::File || same_length).then(|| Loudness {
                    lufs: from.lufs,
                    peak_db: from.peak_db.filter(|_| strength == Strength::File),
                })
            };
            let sane = |l: &Loudness| (-70.0..=0.0).contains(&l.lufs);
            match (c.loudness, p.loudness) {
                (Some(l), None) if sane(&l) => out.phone.loudness.extend(carry(l).map(|l| (p.id, l))),
                (None, Some(l)) if sane(&l) => out.computer.loudness.extend(carry(l).map(|l| (c.id, l))),
                _ => {}
            }
        }
        if c.own_plays > p.other_plays {
            out.phone.other_plays.push((p.id, c.own_plays));
        }
        if p.own_plays > c.other_plays {
            out.computer.other_plays.push((c.id, p.own_plays));
        }
        // where they differ: one removed it if both had it, else one added it
        let liked = if c.liked == p.liked { c.liked } else { !base.contains(&c.id) };
        match (c.liked, liked) {
            (false, true) => out.computer.like.push(c.id),
            (true, false) => out.computer.unlike.push(c.id),
            _ => {}
        }
        match (p.liked, liked) {
            (false, true) => out.phone.like.push(p.id),
            (true, false) => out.phone.unlike.push(p.id),
            _ => {}
        }
        if liked {
            out.liked.insert(c.id);
        } else {
            out.liked.remove(&c.id);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(id: i64, title: &str) -> Entry {
        Entry {
            id,
            meta: Meta { title: title.into(), sec: 100.0, file: format!("{title}.flac"), size: 10, ..Default::default() },
            ..Default::default()
        }
    }

    #[test]
    fn loudness_fills_only_what_is_missing() {
        let mut c = [e(1, "a"), e(2, "b")];
        let mut p = [e(11, "a"), e(12, "b")];
        c[0].loudness = Some(Loudness { lufs: -9.0, peak_db: Some(-0.1) });
        c[1].loudness = Some(Loudness { lufs: -9.0, peak_db: None });
        p[1].loudness = Some(Loudness { lufs: -20.0, peak_db: None });
        let m = merge(&c, &p, &BTreeSet::new());
        assert_eq!(m.phone.loudness, vec![(11, Loudness { lufs: -9.0, peak_db: Some(-0.1) })]);
        assert!(m.computer.loudness.is_empty());
    }

    #[test]
    fn a_copy_takes_the_loudness_but_not_the_peak() {
        let mut c = [e(1, "a")];
        let mut p = [e(11, "a")];
        p[0].meta.file = "a.opus".into();
        c[0].loudness = Some(Loudness { lufs: -9.0, peak_db: Some(-0.1) });
        let m = merge(&c, &p, &BTreeSet::new());
        assert_eq!(m.phone.loudness, vec![(11, Loudness { lufs: -9.0, peak_db: None })]);
        c[0].spatial = true;
        assert!(merge(&c, &p, &BTreeSet::new()).phone.loudness.is_empty());
    }

    #[test]
    fn plays_are_not_counted_twice() {
        let mut c = [e(1, "a")];
        let mut p = [e(11, "a")];
        c[0].own_plays = 3;
        p[0].own_plays = 5;
        let first = merge(&c, &p, &BTreeSet::new());
        assert_eq!(first.phone.other_plays, vec![(11, 3)]);
        assert_eq!(first.computer.other_plays, vec![(1, 5)]);
        // as both sides are after it
        c[0].other_plays = 5;
        p[0].other_plays = 3;
        let again = merge(&c, &p, &BTreeSet::new());
        assert!(again.phone.other_plays.is_empty() && again.computer.other_plays.is_empty());
    }

    #[test]
    fn a_like_travels_and_its_removal_too() {
        let mut c = [e(1, "a")];
        let p = [e(11, "a")];
        c[0].liked = true;
        let added = merge(&c, &p, &BTreeSet::new());
        assert_eq!(added.phone.like, vec![11]);
        assert!(added.liked.contains(&1));
        // the phone's like was taken off again
        let removed = merge(&c, &p, &added.liked);
        assert_eq!(removed.computer.unlike, vec![1]);
        assert!(removed.liked.is_empty());
    }
}
