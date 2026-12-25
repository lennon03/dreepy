//! Writes a song's ReplayGain into its own tags (FLAC, Ogg Vorbis, Ogg Opus, MP3, M4A), for both apps.
//!
//! These are the user's files, so: tags are only ever added (nothing that is there is changed or removed), the result is
//! a new file that is read again and compared with the old one (the same audio, the same tags plus the new ones), and on
//! any doubt the answer is an error and the file stays as it is.

use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    path::Path,
};

use sha2::{Digest, Sha256};

mod flac;
mod mp3;
mod mp4;
mod ogg;
#[cfg(test)]
mod tests;

/// Marks a file whose gain tags Dreepy added: `DREEPY_LOUDNESS_LUFS` and `DREEPY_PEAK_DB` are then what it measured.
const MARKER: &str = "DREEPY_REPLAYGAIN";
const LUFS: &str = "DREEPY_LOUDNESS_LUFS";
const PEAK: &str = "DREEPY_PEAK_DB";

/// What was measured. `gain_db` is to -18 LUFS; `peak_db` is the true peak in dBFS.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Gain {
    pub gain_db: f64,
    pub lufs: Option<f64>,
    pub peak_db: Option<f64>,
}

#[derive(Debug, thiserror::Error)]
pub enum TagError {
    #[error("it already has ReplayGain tags")]
    AlreadyTagged,
    #[error("{0}")]
    Unsupported(String),
    /// Something in the file is not as expected: it is left alone.
    #[error("left alone: {0}")]
    Unsure(String),
    #[error("{0}")]
    Io(#[from] io::Error),
}

fn unsure(why: &str) -> TagError {
    TagError::Unsure(why.into())
}

/// One tag entry as it is in the file: its name in capitals (to find it by) and its bytes (to compare).
#[derive(Debug, Clone, PartialEq)]
struct Entry {
    key: String,
    raw: Vec<u8>,
}

/// A file taken apart for comparing: its tag entries, and a hash each of the audio and of everything else.
#[derive(Debug)]
struct Parts {
    entries: Vec<Entry>,
    audio: [u8; 32],
    other: [u8; 32],
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Flac,
    Ogg,
    Mp3,
    Mp4,
}

fn kind_of(file: &mut File) -> Result<Kind, TagError> {
    let mut head = [0u8; 12];
    file.seek(SeekFrom::Start(0))?;
    file.read_exact(&mut head)
        .map_err(|_| unsure("the file is too short"))?;
    file.seek(SeekFrom::Start(0))?;
    Ok(match &head {
        [b'f', b'L', b'a', b'C', ..] => Kind::Flac,
        [b'O', b'g', b'g', b'S', ..] => Kind::Ogg,
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => Kind::Mp4,
        [b'I', b'D', b'3', ..] => Kind::Mp3,
        [0xff, b, ..] if b & 0xe6 == 0xe2 => Kind::Mp3,
        _ => {
            return Err(TagError::Unsupported(
                "tags are written to FLAC, Ogg Vorbis, Opus, MP3 and M4A only".into(),
            ));
        }
    })
}

/// Gain tags that somebody else (or an earlier run) put there.
fn is_gain_key(key: &str) -> bool {
    key.starts_with("REPLAYGAIN_TRACK_")
        || key.starts_with("REPLAYGAIN_REFERENCE")
        || key.starts_with("R128_TRACK_")
        || key == MARKER
        || key == "RVA2"
}

/// The tags to add, as (name, value). Opus takes R128 gain (Q7.8 to -23 LUFS, RFC 7845) and no REPLAYGAIN_*.
fn additions(gain: &Gain, opus: bool, have: &[Entry]) -> Result<Vec<(String, String)>, TagError> {
    if have.iter().any(|e| is_gain_key(&e.key)) {
        return Err(TagError::AlreadyTagged);
    }
    if !gain.gain_db.is_finite() || gain.gain_db.abs() > 60.0 {
        return Err(unsure("the measured gain is out of range"));
    }
    let mut out: Vec<(String, String)> = Vec::new();
    let peak = gain.peak_db.filter(|p| p.is_finite() && p.abs() <= 60.0);
    if opus {
        let q = ((gain.gain_db - 5.0) * 256.0).round();
        out.push(("R128_TRACK_GAIN".into(), format!("{}", q as i16)));
    } else {
        out.push((
            "REPLAYGAIN_TRACK_GAIN".into(),
            format!("{:.2} dB", gain.gain_db),
        ));
        if let Some(p) = peak {
            let linear = 10f64.powf(p / 20.0);
            out.push(("REPLAYGAIN_TRACK_PEAK".into(), format!("{linear:.6}")));
        }
    }
    // the measurement itself, so that Dreepy reads back exactly what it played with (also the true peak in an Opus file)
    let there = [LUFS, PEAK].map(|k| have.iter().any(|e| e.key == k));
    let measured = gain.lufs.filter(|l| l.is_finite()).zip(peak);
    if there == [false; 2] && let Some((l, p)) = measured {
        out.push((LUFS.into(), format!("{l:.2}")));
        out.push((PEAK.into(), format!("{p:.2}")));
    }
    // players differ on R128's reference: without these two Dreepy could read back another level than it played
    if opus && there != [true; 2] && (there != [false; 2] || measured.is_none()) {
        return Err(unsure("an Opus file needs the whole measurement"));
    }
    out.push((MARKER.into(), "1".into()));
    Ok(out)
}

fn parts(kind: Kind, file: &mut File) -> Result<Parts, TagError> {
    file.seek(SeekFrom::Start(0))?;
    match kind {
        Kind::Flac => flac::parts(file),
        Kind::Ogg => ogg::parts(file),
        Kind::Mp3 => mp3::parts(file),
        Kind::Mp4 => mp4::parts(file),
    }
}

/// Writes `source` with the gain tags added to `dest`, which must not exist, and checks it. `source` is only read. On an
/// error there is no `dest`.
pub fn write_copy(source: &Path, dest: &Path, gain: &Gain) -> Result<(), TagError> {
    let mut src = File::open(source)?;
    let kind = kind_of(&mut src)?;
    let out = OpenOptions::new().write(true).create_new(true).open(dest)?;
    let written = (|| {
        let mut out = BufWriter::new(out);
        src.seek(SeekFrom::Start(0))?;
        let added = match kind {
            Kind::Flac => flac::write(&mut src, &mut out, gain)?,
            Kind::Ogg => ogg::write(&mut src, &mut out, gain)?,
            Kind::Mp3 => mp3::write(&mut src, &mut out, gain)?,
            Kind::Mp4 => mp4::write(&mut src, &mut out, gain)?,
        };
        out.into_inner().map_err(|e| e.into_error())?.sync_all()?;
        verify(kind, &mut src, &mut File::open(dest)?, &added)
    })();
    if written.is_err() {
        let _ = fs::remove_file(dest);
    }
    written
}

/// The new file read again: the same audio, the same other metadata, every old tag as it was, and then only ours.
fn verify(kind: Kind, old: &mut File, new: &mut File, added: &[Entry]) -> Result<(), TagError> {
    let was = parts(kind, old)?;
    let is = parts(kind, new)?;
    if was.audio != is.audio {
        return Err(unsure("the audio of the new file differs"));
    }
    if was.other != is.other {
        return Err(unsure("other data of the new file differs"));
    }
    let mut want = was.entries;
    want.extend_from_slice(added);
    if want != is.entries {
        return Err(unsure("the tags did not read back as written"));
    }
    Ok(())
}

/// For a file on a real disk (the desktop): a copy beside it is written and checked, then renamed over it. The file is
/// either the old one or the new one at every moment.
pub fn replace_in_place(path: &Path, gain: &Gain) -> Result<(), TagError> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() {
        return Err(unsure("it is a link, not a file"));
    }
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) > 1 {
        return Err(unsure("the file has other names (hard links)"));
    }
    if meta.permissions().readonly() {
        return Err(TagError::Io(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the file is read-only",
        )));
    }
    let mut name = std::ffi::OsString::from(".");
    name.push(path.file_name().ok_or_else(|| unsure("no file name"))?);
    name.push(".dreepy-new");
    let temp = path.with_file_name(name);
    // what an interrupted run left: ours by its name
    let _ = fs::remove_file(&temp);
    write_copy(path, &temp, gain)?;
    let done = (|| {
        fs::set_permissions(&temp, meta.permissions())?;
        let now = fs::symlink_metadata(path)?;
        if now.len() != meta.len() || now.modified()? != meta.modified()? {
            return Err(unsure("the file changed meanwhile"));
        }
        fs::rename(&temp, path)?;
        Ok(())
    })();
    if done.is_err() {
        let _ = fs::remove_file(&temp);
    }
    done
}

/// The tag entries, reading the file's headers only.
fn header_entries(path: &Path) -> Option<Vec<Entry>> {
    let mut file = File::open(path).ok()?;
    match kind_of(&mut file).ok()? {
        Kind::Flac => flac::entries(&mut file),
        Kind::Ogg => ogg::entries(&mut file),
        Kind::Mp3 => mp3::entries(&mut file),
        Kind::Mp4 => mp4::entries(&mut file),
    }
    .ok()
}

/// True when the file holds track gain tags already, so there is nothing to write.
pub fn tagged(path: &Path) -> bool {
    header_entries(path).is_some_and(|all| all.iter().any(|e| is_gain_key(&e.key)))
}

/// (LUFS, true peak in dBFS) of a file whose gain tags Dreepy added. Reads the file's headers only.
pub fn written(path: &Path) -> Option<(f64, f64)> {
    let entries = header_entries(path)?;
    entries.iter().any(|e| e.key == MARKER).then_some(())?;
    // the value is the end of the entry in every format
    let value = |key: &str| -> Option<f64> {
        let e = entries.iter().find(|e| e.key == key)?;
        let text = String::from_utf8_lossy(&e.raw);
        text.rsplit(|c: char| !matches!(c, '0'..='9' | '.' | '-'))
            .next()?
            .parse()
            .ok()
    };
    Some((value(LUFS)?, value(PEAK)?))
}

// ---------- bytes ----------

fn read_vec(r: &mut impl Read, len: usize) -> Result<Vec<u8>, TagError> {
    let mut out = Vec::new();
    r.by_ref().take(len as u64).read_to_end(&mut out)?;
    if out.len() != len {
        return Err(unsure("the file ends early"));
    }
    Ok(out)
}

/// Exactly `len` bytes from `r` into `w`.
fn copy(r: &mut impl Read, w: &mut impl Write, len: u64) -> Result<(), TagError> {
    if io::copy(&mut r.by_ref().take(len), w)? != len {
        return Err(unsure("the file ends early"));
    }
    Ok(())
}

/// Feeds a hash, with the length of each piece so that pieces cannot run into each other.
fn put(hash: &mut Sha256, bytes: &[u8]) {
    hash.update((bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
}

fn hash_rest(r: &mut impl Read) -> Result<[u8; 32], TagError> {
    let mut hash = Sha256::new();
    let mut r = BufReader::new(r);
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = r.read(&mut buf)?;
        if n == 0 {
            return Ok(hash.finalize().into());
        }
        hash.update(&buf[..n]);
    }
}

// ---------- Vorbis comments (FLAC and Ogg) ----------

/// (vendor, entries, what follows them)
fn comments(block: &[u8]) -> Result<(&[u8], Vec<Entry>, &[u8]), TagError> {
    let bad = || unsure("the comment block is damaged");
    let mut at = 0usize;
    let number = |at: &mut usize| -> Result<usize, TagError> {
        let b = block.get(*at..*at + 4).ok_or_else(bad)?;
        *at += 4;
        Ok(u32::from_le_bytes(b.try_into().map_err(|_| bad())?) as usize)
    };
    let text = |at: &mut usize| -> Result<&[u8], TagError> {
        let len = number(at)?;
        let value = block.get(*at..at.saturating_add(len)).ok_or_else(bad)?;
        *at += len;
        Ok(value)
    };
    let vendor = text(&mut at)?;
    let count = number(&mut at)?;
    let mut entries = Vec::new();
    for _ in 0..count {
        let raw = text(&mut at)?;
        let key = raw.split(|&b| b == b'=').next().unwrap_or(raw);
        entries.push(Entry {
            key: String::from_utf8_lossy(key).to_ascii_uppercase(),
            raw: raw.to_vec(),
        });
    }
    Ok((vendor, entries, &block[at..]))
}

fn comment_block(vendor: &[u8], entries: &[Entry], rest: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend((vendor.len() as u32).to_le_bytes());
    out.extend(vendor);
    out.extend((entries.len() as u32).to_le_bytes());
    for e in entries {
        out.extend((e.raw.len() as u32).to_le_bytes());
        out.extend(&e.raw);
    }
    out.extend(rest);
    out
}

fn comment_entries(add: Vec<(String, String)>) -> Vec<Entry> {
    add.into_iter()
        .map(|(k, v)| Entry {
            raw: format!("{k}={v}").into_bytes(),
            key: k,
        })
        .collect()
}
