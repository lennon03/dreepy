//! A compressed copy: the song decoded, resampled to 48 kHz and written as Ogg Opus, with its tags, cover, lyrics,
//! ReplayGain, measured loudness and the fingerprint of the original.

use std::{
    fs::File,
    io::{BufWriter, Write},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

use anyhow::{Context as _, anyhow, bail};
use audioadapter_buffers::direct::InterleavedSlice;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use dreepy_core::loudness::Meter;
use lofty::{
    config::ParseOptions,
    file::{AudioFile, TaggedFileExt},
    flac::FlacFile,
    ogg::OggPictureStorage,
    picture::{Picture, PictureInformation},
    tag::{ItemKey, ItemValue, TagType},
};
use rubato::{Fft, FixedSync, Indexing, Resampler};
use symphonia::core::{
    codecs::audio::AudioDecoderOptions,
    errors::Error,
    formats::{FormatOptions, TrackType, probe::Hint},
    io::MediaSourceStream,
    meta::MetadataOptions,
};

use crate::{paths::extension, probe::COPY_TAG};

/// Opus works at 48 kHz.
const RATE: u32 = 48_000;
/// 20 ms.
const FRAME: usize = 960;
pub const MIN_KBPS: u32 = 64;
pub const MAX_KBPS: u32 = 510;
pub const DEFAULT_KBPS: u32 = 320;

/// Encodes `source` (named like `name`) into `out`. `print` is the original's fingerprint. Mono and stereo only.
pub fn encode(
    source: &Path,
    name: &str,
    out: &Path,
    kbps: u32,
    print: &str,
    cancel: &AtomicBool,
) -> anyhow::Result<()> {
    let mut comments = tags(source, name);
    let audio = transcode(source, name, kbps.clamp(MIN_KBPS, MAX_KBPS), cancel)?;
    if let Some(lufs) = audio.lufs {
        comments.push(("DREEPY_LOUDNESS_LUFS".into(), format!("{lufs:.2}")));
    }
    if let Some(peak) = audio.peak_db {
        comments.push(("DREEPY_PEAK_DB".into(), format!("{peak:.2}")));
    }
    comments.push((COPY_TAG.into(), print.into()));
    let file = File::options()
        .write(true)
        .create(true)
        .truncate(true)
        .open(out)?;
    let mut ogg = Ogg::new(BufWriter::new(file), print);
    ogg.header(&head(&audio), true)?;
    ogg.header(&comment_packet(&comments), false)?;
    ogg.audio(&audio)?;
    ogg.out.flush()?;
    Ok(())
}

// ---------- tags ----------

/// The comments of the original that a copy carries.
fn tags(source: &Path, name: &str) -> Vec<(String, String)> {
    // tags that cannot be read do not stop the copy
    read_tags(source, name).unwrap_or_default()
}

fn read_tags(source: &Path, name: &str) -> Option<Vec<(String, String)>> {
    let mut out = Vec::new();
    let options = ParseOptions::new().read_properties(false);
    if extension(name) == "flac" {
        // as they are: nothing is lost in a translation
        let flac = FlacFile::read_from(&mut File::open(source).ok()?, options).ok()?;
        let mut pictures: Vec<&(Picture, PictureInformation)> = flac.pictures().iter().collect();
        if let Some(vorbis) = flac.vorbis_comments() {
            out.extend(vorbis.items().map(|(k, v)| (k.to_string(), v.to_string())));
            pictures.extend(vorbis.pictures());
        }
        for (picture, info) in pictures {
            out.push(block(picture, *info));
        }
    } else {
        let file = lofty::probe::Probe::open(source)
            .ok()?
            .options(options)
            .guess_file_type()
            .ok()?
            .read()
            .ok()?;
        // the first tag says it, a second one (ID3 beside RIFF INFO) fills what it does not have
        let primary = file.primary_tag_type();
        let mut all: Vec<_> = file.tags().iter().collect();
        all.sort_by_key(|t| t.tag_type() != primary);
        let mut done: Vec<String> = Vec::new();
        let mut pictured = false;
        for tag in all {
            let mut here = Vec::new();
            for item in tag.items() {
                let key = match item.key() {
                    ItemKey::UnsyncLyrics => Some("LYRICS"),
                    k => k.map_key(TagType::VorbisComments),
                };
                if let (Some(key), ItemValue::Text(value) | ItemValue::Locator(value)) =
                    (key, item.value())
                    && !done.iter().any(|d| d == key)
                {
                    out.push((key.to_string(), value.clone()));
                    here.push(key.to_string());
                }
            }
            done.extend(here);
            if !pictured {
                for picture in tag.pictures() {
                    let info = PictureInformation::from_picture(picture).unwrap_or_default();
                    out.push(block(picture, info));
                    pictured = true;
                }
            }
        }
    }
    // ours are written anew
    out.retain(|(k, _)| !k.to_ascii_uppercase().starts_with("DREEPY_"));
    let has = |name: &str, list: &[(String, String)]| {
        list.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
    };
    if !has("LYRICS", &out)
        && let Some((_, text)) = out
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("UNSYNCEDLYRICS"))
            .cloned()
    {
        out.push(("LYRICS".into(), text));
    }
    Some(out)
}

fn block(picture: &Picture, info: PictureInformation) -> (String, String) {
    (
        "METADATA_BLOCK_PICTURE".into(),
        STANDARD.encode(picture.as_flac_bytes(info, false)),
    )
}

// ---------- audio ----------

struct Audio {
    channels: usize,
    source_rate: u32,
    preskip: usize,
    /// Samples per channel of the song, at 48 kHz.
    samples: u64,
    packets: Vec<Vec<u8>>,
    lufs: Option<f64>,
    peak_db: Option<f64>,
}

fn transcode(source: &Path, name: &str, kbps: u32, cancel: &AtomicBool) -> anyhow::Result<Audio> {
    let stream = MediaSourceStream::new(Box::new(File::open(source)?), Default::default());
    let mut hint = Hint::new();
    hint.with_extension(&extension(name));
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            stream,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| anyhow!("this file cannot be read: {e}"))?;
    let track = format
        .first_track_known_codec(TrackType::Audio)
        .context("no audio in the file")?;
    let id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .context("no audio in the file")?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(|e| anyhow!("no decoder: {e}"))?;

    let mut sink: Option<Sink> = None;
    let mut samples: Vec<f32> = Vec::new();
    loop {
        if cancel.load(Ordering::Relaxed) {
            bail!("cancelled");
        }
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(e) => bail!("the file is damaged: {e}"),
        };
        if packet.track_id != id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            // a damaged packet would make a copy with a hole in it
            Err(Error::DecodeError(e)) => bail!("the file is damaged: {e}"),
            Err(e) => bail!("could not decode: {e}"),
        };
        let rate = decoded.spec().rate();
        let channels = decoded.spec().channels().count();
        if decoded.frames() == 0 {
            continue;
        }
        let sink = match &mut sink {
            Some(sink) => {
                if sink.source_rate != rate || sink.channels != channels {
                    bail!("the file changes its format half way");
                }
                sink
            }
            none => none.insert(Sink::new(rate, channels, kbps)?),
        };
        decoded.copy_to_vec_interleaved(&mut samples);
        sink.push(&samples)?;
    }
    sink.context("the file holds no sound")?.finish()
}

/// Takes the decoded song, measures it, brings it to 48 kHz and encodes it.
struct Sink {
    channels: usize,
    source_rate: u32,
    meter: Meter,
    /// Frames taken in.
    taken: u64,
    resampler: Option<Resample>,
    encoder: Encoder,
    /// Interleaved 48 kHz samples that do not make a packet yet.
    waiting: Vec<f32>,
    out: u64,
    packets: Vec<Vec<u8>>,
}

struct Resample {
    inner: Fft<f32>,
    input: Vec<f32>,
    output: Vec<f32>,
    /// Output frames still to drop: the resampler's delay.
    delay: usize,
}

impl Sink {
    fn new(source_rate: u32, channels: usize, kbps: u32) -> anyhow::Result<Self> {
        if !(1..=2).contains(&channels) {
            bail!("more than two channels");
        }
        if !(1_000..=768_000).contains(&source_rate) {
            bail!("an unusable sample rate");
        }
        let resampler = if source_rate == RATE {
            None
        } else {
            let inner = Fft::<f32>::new(
                source_rate as usize,
                RATE as usize,
                1024,
                channels,
                FixedSync::Input,
            )?;
            Some(Resample {
                output: vec![0.0; inner.output_frames_max() * channels],
                delay: inner.output_delay(),
                input: Vec::new(),
                inner,
            })
        };
        Ok(Sink {
            channels,
            source_rate,
            meter: Meter::new(source_rate, channels as u32),
            taken: 0,
            resampler,
            encoder: Encoder::new(channels, kbps)?,
            waiting: Vec::new(),
            out: 0,
            packets: Vec::new(),
        })
    }

    /// The song's length at 48 kHz, as far as it has come.
    fn expected(&self) -> u64 {
        (self.taken * u64::from(RATE)).div_ceil(u64::from(self.source_rate))
    }

    fn push(&mut self, samples: &[f32]) -> anyhow::Result<()> {
        self.meter.push_interleaved(samples);
        self.taken += (samples.len() / self.channels) as u64;
        match &mut self.resampler {
            None => {
                self.out += (samples.len() / self.channels) as u64;
                self.waiting.extend_from_slice(samples);
            }
            Some(r) => {
                r.input.extend_from_slice(samples);
                while r.input.len() / self.channels >= r.inner.input_frames_next() {
                    let used = r.inner.input_frames_next();
                    self.out += r.run(self.channels, None, &mut self.waiting, u64::MAX)?;
                    r.input.drain(..used * self.channels);
                }
            }
        }
        self.encode_waiting()
    }

    fn encode_waiting(&mut self) -> anyhow::Result<()> {
        let step = FRAME * self.channels;
        let mut at = 0;
        while self.waiting.len() - at >= step {
            self.packets
                .push(self.encoder.packet(&self.waiting[at..at + step])?);
            at += step;
        }
        self.waiting.drain(..at);
        Ok(())
    }

    fn finish(mut self) -> anyhow::Result<Audio> {
        let expected = self.expected();
        if let Some(r) = &mut self.resampler {
            // what is left, then silence until everything has come out
            let mut partial = r.input.len() / self.channels;
            let mut empty = 0;
            while self.out < expected {
                let got = r.run(
                    self.channels,
                    Some(partial),
                    &mut self.waiting,
                    expected - self.out,
                )?;
                self.out += got;
                r.input.clear();
                partial = 0;
                empty = if got == 0 { empty + 1 } else { 0 };
                if empty > 64 {
                    bail!("resampling stopped early");
                }
            }
        }
        self.encode_waiting()?;
        // the encoder lags: silence until its last samples are out, in whole packets
        let preskip = self.encoder.lookahead;
        let total = self.out + preskip as u64;
        let step = FRAME * self.channels;
        while (self.packets.len() * FRAME) < total as usize {
            self.waiting.resize(step, 0.0);
            self.packets.push(self.encoder.packet(&self.waiting)?);
            self.waiting.clear();
        }
        let measured = self.meter.finish();
        Ok(Audio {
            channels: self.channels,
            source_rate: self.source_rate,
            preskip,
            samples: self.out,
            packets: self.packets,
            lufs: measured.lufs,
            peak_db: measured.peak_db,
        })
    }
}

impl Resample {
    /// One chunk. Appends at most `room` frames to `to` and gives how many.
    fn run(
        &mut self,
        channels: usize,
        partial: Option<usize>,
        to: &mut Vec<f32>,
        room: u64,
    ) -> anyhow::Result<u64> {
        let need = self.inner.input_frames_next();
        let have = self.input.len() / channels;
        // the adapter wants a whole chunk even when only a part of it is real
        let mut chunk;
        let input: &[f32] = if have >= need {
            &self.input[..need * channels]
        } else {
            chunk = self.input.clone();
            chunk.resize(need * channels, 0.0);
            &chunk
        };
        let frames_out = self.output.len() / channels;
        let input = InterleavedSlice::new(input, channels, need)?;
        let mut output = InterleavedSlice::new_mut(&mut self.output, channels, frames_out)?;
        let indexing = Indexing {
            input_offset: 0,
            output_offset: 0,
            active_channels_mask: None,
            partial_len: partial,
        };
        let (_, got) = self
            .inner
            .process_into_buffer(&input, &mut output, Some(&indexing))?;
        let skip = self.delay.min(got);
        self.delay -= skip;
        let keep = ((got - skip) as u64).min(room) as usize;
        to.extend_from_slice(&self.output[skip * channels..(skip + keep) * channels]);
        Ok(keep as u64)
    }
}

// ---------- libopus ----------

struct Encoder {
    state: *mut opusic_sys::OpusEncoder,
    lookahead: usize,
}

impl Encoder {
    fn new(channels: usize, kbps: u32) -> anyhow::Result<Self> {
        let mut error = 0;
        // SAFETY: valid rate, channel count and application; the error is written to a local.
        let state = unsafe {
            opusic_sys::opus_encoder_create(
                RATE as i32,
                channels as i32,
                opusic_sys::OPUS_APPLICATION_AUDIO,
                &mut error,
            )
        };
        if state.is_null() || error != 0 {
            bail!("could not start the Opus encoder ({error})");
        }
        let mut encoder = Encoder {
            state,
            lookahead: 0,
        };
        let mut lookahead: i32 = 0;
        // SAFETY: `state` is a live encoder, and each request gets the argument it takes.
        let ok = unsafe {
            opusic_sys::opus_encoder_ctl(
                state,
                opusic_sys::OPUS_SET_BITRATE_REQUEST,
                (kbps * 1000) as i32,
            ) == 0
                && opusic_sys::opus_encoder_ctl(
                    state,
                    opusic_sys::OPUS_SET_COMPLEXITY_REQUEST,
                    10i32,
                ) == 0
                && opusic_sys::opus_encoder_ctl(
                    state,
                    opusic_sys::OPUS_GET_LOOKAHEAD_REQUEST,
                    &mut lookahead as *mut i32,
                ) == 0
        };
        if !ok {
            bail!("could not set up the Opus encoder");
        }
        encoder.lookahead = lookahead.max(0) as usize;
        Ok(encoder)
    }

    /// One 20 ms packet of interleaved samples.
    fn packet(&mut self, samples: &[f32]) -> anyhow::Result<Vec<u8>> {
        let mut out = vec![0u8; 4000];
        // SAFETY: `samples` holds FRAME frames of the encoder's channels (the caller's chunk), `out` its whole length.
        let n = unsafe {
            opusic_sys::opus_encode_float(
                self.state,
                samples.as_ptr(),
                FRAME as i32,
                out.as_mut_ptr(),
                out.len() as i32,
            )
        };
        if n <= 0 {
            bail!("the Opus encoder failed ({n})");
        }
        out.truncate(n as usize);
        Ok(out)
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        // SAFETY: created in `new`, destroyed once.
        unsafe { opusic_sys::opus_encoder_destroy(self.state) }
    }
}

// ---------- Ogg (RFC 3533, RFC 7845) ----------

fn head(audio: &Audio) -> Vec<u8> {
    let mut out = b"OpusHead".to_vec();
    out.push(1);
    out.push(audio.channels as u8);
    out.extend((audio.preskip as u16).to_le_bytes());
    out.extend(audio.source_rate.to_le_bytes());
    out.extend(0i16.to_le_bytes()); // output gain
    out.push(0); // mono or stereo
    out
}

fn comment_packet(comments: &[(String, String)]) -> Vec<u8> {
    let vendor = b"Dreepy";
    let mut out = b"OpusTags".to_vec();
    out.extend((vendor.len() as u32).to_le_bytes());
    out.extend(vendor);
    out.extend((comments.len() as u32).to_le_bytes());
    for (key, value) in comments {
        let line = format!("{key}={value}");
        out.extend((line.len() as u32).to_le_bytes());
        out.extend(line.as_bytes());
    }
    out
}

fn crc(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0u32, |mut c, &b| {
        c ^= u32::from(b) << 24;
        for _ in 0..8 {
            c = if c & 0x8000_0000 != 0 {
                (c << 1) ^ 0x04c1_1db7
            } else {
                c << 1
            };
        }
        c
    })
}

const CONTINUED: u8 = 1;
const FIRST: u8 = 2;
const LAST: u8 = 4;

struct Ogg<W> {
    out: W,
    serial: u32,
    sequence: u32,
}

impl<W: Write> Ogg<W> {
    fn new(out: W, print: &str) -> Self {
        let serial = u32::from_str_radix(print.get(..8).unwrap_or("0"), 16).unwrap_or(1);
        Ogg {
            out,
            serial,
            sequence: 0,
        }
    }

    fn page(&mut self, flags: u8, granule: u64, lacing: &[u8], body: &[u8]) -> std::io::Result<()> {
        let mut page = b"OggS\0".to_vec();
        page.push(flags);
        page.extend(granule.to_le_bytes());
        page.extend(self.serial.to_le_bytes());
        page.extend(self.sequence.to_le_bytes());
        page.extend(0u32.to_le_bytes());
        page.push(lacing.len() as u8);
        page.extend(lacing);
        page.extend(body);
        let sum = crc(&page);
        page[22..26].copy_from_slice(&sum.to_le_bytes());
        self.sequence += 1;
        self.out.write_all(&page)
    }

    /// A header packet on pages of its own, over as many as it takes (a cover is large).
    fn header(&mut self, packet: &[u8], first: bool) -> std::io::Result<()> {
        let mut lacing = vec![255u8; packet.len() / 255];
        lacing.push((packet.len() % 255) as u8);
        let mut at = 0;
        let pages = lacing.chunks(255).count();
        for (i, segments) in lacing.chunks(255).enumerate() {
            let len: usize = segments.iter().map(|&s| usize::from(s)).sum();
            let mut flags = if first && i == 0 { FIRST } else { 0 };
            if i > 0 {
                flags |= CONTINUED;
            }
            // no packet ends on a page before the last
            let granule = if i + 1 < pages { u64::MAX } else { 0 };
            self.page(flags, granule, segments, &packet[at..at + len])?;
            at += len;
        }
        Ok(())
    }

    fn audio(&mut self, audio: &Audio) -> std::io::Result<()> {
        let end = audio.preskip as u64 + audio.samples;
        let (mut lacing, mut body) = (Vec::new(), Vec::new());
        for (i, packet) in audio.packets.iter().enumerate() {
            let segments = packet.len() / 255 + 1;
            if lacing.len() + segments > 255 {
                self.page(0, (i * FRAME) as u64, &lacing, &body)?;
                lacing.clear();
                body.clear();
            }
            lacing.extend(std::iter::repeat_n(255u8, segments - 1));
            lacing.push((packet.len() % 255) as u8);
            body.extend_from_slice(packet);
            let last = i + 1 == audio.packets.len();
            // about a second to a page, which keeps seeking quick
            if last || (i + 1) % 50 == 0 {
                let granule = ((i + 1) * FRAME) as u64;
                // the last page says where the song ends: what the padding added is cut off
                let (flags, granule) = if last {
                    (LAST, end)
                } else {
                    (0, granule.min(end))
                };
                self.page(flags, granule, &lacing, &body)?;
                lacing.clear();
                body.clear();
            }
        }
        Ok(())
    }
}
