//! MP3: a TXXX frame per tag at the end of the ID3v2.3 or 2.4 tag (a new 2.3 tag for a file with no tags at all). The
//! frames that are there and the audio are copied.

use std::{
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
};

use sha2::{Digest, Sha256};

use super::{Entry, Gain, Parts, TagError, additions, copy, hash_rest, read_vec, unsure};

fn syncsafe(b: &[u8]) -> u32 {
    b.iter().fold(0, |a, &x| (a << 7) | u32::from(x & 0x7f))
}

fn to_syncsafe(n: u32) -> [u8; 4] {
    [21, 14, 7, 0].map(|s| (n >> s) as u8 & 0x7f)
}

struct Tag {
    version: u8,
    frames: Vec<Entry>,
    /// Where the audio starts.
    end: u64,
}

/// A frame's name: a TXXX's description, else its id. In UTF-16 only the ASCII part matters here.
fn key(id: &[u8], data: &[u8]) -> String {
    if id != b"TXXX" || data.is_empty() {
        return String::from_utf8_lossy(id).into_owned();
    }
    let wide = data[0] == 1 || data[0] == 2;
    let mut out = String::new();
    let mut rest = &data[1..];
    if wide {
        while rest.len() >= 2 && rest[..2] != [0, 0] {
            let c = if matches!(rest[0], 0 | 0xfe | 0xff) {
                rest[1]
            } else {
                rest[0]
            };
            if !matches!(c, 0xfe | 0xff) {
                out.push(char::from(c));
            }
            rest = &rest[2..];
        }
    } else {
        out.extend(rest.iter().take_while(|&&b| b != 0).map(|&b| char::from(b)));
    }
    out.to_ascii_uppercase()
}

/// The ID3v2 tag at the start, or None. Leaves the file at the audio.
fn tag(file: &mut File) -> Result<Option<Tag>, TagError> {
    file.seek(SeekFrom::Start(0))?;
    let head = read_vec(file, 10)?;
    if &head[..3] != b"ID3" {
        file.seek(SeekFrom::Start(0))?;
        return Ok(None);
    }
    let version = head[3];
    if !(3..=4).contains(&version) || head[5] != 0 {
        return Err(unsure("its ID3 tag is of a kind that is not rewritten"));
    }
    let size = syncsafe(&head[6..10]);
    let body = read_vec(file, size as usize)?;
    let mut frames = Vec::new();
    let mut at = 0;
    while at + 10 <= body.len() && body[at] != 0 {
        let id = &body[at..at + 4];
        let s = &body[at + 4..at + 8];
        let len = if version == 4 {
            if s.iter().any(|&b| b & 0x80 != 0) {
                return Err(unsure("a broken ID3 frame"));
            }
            syncsafe(s)
        } else {
            u32::from_be_bytes([s[0], s[1], s[2], s[3]])
        } as usize;
        if !id.iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            || len > body.len() - at - 10
        {
            return Err(unsure("a broken ID3 frame"));
        }
        frames.push(Entry {
            key: key(id, &body[at + 10..at + 10 + len]),
            raw: body[at..at + 10 + len].to_vec(),
        });
        at += 10 + len;
    }
    if body[at..].iter().any(|&b| b != 0) {
        return Err(unsure("data after the last ID3 frame"));
    }
    Ok(Some(Tag {
        version,
        frames,
        end: 10 + u64::from(size),
    }))
}

/// Whether there is an old-style tag (ID3v1 or APE) at the end, and whether an APE tag holds ReplayGain.
fn tail(file: &mut File) -> Result<(bool, bool), TagError> {
    let mut end = file.metadata()?.len();
    let mut old = false;
    let mut gain = false;
    if end >= 128 {
        file.seek(SeekFrom::Start(end - 128))?;
        if read_vec(file, 3)? == b"TAG" {
            old = true;
            end -= 128;
        }
    }
    if end >= 32 {
        file.seek(SeekFrom::Start(end - 32))?;
        let foot = read_vec(file, 32)?;
        if &foot[..8] == b"APETAGEX" {
            old = true;
            let len = u64::from(u32::from_le_bytes([foot[12], foot[13], foot[14], foot[15]]));
            if len < 32 || len > end || len > 16 << 20 {
                return Err(unsure("a broken APE tag"));
            }
            file.seek(SeekFrom::Start(end - len))?;
            let body = read_vec(file, len as usize - 32)?;
            gain = String::from_utf8_lossy(&body)
                .to_ascii_uppercase()
                .contains("REPLAYGAIN_TRACK_");
        }
    }
    Ok((old, gain))
}

pub(super) fn entries(file: &mut File) -> Result<Vec<Entry>, TagError> {
    Ok(tag(file)?.map(|t| t.frames).unwrap_or_default())
}

pub(super) fn parts(file: &mut File) -> Result<Parts, TagError> {
    let found = tag(file)?;
    Ok(Parts {
        entries: found.map(|t| t.frames).unwrap_or_default(),
        audio: hash_rest(file)?,
        other: Sha256::new().finalize().into(),
    })
}

fn frame(version: u8, name: &str, value: &str) -> Entry {
    let mut data = vec![0u8]; // ISO 8859-1: all ASCII here
    data.extend(name.as_bytes());
    data.push(0);
    data.extend(value.as_bytes());
    let len = data.len() as u32;
    let mut raw = b"TXXX".to_vec();
    raw.extend(if version == 4 {
        to_syncsafe(len)
    } else {
        len.to_be_bytes()
    });
    raw.extend([0, 0]);
    raw.extend(data);
    Entry {
        key: name.to_ascii_uppercase(),
        raw,
    }
}

pub(super) fn write(
    file: &mut File,
    out: &mut impl Write,
    gain: &Gain,
) -> Result<Vec<Entry>, TagError> {
    let (old, ape_gain) = tail(file)?;
    if ape_gain {
        return Err(TagError::AlreadyTagged);
    }
    let found = tag(file)?;
    if found.is_none() && old {
        // a new ID3v2 tag would hide the names in the old tags from many players
        return Err(unsure("it has only old-style tags (ID3v1 or APE)"));
    }
    let (version, frames, start) = match found {
        Some(t) => (t.version, t.frames, t.end),
        None => (3, Vec::new(), 0),
    };
    let added: Vec<Entry> = additions(gain, false, &frames)?
        .iter()
        .map(|(k, v)| frame(version, k, v))
        .collect();
    file.seek(SeekFrom::Start(start))?;
    let mut sync = [0u8; 2];
    file.read_exact(&mut sync)?;
    if sync[0] != 0xff || sync[1] & 0xe0 != 0xe0 {
        return Err(unsure("no audio frame where one is expected"));
    }
    let used: usize = frames.iter().chain(&added).map(|e| e.raw.len()).sum();
    // the old size where its padding has room, else a little more
    let room = (start as usize).saturating_sub(10);
    let size = if used <= room { room } else { used + 1024 };
    if size >= 1 << 28 {
        return Err(unsure("the tag is too large"));
    }
    out.write_all(&[b'I', b'D', b'3', version, 0, 0])?;
    out.write_all(&to_syncsafe(size as u32))?;
    for e in frames.iter().chain(&added) {
        out.write_all(&e.raw)?;
    }
    out.write_all(&vec![0u8; size - used])?;
    out.write_all(&sync)?;
    let rest = file.metadata()?.len() - file.stream_position()?;
    copy(file, out, rest)?;
    Ok(added)
}
