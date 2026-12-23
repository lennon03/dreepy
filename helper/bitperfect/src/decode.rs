//! A song file to planar f64 samples. Follows upstream's src/media/builtin/symphonia.rs (the sample format of a track and
//! the conversion to f64 are the same, so what reaches the output code is what reaches it there).

use std::{fs::File, path::Path};

use hummingbird_output::devices::{format::SampleFormat, resample::SampleInto};
use symphonia::core::{
    audio::{Audio, GenericAudioBufferRef, sample::i24 as S24, sample::u24 as U24},
    codecs::{
        CodecParameters,
        audio::{AudioDecoder, AudioDecoderOptions, well_known::*},
    },
    errors::Error,
    formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType, probe::Hint},
    io::MediaSourceStream,
    meta::MetadataOptions,
    units::Time,
};

pub struct Info {
    pub rate: u32,
    pub channels: usize,
    /// What the file declares; lossy codecs declare nothing.
    pub format: Option<SampleFormat>,
    pub lossy: bool,
    pub codec: &'static str,
    pub duration: f64,
}

pub struct Song {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn AudioDecoder>,
    track: u32,
    /// Frames still to drop, after a seek that landed before the place asked for.
    skip: usize,
    pub info: Info,
}

impl Song {
    /// An error is a sentence for the user: this file cannot be played this way.
    pub fn open(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| format!("The song could not be read: {e}"))?;
        let stream = MediaSourceStream::new(Box::new(file), Default::default());
        let format = symphonia::default::get_probe()
            .probe(&Hint::new(), stream, FormatOptions::default(), MetadataOptions::default())
            .map_err(|_| "This kind of file is not supported".to_string())?;
        let track = format.default_track(TrackType::Audio).ok_or("The file has no sound")?;
        let Some(CodecParameters::Audio(params)) = &track.codec_params else {
            return Err("The file has no sound".into());
        };
        let rate = params.sample_rate.ok_or("The file does not say its sample rate")?;
        let channels = params.channels.as_ref().map_or(0, |c| c.count());
        if rate == 0 || channels == 0 {
            return Err("The file does not say its sample rate or channels".into());
        }
        let codec = codec_name(params.codec);
        // HE-AAC: only its half-rate core would be decoded
        if codec == "AAC" && rate <= 24_000 {
            return Err("This kind of AAC is not supported".into());
        }
        let lossy = matches!(codec, "MP3" | "AAC" | "Vorbis" | "ADPCM" | "Unknown");
        let duration = track.num_frames.map_or(0.0, |n| n as f64 / f64::from(rate));
        let info = Info { rate, channels, format: sample_format(params.sample_format, params.codec, params.bits_per_sample), lossy, codec, duration };
        let decoder = symphonia::default::get_codecs()
            .make_audio_decoder(params, &AudioDecoderOptions::default())
            .map_err(|_| "This kind of file is not supported".to_string())?;
        let track = track.id;
        Ok(Self { format, decoder, track, skip: 0, info })
    }

    /// The next decoded samples, appended to `out` (one vector per channel). False at the end of the song.
    pub fn decode(&mut self, out: &mut [Vec<f64>]) -> Result<bool, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(Some(packet)) => packet,
                Ok(None) => return Ok(false),
                Err(Error::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(false),
                Err(e) => return Err(format!("The song could not be read: {e}")),
            };
            if packet.track_id != self.track {
                continue;
            }
            let decoded = match self.decoder.decode(&packet) {
                Ok(decoded) => decoded,
                Err(Error::DecodeError(_)) => continue, // a broken packet is skipped, as players do
                Err(e) => return Err(format!("The song could not be decoded: {e}")),
            };
            if decoded.spec().channels().count() != out.len() {
                return Err("The number of channels changes inside the song".into());
            }
            if decoded.spec().rate() != self.info.rate {
                return Err("The sample rate changes inside the song".into());
            }
            let start = self.skip.min(decoded.frames());
            self.skip -= start;
            let frames = decoded.frames() - start;
            if frames == 0 {
                continue;
            }
            convert_audio(decoded, out, start, frames);
            return Ok(true);
        }
    }

    /// Goes to `seconds`; returns where the next decoded sample really is.
    pub fn seek(&mut self, seconds: f64) -> Result<f64, String> {
        let rate = f64::from(self.info.rate);
        let time = Time::try_from_secs_f64(seconds.max(0.0)).ok_or("Cannot seek there")?;
        let to = self
            .format
            .seek(SeekMode::Accurate, SeekTo::Time { time, track_id: Some(self.track) })
            .map_err(|e| format!("Cannot seek in this song: {e}"))?;
        self.decoder.reset();
        let base = self.format.tracks().iter().find(|t| t.id == self.track).and_then(|t| t.time_base);
        let secs = |ts| base.and_then(|b| b.calc_time(ts)).map(|t| t.as_secs_f64());
        let (actual, wanted) = (secs(to.actual_ts), secs(to.required_ts));
        match (actual, wanted) {
            (Some(actual), Some(wanted)) => {
                self.skip = ((wanted - actual).max(0.0) * rate).round() as usize;
                Ok(wanted)
            }
            _ => {
                self.skip = 0;
                Ok(seconds.max(0.0))
            }
        }
    }
}

/// Upstream's conversion, unchanged.
fn convert_audio(decoded: GenericAudioBufferRef<'_>, output: &mut [Vec<f64>], start_offset: usize, frames: usize) {
    macro_rules! convert_chan {
        ($v:ident, $convert:expr) => {{
            for (ch, output) in output.iter_mut().enumerate() {
                if let Some(plane) = $v.plane(ch) {
                    output.extend(plane.iter().skip(start_offset).take(frames).map($convert));
                }
            }
        }};
    }
    // upstream's i24_saturating / u24_saturating: decoded 24-bit values are already in range
    let i24 = |s: &S24| (s.0.clamp(-8_388_608, 8_388_607) as f64) / 8_388_608.0;
    let u24 = |s: &U24| (s.0.min(16_777_215) as f64 - 8_388_608.0) / 8_388_608.0;

    match decoded {
        GenericAudioBufferRef::U8(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::U16(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::U24(v) => convert_chan!(v, u24),
        GenericAudioBufferRef::U32(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::S8(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::S16(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::S24(v) => convert_chan!(v, i24),
        GenericAudioBufferRef::S32(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::F32(v) => convert_chan!(v, |&s| s.sample_into()),
        GenericAudioBufferRef::F64(v) => convert_chan!(v, |&s| s),
    }
}

fn codec_name(id: symphonia::core::codecs::audio::AudioCodecId) -> &'static str {
    match id {
        CODEC_ID_FLAC => "FLAC",
        CODEC_ID_ALAC => "ALAC",
        CODEC_ID_AAC => "AAC",
        CODEC_ID_MP3 | CODEC_ID_MP2 | CODEC_ID_MP1 => "MP3",
        CODEC_ID_VORBIS => "Vorbis",
        CODEC_ID_ADPCM_MS | CODEC_ID_ADPCM_IMA_WAV | CODEC_ID_ADPCM_IMA_QT | CODEC_ID_ADPCM_G722 => "ADPCM",
        _ if is_pcm(id) => "PCM",
        _ => "Unknown",
    }
}

fn is_pcm(id: symphonia::core::codecs::audio::AudioCodecId) -> bool {
    pcm_format(id).is_some()
}

fn pcm_format(id: symphonia::core::codecs::audio::AudioCodecId) -> Option<SampleFormat> {
    Some(match id {
        CODEC_ID_PCM_U8 | CODEC_ID_PCM_U8_PLANAR => SampleFormat::Unsigned8,
        CODEC_ID_PCM_U16LE | CODEC_ID_PCM_U16BE | CODEC_ID_PCM_U16LE_PLANAR | CODEC_ID_PCM_U16BE_PLANAR => SampleFormat::Unsigned16,
        CODEC_ID_PCM_U24LE | CODEC_ID_PCM_U24BE | CODEC_ID_PCM_U24LE_PLANAR | CODEC_ID_PCM_U24BE_PLANAR => SampleFormat::Unsigned24,
        CODEC_ID_PCM_U32LE | CODEC_ID_PCM_U32BE | CODEC_ID_PCM_U32LE_PLANAR | CODEC_ID_PCM_U32BE_PLANAR => SampleFormat::Unsigned32,
        CODEC_ID_PCM_S8 | CODEC_ID_PCM_S8_PLANAR => SampleFormat::Signed8,
        CODEC_ID_PCM_S16LE | CODEC_ID_PCM_S16BE | CODEC_ID_PCM_S16LE_PLANAR | CODEC_ID_PCM_S16BE_PLANAR => SampleFormat::Signed16,
        CODEC_ID_PCM_S24LE | CODEC_ID_PCM_S24BE | CODEC_ID_PCM_S24LE_PLANAR | CODEC_ID_PCM_S24BE_PLANAR => SampleFormat::Signed24,
        CODEC_ID_PCM_S32LE | CODEC_ID_PCM_S32BE | CODEC_ID_PCM_S32LE_PLANAR | CODEC_ID_PCM_S32BE_PLANAR => SampleFormat::Signed32,
        CODEC_ID_PCM_F32LE | CODEC_ID_PCM_F32BE | CODEC_ID_PCM_F32LE_PLANAR | CODEC_ID_PCM_F32BE_PLANAR => SampleFormat::Float32,
        CODEC_ID_PCM_F64LE | CODEC_ID_PCM_F64BE | CODEC_ID_PCM_F64LE_PLANAR | CODEC_ID_PCM_F64BE_PLANAR => SampleFormat::Float64,
        _ => return None,
    })
}

/// Upstream's order: the declared sample format, then what a PCM codec says, then the bits per sample.
fn sample_format(
    declared: Option<symphonia::core::audio::sample::SampleFormat>,
    codec: symphonia::core::codecs::audio::AudioCodecId,
    bits: Option<u32>,
) -> Option<SampleFormat> {
    use symphonia::core::audio::sample::SampleFormat as S;
    if let Some(f) = declared {
        return Some(match f {
            S::U8 => SampleFormat::Unsigned8,
            S::U16 => SampleFormat::Unsigned16,
            S::U24 => SampleFormat::Unsigned24,
            S::U32 => SampleFormat::Unsigned32,
            S::S8 => SampleFormat::Signed8,
            S::S16 => SampleFormat::Signed16,
            S::S24 => SampleFormat::Signed24,
            S::S32 => SampleFormat::Signed32,
            S::F32 => SampleFormat::Float32,
            S::F64 => SampleFormat::Float64,
        });
    }
    pcm_format(codec).or(match bits {
        Some(8) => Some(SampleFormat::Unsigned8),
        Some(16) => Some(SampleFormat::Signed16),
        Some(24) => Some(SampleFormat::Signed24),
        Some(32) => Some(SampleFormat::Signed32),
        Some(64) => Some(SampleFormat::Float64),
        _ => None,
    })
}
