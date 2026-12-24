//! Names that come from the other device are not trusted: what may be read or written, and which files belong together.
//! The port of `web/core/sync/paths.ts`; the phone's server checks the same in Java (`SyncServer.java`): keep them in step.

use unicode_normalization::UnicodeNormalization;

/// `shared/tags.ts`.
pub const AUDIO_EXTENSIONS: [&str; 10] = [
    "flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "webm", "ec3", "eac3",
];
const COVER_NAMES: [&str; 5] = ["cover", "folder", "front", "album", "albumart"];
const COVER_EXTS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];
/// Extensions whose audio may be lossless (an `.m4a` may hold ALAC or something lossy: the file itself tells).
pub const LOSSLESS_EXTENSIONS: [&str; 3] = ["flac", "wav", "m4a"];

/// Characters that Android's shared storage and Windows cannot hold, and control characters.
fn bad(c: char) -> bool {
    c < '\u{20}' || "\u{7f}\"*:<>?\\|".contains(c)
}

/// Windows' device names.
fn reserved(part: &str) -> bool {
    let name = part.split('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(name.as_str(), "con" | "prn" | "aux" | "nul")
        || (name.len() == 4
            && (name.starts_with("com") || name.starts_with("lpt"))
            && name.as_bytes()[3].is_ascii_digit())
}

/// A path inside the music folder that either side can hold. Hidden names (also our own temporary files) are not synced.
pub fn safe_path(path: &str) -> bool {
    if path.is_empty() || path.encode_utf16().count() > 1000 {
        return false;
    }
    let mut parts = 0;
    for p in path.split('/') {
        parts += 1;
        if p.is_empty()
            || p.starts_with('.')
            || p.ends_with(['.', ' '])
            || p.chars().any(bad)
            || reserved(p)
            || p.len() > 240
        {
            return false;
        }
    }
    parts <= 16
}

pub struct Split<'a> {
    /// With its slash, or empty.
    pub dir: &'a str,
    pub stem: &'a str,
    /// With its dot, or empty.
    pub ext: &'a str,
}

pub fn split(path: &str) -> Split<'_> {
    let slash = path.rfind('/').map_or(0, |i| i + 1);
    let cut = match path.rfind('.') {
        Some(dot) if dot > slash => dot,
        _ => path.len(),
    };
    Split {
        dir: &path[..slash],
        stem: &path[slash..cut],
        ext: &path[cut..],
    }
}

pub fn extension(path: &str) -> String {
    let ext = split(path).ext;
    ext.strip_prefix('.').unwrap_or("").to_ascii_lowercase()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Song,
    Lyrics,
    Cover,
}

/// What a file is to the library; None: not synced.
pub fn kind_of(path: &str) -> Option<Kind> {
    let e = extension(path);
    let e = e.as_str();
    if AUDIO_EXTENSIONS.contains(&e) {
        Some(Kind::Song)
    } else if e == "lrc" || e == "txt" {
        Some(Kind::Lyrics)
    } else if COVER_EXTS.contains(&e)
        && COVER_NAMES.contains(&bare(split(path).stem).to_lowercase().as_str())
    {
        Some(Kind::Cover)
    } else {
        None
    }
}

/// Both sides treat names that differ only in case or in how accents are stored as one: the phone's storage does.
pub fn key(path: &str) -> String {
    path.nfc().collect::<String>().to_lowercase()
}

/// The name without a "keep both" suffix: " (web)", " (phone 2)". The computer's suffix stays "web", which the phone and the
/// web version know.
pub fn bare(name: &str) -> &str {
    let Some(rest) = name.strip_suffix(')') else {
        return name;
    };
    let Some(open) = rest.rfind(" (") else {
        return name;
    };
    let inside = &rest[open + 2..];
    let (who, number) = match inside.split_once(' ') {
        Some((who, n)) => (who, Some(n)),
        None => (inside, None),
    };
    let who_ok = who.eq_ignore_ascii_case("web") || who.eq_ignore_ascii_case("phone");
    let number_ok = number.is_none_or(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    if who_ok && number_ok {
        &name[..open]
    } else {
        name
    }
}

/// A file and its "keep both" copies are one family.
pub fn family(path: &str) -> String {
    let s = split(path);
    key(&format!("{}{}{}", s.dir, bare(s.stem), s.ext))
}

/// The same for playlist names.
pub fn name_family(name: &str) -> String {
    key(bare(name.trim()))
}

/// The lyrics of "a.lrc" belong to "a.flac".
pub fn stem_key(path: &str) -> String {
    let s = split(path);
    key(&format!("{}{}", s.dir, s.stem))
}

/// "a.flac" → "a (phone).flac", or "(phone 2)" when that is taken.
pub fn copy_name(path: &str, from: &str, taken: impl Fn(&str) -> bool) -> String {
    let s = split(path);
    let mut n = 1;
    loop {
        let number = if n > 1 {
            format!(" {n}")
        } else {
            String::new()
        };
        let out = format!("{}{} ({from}{number}){}", s.dir, bare(s.stem), s.ext);
        if !taken(&key(&out)) {
            return out;
        }
        n += 1;
    }
}

/// The same for a playlist.
pub fn copy_list_name(name: &str, from: &str, taken: impl Fn(&str) -> bool) -> String {
    let mut n = 1;
    loop {
        let number = if n > 1 {
            format!(" {n}")
        } else {
            String::new()
        };
        let out = format!("{} ({from}{number})", bare(name.trim()));
        if !taken(&key(&out)) {
            return out;
        }
        n += 1;
    }
}
