//! Ogg Vorbis and Ogg Opus (RFC 3533, RFC 7845): the comment packet gets our tags, the header pages are made anew, and the
//! audio pages keep their packets (only their page numbers and checksums move).

use std::{
    fs::File,
    io::{BufReader, Read, Write},
};

use sha2::{Digest, Sha256};

use super::{
    Entry, Gain, Parts, TagError, additions, comment_block, comment_entries, comments, put,
    read_vec, unsure,
};

const CONTINUED: u8 = 1;
const FIRST: u8 = 2;
const LAST: u8 = 4;

struct Page {
    flags: u8,
    granule: u64,
    serial: u32,
    sequence: u32,
    lacing: Vec<u8>,
    body: Vec<u8>,
}

const fn table() -> [u32; 256] {
    let mut out = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = (i as u32) << 24;
        let mut bit = 0;
        while bit < 8 {
            c = if c & 0x8000_0000 != 0 {
                (c << 1) ^ 0x04c1_1db7
            } else {
                c << 1
            };
            bit += 1;
        }
        out[i] = c;
        i += 1;
    }
    out
}
const CRC: [u32; 256] = table();

fn crc(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0, |c, &b| (c << 8) ^ CRC[usize::from((c >> 24) as u8 ^ b)])
}

impl Page {
    fn bytes(&self) -> Vec<u8> {
        let mut out = b"OggS\0".to_vec();
        out.push(self.flags);
        out.extend(self.granule.to_le_bytes());
        out.extend(self.serial.to_le_bytes());
        out.extend(self.sequence.to_le_bytes());
        out.extend([0; 4]);
        out.push(self.lacing.len() as u8);
        out.extend(&self.lacing);
        out.extend(&self.body);
        let sum = crc(&out);
        out[22..26].copy_from_slice(&sum.to_le_bytes());
        out
    }

    /// The next page, or None at the end of the file. A wrong checksum or anything that is not a page is an error.
    fn read(r: &mut impl Read) -> Result<Option<Page>, TagError> {
        let mut head = Vec::new();
        r.by_ref().take(27).read_to_end(&mut head)?;
        if head.is_empty() {
            return Ok(None);
        }
        if head.len() != 27 || &head[..5] != b"OggS\0" {
            return Err(unsure("the Ogg stream is damaged"));
        }
        let word = |at: usize| u32::from_le_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
        let lacing = read_vec(r, usize::from(head[26]))?;
        let body = read_vec(r, lacing.iter().map(|&l| usize::from(l)).sum())?;
        let page = Page {
            flags: head[5],
            granule: u64::from(word(6)) | u64::from(word(10)) << 32,
            serial: word(14),
            sequence: word(18),
            lacing,
            body,
        };
        if page.bytes()[22..26] != head[22..26] {
            return Err(unsure("an Ogg page has a wrong checksum"));
        }
        Ok(Some(page))
    }
}

struct Headers {
    opus: bool,
    first: Page,
    /// The comment packet, and for Vorbis the setup packet.
    packets: Vec<Vec<u8>>,
    pages: u32,
}

/// The header packets. Audio must start on a page of its own, as both formats demand.
fn headers(r: &mut impl Read) -> Result<Headers, TagError> {
    let odd = || unsure("the Ogg headers are not laid out as expected");
    let first = Page::read(r)?.ok_or_else(odd)?;
    let opus = first.body.starts_with(b"OpusHead");
    if !opus && !first.body.starts_with(b"\x01vorbis") {
        return Err(TagError::Unsupported("an Ogg file of another codec".into()));
    }
    if first.flags != FIRST
        || first.sequence != 0
        || first.lacing.iter().filter(|&&l| l < 255).count() != 1
        || first.lacing.last() == Some(&255)
    {
        return Err(odd());
    }
    // players add an Opus output gain to the R128 gain: not something to guess about
    if opus && first.body.get(16..18) != Some(&[0, 0][..]) {
        return Err(unsure("the Opus header has an output gain"));
    }
    let wanted = if opus { 1 } else { 2 };
    let mut packets = Vec::new();
    let mut packet = Vec::new();
    let mut pages = 0u32;
    while packets.len() < wanted {
        let page = Page::read(r)?.ok_or_else(odd)?;
        pages += 1;
        if page.serial != first.serial
            || page.sequence != pages
            || page.flags & (FIRST | LAST) != 0
            || (page.flags & CONTINUED != 0) == packet.is_empty()
        {
            return Err(odd());
        }
        let mut at = 0;
        for (i, &l) in page.lacing.iter().enumerate() {
            packet.extend_from_slice(&page.body[at..at + usize::from(l)]);
            at += usize::from(l);
            if l < 255 {
                packets.push(std::mem::take(&mut packet));
                if packets.len() == wanted && i + 1 != page.lacing.len() {
                    return Err(odd());
                }
            }
        }
        if packet.len() > 32 << 20 {
            return Err(odd());
        }
    }
    Ok(Headers {
        opus,
        first,
        packets,
        pages,
    })
}

fn prefix(opus: bool) -> &'static [u8] {
    if opus { b"OpusTags" } else { b"\x03vorbis" }
}

fn body(h: &Headers) -> Result<&[u8], TagError> {
    h.packets[0]
        .strip_prefix(prefix(h.opus))
        .ok_or_else(|| unsure("no comment header"))
}

pub(super) fn entries(file: &mut File) -> Result<Vec<Entry>, TagError> {
    let h = headers(&mut BufReader::new(file))?;
    Ok(comments(body(&h)?)?.1)
}

/// The pages after the headers. One stream only, numbered without gaps, ending with its last page.
fn audio(
    r: &mut impl Read,
    h: &Headers,
    mut each: impl FnMut(Page) -> Result<(), TagError>,
) -> Result<(), TagError> {
    let mut sequence = h.pages;
    let mut ended = false;
    while let Some(page) = Page::read(r)? {
        sequence = sequence.wrapping_add(1);
        if ended || page.serial != h.first.serial || page.flags & FIRST != 0 {
            return Err(unsure("it holds more than one Ogg stream"));
        }
        if page.sequence != sequence {
            return Err(unsure("Ogg pages are missing"));
        }
        ended = page.flags & LAST != 0;
        each(page)?;
    }
    if !ended {
        return Err(unsure("the file seems cut off"));
    }
    Ok(())
}

pub(super) fn parts(file: &mut File) -> Result<Parts, TagError> {
    let mut r = BufReader::new(file);
    let h = headers(&mut r)?;
    let (vendor, entries, rest) = comments(body(&h)?)?;
    let mut other = Sha256::new();
    put(&mut other, &h.first.body);
    put(&mut other, vendor);
    put(&mut other, rest);
    for p in &h.packets[1..] {
        put(&mut other, p);
    }
    let mut hash = Sha256::new();
    audio(&mut r, &h, |page| {
        hash.update([page.flags]);
        hash.update(page.granule.to_le_bytes());
        put(&mut hash, &page.lacing);
        put(&mut hash, &page.body);
        Ok(())
    })?;
    Ok(Parts {
        entries,
        audio: hash.finalize().into(),
        other: other.finalize().into(),
    })
}

/// The header packets laid on pages, numbered from 1.
fn lay(packets: &[Vec<u8>], serial: u32) -> Vec<Page> {
    let mut lacing = Vec::new();
    let mut body = Vec::new();
    for p in packets {
        lacing.extend(std::iter::repeat_n(255u8, p.len() / 255));
        lacing.push((p.len() % 255) as u8);
        body.extend_from_slice(p);
    }
    let mut at = 0;
    let mut open = false;
    lacing
        .chunks(255)
        .enumerate()
        .map(|(i, segments)| {
            let len: usize = segments.iter().map(|&s| usize::from(s)).sum();
            let page = Page {
                flags: if open { CONTINUED } else { 0 },
                // no packet ends on the page: no position
                granule: if segments.iter().all(|&s| s == 255) {
                    u64::MAX
                } else {
                    0
                },
                serial,
                sequence: i as u32 + 1,
                lacing: segments.to_vec(),
                body: body[at..at + len].to_vec(),
            };
            at += len;
            open = segments.last() == Some(&255);
            page
        })
        .collect()
}

pub(super) fn write(
    file: &mut File,
    out: &mut impl Write,
    gain: &Gain,
) -> Result<Vec<Entry>, TagError> {
    let mut r = BufReader::new(file);
    let mut h = headers(&mut r)?;
    let (vendor, mut entries, rest) = comments(body(&h)?)?;
    let added = comment_entries(additions(gain, h.opus, &entries)?);
    entries.extend_from_slice(&added);
    let mut packet = prefix(h.opus).to_vec();
    packet.extend(comment_block(vendor, &entries, rest));
    h.packets[0] = packet;
    out.write_all(&h.first.bytes())?;
    let pages = lay(&h.packets, h.first.serial);
    let shift = (pages.len() as u32).wrapping_sub(h.pages);
    for page in &pages {
        out.write_all(&page.bytes())?;
    }
    audio(&mut r, &h, |mut page| {
        page.sequence = page.sequence.wrapping_add(shift);
        out.write_all(&page.bytes())?;
        Ok(())
    })?;
    Ok(added)
}
