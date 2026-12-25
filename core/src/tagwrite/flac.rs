//! "fLaC", metadata blocks, frames. Our tags go to the end of the VORBIS_COMMENT block; the frames are copied.

use std::{
    fs::File,
    io::{Read, Seek, Write},
};

use sha2::{Digest, Sha256};

use super::{
    Entry, Gain, Parts, TagError, additions, comment_block, comment_entries, comments, copy,
    hash_rest, put, read_vec, unsure,
};

const STREAMINFO: u8 = 0;
const COMMENT: u8 = 4;

/// The metadata blocks, (type, body); leaves the file at the first frame.
fn blocks(file: &mut File) -> Result<Vec<(u8, Vec<u8>)>, TagError> {
    if read_vec(file, 4)? != b"fLaC" {
        return Err(unsure("not a FLAC file"));
    }
    let mut out: Vec<(u8, Vec<u8>)> = Vec::new();
    loop {
        let head = read_vec(file, 4)?;
        let kind = head[0] & 0x7f;
        let len = u32::from_be_bytes([0, head[1], head[2], head[3]]) as usize;
        if kind == 127 || (out.is_empty() != (kind == STREAMINFO)) {
            return Err(unsure("the FLAC metadata is damaged"));
        }
        if kind == COMMENT && out.iter().any(|b| b.0 == COMMENT) {
            return Err(unsure("it has two comment blocks"));
        }
        out.push((kind, read_vec(file, len)?));
        if head[0] & 0x80 != 0 {
            return Ok(out);
        }
    }
}

pub(super) fn entries(file: &mut File) -> Result<Vec<Entry>, TagError> {
    match blocks(file)?.iter().find(|b| b.0 == COMMENT) {
        Some(b) => Ok(comments(&b.1)?.1),
        None => Ok(Vec::new()),
    }
}

pub(super) fn parts(file: &mut File) -> Result<Parts, TagError> {
    let mut other = Sha256::new();
    let mut found = Vec::new();
    for (kind, body) in blocks(file)? {
        if kind == COMMENT {
            let (vendor, entries, rest) = comments(&body)?;
            put(&mut other, vendor);
            put(&mut other, rest);
            found = entries;
        } else {
            other.update([kind]);
            put(&mut other, &body);
        }
    }
    Ok(Parts {
        entries: found,
        audio: hash_rest(file)?,
        other: other.finalize().into(),
    })
}

pub(super) fn write(
    file: &mut File,
    out: &mut impl Write,
    gain: &Gain,
) -> Result<Vec<Entry>, TagError> {
    let mut all = blocks(file)?;
    // a new block would need a vendor string made up: files without one are left
    let at = all
        .iter()
        .position(|b| b.0 == COMMENT)
        .ok_or_else(|| unsure("it has no comment block"))?;
    let (vendor, mut entries, rest) = comments(&all[at].1)?;
    let added = comment_entries(additions(gain, false, &entries)?);
    entries.extend_from_slice(&added);
    let block = comment_block(vendor, &entries, rest);
    if block.len() > 0xff_ffff {
        return Err(unsure("the comments are too large"));
    }
    all[at].1 = block;
    let mut sync = [0u8; 2];
    file.read_exact(&mut sync)?;
    if sync[0] != 0xff || sync[1] & 0xfc != 0xf8 {
        return Err(unsure("no audio frame where one is expected"));
    }
    out.write_all(b"fLaC")?;
    let count = all.len();
    for (i, (kind, body)) in all.iter().enumerate() {
        let len = (body.len() as u32).to_be_bytes();
        let last = if i + 1 == count { 0x80 } else { 0 };
        out.write_all(&[kind | last, len[1], len[2], len[3]])?;
        out.write_all(body)?;
    }
    out.write_all(&sync)?;
    let rest = file.metadata()?.len() - file.stream_position()?;
    copy(file, out, rest)?;
    Ok(added)
}
