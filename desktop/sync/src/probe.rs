//! What a file of the computer's folder is, beyond its name: its length, whether it is lossless, and whether it is a
//! compressed copy that Dreepy made.

use std::{fs::File, path::Path};

use lofty::{
    config::ParseOptions,
    file::AudioFile,
    mp4::{Mp4Codec, Mp4File},
    ogg::OpusFile,
    probe::Probe,
};

use crate::paths::extension;

/// The comment a compressed copy carries, with the fingerprint of its original.
pub const COPY_TAG: &str = "DREEPY_COPY";

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Facts {
    pub sec: Option<f64>,
    pub lossless: bool,
    pub channels: u8,
    /// A compressed copy of Dreepy's.
    pub copy: bool,
}

impl Facts {
    /// Encoding it would gain nothing or lose something: lossy already, Atmos, or more than two channels.
    pub fn plain(&self) -> bool {
        !self.lossless || self.channels > 2
    }
}

fn options() -> ParseOptions {
    ParseOptions::new().read_cover_art(false)
}

/// Reads the headers and tags of `file`, whose name ends like `name`. A file that cannot be read is a lossy one of unknown
/// length, which is left as it is.
pub fn facts(file: &Path, name: &str) -> Facts {
    read(file, name).unwrap_or_default()
}

fn read(file: &Path, name: &str) -> Option<Facts> {
    let ext = extension(name);
    let mut out = Facts::default();
    let open = || File::open(file).ok();
    let properties = match ext.as_str() {
        "opus" => {
            let opus = OpusFile::read_from(&mut open()?, options()).ok()?;
            out.copy = opus.vorbis_comments().get(COPY_TAG).is_some();
            opus.properties().clone().into()
        }
        "m4a" => {
            let mp4 = Mp4File::read_from(&mut open()?, options()).ok()?;
            out.lossless = matches!(mp4.properties().codec(), Some(Mp4Codec::ALAC));
            mp4.properties().clone().into()
        }
        _ => {
            out.lossless = ext == "flac" || ext == "wav";
            let mut probe = Probe::new(std::io::BufReader::new(open()?)).options(options());
            probe = match lofty::file::FileType::from_ext(&ext) {
                Some(kind) => probe.set_file_type(kind),
                None => probe.guess_file_type().ok()?,
            };
            probe.read().ok()?.properties().clone()
        }
    };
    let sec = properties.duration().as_secs_f64();
    out.sec = (sec > 0.0).then_some(sec);
    out.channels = properties.channels().unwrap_or(0);
    Some(out)
}
