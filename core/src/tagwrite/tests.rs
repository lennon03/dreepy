//! On small files made with FFmpeg from a sine (`data/tags`), in a folder of their own. Lofty reads the results as a
//! second opinion; where FFmpeg is installed it also decodes both and the samples must be the same.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use lofty::{
    config::ParseOptions,
    file::{AudioFile, TaggedFileExt},
    ogg::OpusFile,
    tag::ItemKey,
};

use super::*;

const GAIN: Gain = Gain {
    gain_db: -7.25,
    lufs: Some(-10.75),
    peak_db: Some(-0.5),
};

const TAGGABLE: [&str; 9] = [
    "a.flac", "a.ogg", "a.mp3", "v24.mp3", "bare.mp3", "end.m4a", "start.m4a", "alac.m4a", "a.opus",
];

struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Dir {
        let dir = std::env::temp_dir().join(format!("dreepy-tags-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Dir(dir)
    }

    fn take(&self, fixture: &str) -> PathBuf {
        let to = self.0.join(fixture);
        fs::write(&to, self::fixture(fixture)).unwrap();
        to
    }

    fn files(&self) -> usize {
        fs::read_dir(&self.0).unwrap().count()
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn fixture(name: &str) -> Vec<u8> {
    fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("data/tags").join(name)).unwrap()
}

fn decoded(path: &Path) -> Option<Vec<u8>> {
    let out = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-map", "0:a", "-f", "f32le", "-"])
        .output()
        .ok()?;
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    Some(out.stdout)
}

/// What lofty reads: (title, track gain, peak).
fn read(path: &Path) -> (Option<String>, Option<String>, Option<String>) {
    let file = lofty::read_from_path(path).unwrap();
    let get = |k: ItemKey| {
        file.tags()
            .iter()
            .find_map(|t| t.get_string(k).map(String::from))
    };
    (
        get(ItemKey::TrackTitle),
        get(ItemKey::ReplayGainTrackGain),
        get(ItemKey::ReplayGainTrackPeak),
    )
}

#[test]
fn every_format_gets_its_tags_and_keeps_everything_else() {
    let dir = Dir::new("write");
    for name in TAGGABLE {
        let old = dir.take(name);
        let new = dir.0.join(format!("new-{name}"));
        write_copy(&old, &new, &GAIN).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(fs::read(&old).unwrap(), fixture(name), "{name}: source touched");
        assert_eq!(written(&new), Some((-10.75, -0.5)), "{name}");
        assert_eq!(written(&old), None, "{name}");
        if let (Some(a), Some(b)) = (decoded(&old), decoded(&new)) {
            assert!(!a.is_empty() && a == b, "{name}: the sound differs");
        }
        let (title, gain, peak) = read(&new);
        assert_eq!(title, read(&old).0, "{name}");
        if name.ends_with(".opus") {
            let file = OpusFile::read_from(&mut File::open(&new).unwrap(), ParseOptions::new()).unwrap();
            let tags = file.vorbis_comments();
            assert_eq!(tags.get("R128_TRACK_GAIN"), Some("-3136")); // (-7.25 - 5) * 256
            assert_eq!(tags.get("REPLAYGAIN_TRACK_GAIN"), None);
            assert_eq!(tags.get("title"), Some("Sine"));
        } else {
            assert_eq!(gain.as_deref(), Some("-7.25 dB"), "{name}");
            assert_eq!(peak.as_deref(), Some("0.944061"), "{name}");
        }
        // and a second time there is nothing to do
        let again = dir.0.join("again");
        assert!(matches!(write_copy(&new, &again, &GAIN), Err(TagError::AlreadyTagged)), "{name}");
        assert!(!again.exists());
    }
}

#[test]
fn comments_over_several_pages() {
    let dir = Dir::new("long");
    let old = dir.take("long.opus");
    let new = dir.0.join("new.opus");
    write_copy(&old, &new, &GAIN).unwrap();
    let file = OpusFile::read_from(&mut File::open(&new).unwrap(), ParseOptions::new()).unwrap();
    assert_eq!(file.vorbis_comments().get("description").map(str::len), Some(90_000));
    if let (Some(a), Some(b)) = (decoded(&old), decoded(&new)) {
        assert_eq!(a, b);
    }
}

#[test]
fn without_a_peak_only_the_gain() {
    let dir = Dir::new("nopeak");
    let old = dir.take("a.flac");
    let new = dir.0.join("new.flac");
    let gain = Gain { peak_db: None, ..GAIN };
    write_copy(&old, &new, &gain).unwrap();
    assert!(tagged(&new) && !tagged(&old));
    let opus = dir.take("a.opus");
    assert!(replace_in_place(&opus, &gain).is_err());
    assert_eq!(fs::read(&opus).unwrap(), fixture("a.opus"));
    assert_eq!(read(&new).1.as_deref(), Some("-7.25 dB"));
    assert_eq!(read(&new).2, None);
    assert_eq!(written(&new), None);
}

/// An MP4 whose tag boxes are not there at all.
#[test]
fn an_mp4_without_a_tag_box() {
    let dir = Dir::new("noudta");
    for name in ["end.m4a", "start.m4a"] {
        let mut bytes = fixture(name);
        // rename udta to free: a box of no meaning, same size
        let at = bytes.windows(4).position(|w| w == b"udta").unwrap();
        bytes[at..at + 4].copy_from_slice(b"free");
        let old = dir.0.join(name);
        fs::write(&old, bytes).unwrap();
        let new = dir.0.join(format!("new-{name}"));
        write_copy(&old, &new, &GAIN).unwrap();
        assert_eq!(read(&new).1.as_deref(), Some("-7.25 dB"));
        if let (Some(a), Some(b)) = (decoded(&old), decoded(&new)) {
            assert_eq!(a, b);
        }
    }
}

#[test]
fn what_is_in_doubt_stays_as_it_is() {
    let dir = Dir::new("doubt");
    let refused = |name: &str, bytes: Vec<u8>| {
        let old = dir.0.join(name);
        fs::write(&old, &bytes).unwrap();
        let error = replace_in_place(&old, &GAIN).expect_err(name);
        assert_eq!(fs::read(&old).unwrap(), bytes, "{name}");
        assert_eq!(dir.files(), 1, "{name}: something was left behind");
        fs::remove_file(old).unwrap();
        error
    };
    assert!(matches!(refused("a.wav", fixture("a.wav")), TagError::Unsupported(_)));
    // tags only in the old place at the end: a new ID3v2 tag would hide them
    let mut v1 = fixture("bare.mp3");
    v1.extend(b"TAG");
    v1.extend([0; 125]);
    assert!(refused("v1only.mp3", v1).to_string().contains("old-style"));
    // an APE tag that says ReplayGain already
    let item = [&13u32.to_le_bytes()[..], &[0; 4], b"REPLAYGAIN_TRACK_GAIN\0", b"-1.00 dB\0\0\0\0\0"].concat();
    let mut ape = fixture("a.mp3");
    ape.extend(&item);
    ape.extend(b"APETAGEX");
    ape.extend(2000u32.to_le_bytes());
    ape.extend((item.len() as u32 + 32).to_le_bytes());
    ape.extend(1u32.to_le_bytes());
    ape.extend([0; 12]);
    assert!(matches!(refused("ape.mp3", ape), TagError::AlreadyTagged));
    refused("short", b"fLaC".to_vec());
    refused("junk.flac", b"nothing like a song at all".to_vec());
    // cut off in the middle
    for name in ["a.ogg", "a.opus", "end.m4a"] {
        let bytes = fixture(name);
        refused(name, bytes[..bytes.len() * 2 / 3].to_vec());
    }
    // one bit of the audio is wrong: the page's checksum says so
    let mut bytes = fixture("a.opus");
    let at = bytes.len() - 10;
    bytes[at] ^= 1;
    refused("bad.opus", bytes);
    // an output gain in the header, which players add to R128
    let mut bytes = fixture("a.opus");
    let at = bytes.windows(8).position(|w| w == b"OpusHead").unwrap();
    bytes[at + 16] = 1;
    let body = 28 + 19;
    bytes[22..26].fill(0);
    let sum = test_crc(&bytes[..body]);
    bytes[22..26].copy_from_slice(&sum.to_le_bytes());
    assert!(refused("gain.opus", bytes).to_string().contains("output gain"));
    // two streams one after the other
    let mut twice = fixture("a.ogg");
    twice.extend(fixture("a.ogg"));
    refused("chained.ogg", twice);
    // no gain to write
    let old = dir.take("a.flac");
    let gain = Gain { gain_db: f64::NAN, ..GAIN };
    assert!(replace_in_place(&old, &gain).is_err());
    assert_eq!(fs::read(&old).unwrap(), fixture("a.flac"));
}

fn test_crc(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0u32, |mut c, &b| {
        c ^= u32::from(b) << 24;
        for _ in 0..8 {
            c = if c & 0x8000_0000 != 0 { (c << 1) ^ 0x04c1_1db7 } else { c << 1 };
        }
        c
    })
}

#[test]
fn verification_catches_a_changed_file() {
    let dir = Dir::new("verify");
    for name in TAGGABLE {
        let old = dir.take(name);
        let new = dir.0.join(format!("new-{name}"));
        write_copy(&old, &new, &GAIN).unwrap();
        let kind = kind_of(&mut File::open(&old).unwrap()).unwrap();
        let added = {
            let was = parts(kind, &mut File::open(&old).unwrap()).unwrap().entries.len();
            parts(kind, &mut File::open(&new).unwrap()).unwrap().entries.split_off(was)
        };
        let check = || verify(kind, &mut File::open(&old)?, &mut File::open(&new)?, &added);
        check().unwrap();
        if name.ends_with(".mp3") || name.ends_with(".flac") {
            let mut bytes = fs::read(&new).unwrap();
            let at = bytes.len() - 3;
            bytes[at] ^= 1;
            fs::write(&new, bytes).unwrap();
            assert!(check().is_err(), "{name}");
        }
    }
}

#[test]
fn replacing_a_file() {
    let dir = Dir::new("replace");
    let song = dir.take("a.flac");
    replace_in_place(&song, &GAIN).unwrap();
    assert_eq!(written(&song), Some((-10.75, -0.5)));
    assert_eq!(dir.files(), 1);
    assert!(matches!(replace_in_place(&song, &GAIN), Err(TagError::AlreadyTagged)));

    let other = dir.take("a.mp3");
    let mut permissions = fs::metadata(&other).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&other, permissions).unwrap();
    assert!(matches!(replace_in_place(&other, &GAIN), Err(TagError::Io(_))));
    assert_eq!(fs::read(&other).unwrap(), fixture("a.mp3"));

    #[cfg(unix)]
    {
        let real = dir.take("a.ogg");
        let link = dir.0.join("link.ogg");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        assert!(replace_in_place(&link, &GAIN).is_err());
        let hard = dir.0.join("hard.ogg");
        fs::hard_link(&real, &hard).unwrap();
        assert!(replace_in_place(&real, &GAIN).is_err());
        assert_eq!(fs::read(&real).unwrap(), fixture("a.ogg"));
    }
}
