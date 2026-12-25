//! M4A: a `----` item per tag at the end of `moov/udta/meta/ilst` (made where missing). Bytes are only inserted: the boxes
//! around them grow, and the sample offsets that point behind the insertion move with it.

use std::{
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
};

use sha2::{Digest, Sha256};

use super::{Entry, Gain, Parts, TagError, additions, copy, put, read_vec, unsure};

const MEAN: &[u8] = b"com.apple.iTunes";

/// A box inside a buffer: where it starts, its whole length, its type. Its body starts 8 bytes in.
#[derive(Clone, Copy)]
struct Atom {
    at: usize,
    len: usize,
    kind: [u8; 4],
}

impl Atom {
    fn body(&self) -> std::ops::Range<usize> {
        self.at + 8..self.at + self.len
    }
}

fn bad() -> TagError {
    unsure("the MP4 structure is not as expected")
}

/// The boxes that fill `b[from..to]` exactly.
fn atoms(b: &[u8], from: usize, to: usize) -> Result<Vec<Atom>, TagError> {
    let mut out = Vec::new();
    let mut at = from;
    while at < to {
        if to - at < 8 {
            return Err(bad());
        }
        let len = u32::from_be_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]]) as usize;
        if len < 8 || len > to - at {
            return Err(bad());
        }
        out.push(Atom {
            at,
            len,
            kind: [b[at + 4], b[at + 5], b[at + 6], b[at + 7]],
        });
        at += len;
    }
    Ok(out)
}

struct Top {
    at: u64,
    len: u64,
    kind: [u8; 4],
}

struct Movie {
    top: Vec<Top>,
    /// The whole `moov` box, and where it is in the file.
    moov: Vec<u8>,
    at: u64,
}

fn movie(file: &mut File) -> Result<Movie, TagError> {
    let size = file.metadata()?.len();
    let mut top = Vec::new();
    let mut at = 0u64;
    while at < size {
        file.seek(SeekFrom::Start(at))?;
        let h = read_vec(file, 8)?;
        let mut len = u64::from(u32::from_be_bytes([h[0], h[1], h[2], h[3]]));
        let mut head = 8;
        if len == 1 {
            let wide = read_vec(file, 8)?;
            len = u64::from_be_bytes(wide.try_into().map_err(|_| bad())?);
            head = 16;
        }
        // 0 ("to the end") is rare and would swallow what follows
        if len < head || len > size - at {
            return Err(bad());
        }
        let kind = [h[4], h[5], h[6], h[7]];
        // fragments and item tables hold offsets that are not moved here
        if matches!(&kind, b"moof" | b"mfra" | b"sidx" | b"meta") {
            return Err(unsure("a fragmented or unusual MP4"));
        }
        if &kind == b"moov" && head != 8 {
            return Err(bad());
        }
        top.push(Top { at, len, kind });
        at += len;
    }
    let mut moovs = top.iter().filter(|t| &t.kind == b"moov");
    let (Some(moov), None) = (moovs.next(), moovs.next()) else {
        return Err(bad());
    };
    if moov.len > 64 << 20 || !top.iter().any(|t| &t.kind == b"mdat") {
        return Err(bad());
    }
    let (moov_at, moov_len) = (moov.at, moov.len);
    file.seek(SeekFrom::Start(moov_at))?;
    Ok(Movie {
        moov: read_vec(file, moov_len as usize)?,
        at: moov_at,
        top,
    })
}

/// The ilst and the boxes around it, as far as they exist: udta, meta, ilst.
fn path(moov: &[u8]) -> Result<Vec<Atom>, TagError> {
    let mut out = Vec::new();
    let mut range = 8..moov.len();
    for want in [b"udta", b"meta", b"ilst"] {
        let inside = atoms(moov, range.start, range.end)?;
        if inside.iter().any(|a| &a.kind == b"keys") {
            return Err(unsure("its tags are kept in another way"));
        }
        let mut found = inside.iter().filter(|a| &a.kind == want);
        let Some(atom) = found.next() else {
            break;
        };
        if found.next().is_some() {
            return Err(bad());
        }
        out.push(*atom);
        range = atom.body();
        if want == b"meta" {
            // a full box: version and flags before its children
            if range.len() < 4 || moov[range.start..range.start + 4] != [0; 4] {
                return Err(bad());
            }
            range.start += 4;
        }
    }
    Ok(out)
}

/// A freeform item's name in capitals, else its type.
fn key(moov: &[u8], item: Atom) -> String {
    if &item.kind == b"----"
        && let Ok(inside) = atoms(moov, item.body().start, item.body().end)
        && let Some(name) = inside.iter().find(|a| &a.kind == b"name" && a.len >= 12)
    {
        return String::from_utf8_lossy(&moov[name.at + 12..name.at + name.len]).to_ascii_uppercase();
    }
    String::from_utf8_lossy(&item.kind).into_owned()
}

fn items(moov: &[u8]) -> Result<Vec<Entry>, TagError> {
    let p = path(moov)?;
    let Some(ilst) = p.get(2) else {
        return Ok(Vec::new());
    };
    Ok(atoms(moov, ilst.body().start, ilst.body().end)?
        .into_iter()
        .map(|a| Entry {
            key: key(moov, a),
            raw: moov[a.at..a.at + a.len].to_vec(),
        })
        .collect())
}

pub(super) fn entries(file: &mut File) -> Result<Vec<Entry>, TagError> {
    items(&movie(file)?.moov)
}

/// The chunk offset tables: where their entries start in `moov`, how many, and how wide.
fn tables(
    moov: &[u8],
    range: std::ops::Range<usize>,
    out: &mut Vec<(usize, usize, usize)>,
) -> Result<(), TagError> {
    for a in atoms(moov, range.start, range.end)? {
        match &a.kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => tables(moov, a.body(), out)?,
            b"stco" | b"co64" => {
                let wide = if &a.kind == b"co64" { 8 } else { 4 };
                if a.len < 16 {
                    return Err(bad());
                }
                let count = get(moov, a.at + 12, 4) as usize;
                if count > (a.len - 16) / wide {
                    return Err(bad());
                }
                out.push((a.at + 16, count, wide));
            }
            b"saio" => return Err(unsure("an unusual MP4 (auxiliary offsets)")),
            _ => {}
        }
    }
    Ok(())
}

fn get(moov: &[u8], at: usize, wide: usize) -> u64 {
    moov[at..at + wide].iter().fold(0, |a, &b| (a << 8) | u64::from(b))
}

/// Every box of `moov` that must stay as it is (all but the tags, the offset tables and the tags' handler).
fn rest(
    moov: &[u8],
    range: std::ops::Range<usize>,
    in_meta: bool,
    hash: &mut Sha256,
) -> Result<(), TagError> {
    for a in atoms(moov, range.start, range.end)? {
        match &a.kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => {
                put(hash, &a.kind);
                rest(moov, a.body(), false, hash)?;
            }
            b"udta" => rest(moov, a.body(), false, hash)?,
            b"meta" => rest(moov, a.body().start + 4..a.body().end, true, hash)?,
            b"ilst" | b"stco" | b"co64" => {}
            b"hdlr" if in_meta => {}
            _ => put(hash, &moov[a.at..a.at + a.len]),
        }
    }
    Ok(())
}

pub(super) fn parts(file: &mut File) -> Result<Parts, TagError> {
    let m = movie(file)?;
    let mut other = Sha256::new();
    let mut audio = Sha256::new();
    for t in &m.top {
        if &t.kind == b"moov" {
            continue;
        }
        file.seek(SeekFrom::Start(t.at))?;
        let hash = if &t.kind == b"mdat" {
            &mut audio
        } else {
            &mut other
        };
        hash.update(t.len.to_le_bytes());
        std::io::copy(&mut (&*file).take(t.len), hash)?;
    }
    rest(&m.moov, 8..m.moov.len(), false, &mut other)?;
    // every chunk still starts at the same bytes
    let mut found = Vec::new();
    tables(&m.moov, 8..m.moov.len(), &mut found)?;
    for (at, count, wide) in found {
        audio.update((count as u64).to_le_bytes());
        for i in 0..count {
            file.seek(SeekFrom::Start(get(&m.moov, at + i * wide, wide)))?;
            let mut start = Vec::new();
            (&*file).take(16).read_to_end(&mut start)?;
            if start.is_empty() {
                return Err(unsure("a sample offset points behind the file"));
            }
            put(&mut audio, &start);
        }
    }
    Ok(Parts {
        entries: items(&m.moov)?,
        audio: audio.finalize().into(),
        other: other.finalize().into(),
    })
}

fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    out.extend(kind);
    out.extend(body);
    out
}

fn item(name: &str, value: &str) -> Entry {
    // as taggers spell them in MP4
    let shown = if name.starts_with("REPLAYGAIN_") {
        name.to_ascii_lowercase()
    } else {
        name.into()
    };
    let mut body = boxed(b"mean", &[&[0; 4][..], MEAN].concat());
    body.extend(boxed(b"name", &[&[0; 4][..], shown.as_bytes()].concat()));
    body.extend(boxed(
        b"data",
        &[&[0, 0, 0, 1, 0, 0, 0, 0][..], value.as_bytes()].concat(),
    ));
    Entry {
        key: name.to_ascii_uppercase(),
        raw: boxed(b"----", &body),
    }
}

pub(super) fn write(
    file: &mut File,
    out: &mut impl Write,
    gain: &Gain,
) -> Result<Vec<Entry>, TagError> {
    let mut m = movie(file)?;
    let added: Vec<Entry> = additions(gain, false, &items(&m.moov)?)?
        .iter()
        .map(|(k, v)| item(k, v))
        .collect();
    let around = path(&m.moov)?;
    let mut new: Vec<u8> = added.iter().flat_map(|e| e.raw.clone()).collect();
    if around.len() < 3 {
        new = boxed(b"ilst", &new);
    }
    if around.len() < 2 {
        let mut hdlr = vec![0; 8];
        hdlr.extend(b"mdirappl");
        hdlr.extend([0; 9]);
        new = boxed(b"meta", &[&[0; 4][..], &boxed(b"hdlr", &hdlr), &new].concat());
    }
    if around.is_empty() {
        new = boxed(b"udta", &new);
    }
    let insert = around.last().map_or(m.moov.len(), |a| a.at + a.len);
    let delta = new.len() as u64;
    // offsets to what lies behind the insertion move with it
    let border = m.at + insert as u64;
    let mut found = Vec::new();
    tables(&m.moov, 8..m.moov.len(), &mut found)?;
    for (at, count, wide) in found {
        for i in 0..count {
            let p = at + i * wide;
            let was = get(&m.moov, p, wide);
            if was >= border {
                let is = was + delta;
                if wide == 4 && is > u64::from(u32::MAX) {
                    return Err(unsure("the file is too large for this change"));
                }
                m.moov[p..p + wide].copy_from_slice(&is.to_be_bytes()[8 - wide..]);
            }
        }
    }
    for at in around.iter().map(|a| a.at).chain([0]) {
        let len = u32::try_from(get(&m.moov, at, 4) + delta).map_err(|_| bad())?;
        m.moov[at..at + 4].copy_from_slice(&len.to_be_bytes());
    }
    m.moov.splice(insert..insert, new);
    for t in &m.top {
        if &t.kind == b"moov" {
            out.write_all(&m.moov)?;
        } else {
            file.seek(SeekFrom::Start(t.at))?;
            copy(file, out, t.len)?;
        }
    }
    Ok(added)
}
