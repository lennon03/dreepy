//! E-AC-3 JOC (Atmos) in MP4 files: upstream's Symphonia takes the file apart, OpenJOC (through dreepy-core) decodes it to
//! stereo, for headphones or speakers as Dreepy's settings say. Files without an E-AC-3 track are refused here, so the next
//! provider opens them.

use std::{ffi::OsStr, fs::File, io::Seek, path::Path};

use dreepy_core::atmos::Decoder;
use symphonia::core::{
    codecs::{CodecParameters, audio::well_known::CODEC_ID_EAC3},
    formats::{FormatOptions, FormatReader, SeekMode, SeekTo, probe::Hint},
    io::MediaSourceStream,
    meta::MetadataOptions,
    units::{Time, Timestamp},
};

use crate::{
    devices::{
        channels::{ChannelLayout, ChannelPosition},
        format::{ChannelSpec, SampleFormat},
    },
    media::{
        builtin::lofty::LoftyProvider,
        errors::{
            ChannelRetrievalError, FrameDurationError, MetadataError, OpenError, PlaybackReadError,
            PlaybackStartError, SeekError, TrackDurationError,
        },
        metadata::Metadata,
        pipeline::{AudioBlock, AudioBlockError, AudioDiscontinuity, DecodeResult},
        traits::{MediaProvider, MediaProviderFeatures, MediaStream},
    },
};

use super::{head, state};

/// OpenJOC decodes at 48 kHz.
const RATE: u32 = 48_000;
/// Frames of one E-AC-3 access unit.
const UNIT_FRAMES: u64 = 1536;

struct Track {
    format: Box<dyn FormatReader>,
    id: u32,
    duration_ms: Option<u64>,
}

/// The E-AC-3 track of an MP4 file, if it has one.
fn eac3_track(file: File) -> Option<Track> {
    let source = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    hint.with_extension("m4a");
    let format = symphonia::default::get_probe()
        .probe(
            &hint,
            source,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .ok()?;
    let (id, duration_ms) = format.tracks().iter().find_map(|t| {
        let Some(CodecParameters::Audio(audio)) = &t.codec_params else {
            return None;
        };
        if audio.codec != CODEC_ID_EAC3 {
            return None;
        }
        // as upstream's Symphonia provider works it out
        let ms = t
            .num_frames
            .zip(t.time_base)
            .and_then(|(n, tb)| tb.calc_time(Timestamp::new(i64::try_from(n).ok()?)))
            .map(|time| (time.as_secs_f64() * 1000.0) as u64);
        Some((t.id, ms))
    })?;
    Some(Track {
        format,
        id,
        duration_ms,
    })
}

fn is_mp4(ext: Option<&str>) -> bool {
    ext.is_some_and(|e| e.eq_ignore_ascii_case("m4a") || e.eq_ignore_ascii_case("mp4"))
}

pub fn is_atmos(path: &Path) -> bool {
    is_mp4(path.extension().and_then(OsStr::to_str))
        && File::open(path).ok().and_then(eac3_track).is_some()
}

/// Gives an Atmos song's access units to `unit`, in order, until it says stop. False (and nothing given) when the file is
/// not an Atmos one: the 3D view reads it as plain sound.
pub fn for_access_units(path: &Path, mut unit: impl FnMut(&[u8]) -> bool) -> bool {
    if !is_mp4(path.extension().and_then(OsStr::to_str)) {
        return false;
    }
    let Some(mut track) = File::open(path).ok().and_then(eac3_track) else {
        return false;
    };
    while let Ok(Some(packet)) = track.format.next_packet() {
        if packet.track_id == track.id && !unit(&packet.data) {
            break;
        }
    }
    true
}

pub struct AtmosProvider;

impl MediaProvider for AtmosProvider {
    fn open(&self, file: File, ext: Option<&OsStr>) -> Result<Box<dyn MediaStream>, OpenError> {
        let io = |e: std::io::Error| OpenError::Io(e.kind());
        // Clones of a file share one position, and the reader buffers what it has read: each use gets the file to itself,
        // from the start, and the demuxer is opened last.
        let clone = |file: &File| -> std::io::Result<File> {
            let mut clone = file.try_clone()?;
            clone.rewind()?;
            Ok(clone)
        };
        eac3_track(clone(&file).map_err(io)?).ok_or(OpenError::UnsupportedFormat)?;
        // tags and cover as upstream reads them
        let mut tags = LoftyProvider.open(clone(&file).map_err(io)?, ext).ok();
        let metadata = tags.as_mut().and_then(|t| t.read_metadata().ok());
        let image = tags.as_mut().and_then(|t| t.read_image().ok().flatten());
        let track = eac3_track(clone(&file).map_err(io)?).ok_or(OpenError::UnsupportedFormat)?;
        Ok(Box::new(AtmosStream {
            file,
            track,
            metadata: metadata.unwrap_or_default(),
            image,
            decoder: None,
            generation: 0,
            pending: Vec::new(),
            finishing: false,
            position_frames: 0,
            skip_frames: 0,
            drained: false,
            looping: false,
            discontinuity: false,
            metadata_pending: true,
        }))
    }

    fn supported_extensions(&self) -> &[&str] {
        &["m4a", "mp4"]
    }

    fn supported_features(&self) -> MediaProviderFeatures {
        MediaProviderFeatures::PROVIDES_DECODER
    }

    fn name(&self) -> &str {
        "Dreepy Atmos (OpenJOC)"
    }
}

struct AtmosStream {
    file: File,
    track: Track,
    metadata: Metadata,
    image: Option<Box<[u8]>>,
    decoder: Option<Decoder>,
    /// `state::spatial_generation` the decoder was made at.
    generation: usize,
    /// Decoded interleaved stereo not handed out yet.
    pending: Vec<f32>,
    position_frames: u64,
    /// A tracked decoder has been given the end of the file and is giving its tail.
    finishing: bool,
    /// Frames to drop after a seek, which lands on an access unit at or before the wanted time.
    skip_frames: u64,
    drained: bool,
    looping: bool,
    discontinuity: bool,
    metadata_pending: bool,
}

fn fatal(e: impl std::fmt::Display) -> PlaybackReadError {
    PlaybackReadError::DecodeFatal(e.to_string())
}

/// `AudioBlockError` has no `Display`.
fn block(e: AudioBlockError) -> PlaybackReadError {
    PlaybackReadError::DecodeFatal(format!("{e:?}"))
}

/// A decoder for the render Dreepy's settings say now; with a listener that turns while the head is tracked.
fn decoder() -> Result<Decoder, String> {
    let (mode, hrtf) = state::atmos_config();
    if head::tracking() && mode != "stereo" {
        match Decoder::new_tracked(&mode, hrtf.as_deref()) {
            Ok(tracked) => return Ok(tracked),
            Err(e) => tracing::warn!("Dreepy's head tracking: {e}"),
        }
    }
    Decoder::new(&mode, hrtf.as_deref()).map_err(|e| e.to_string())
}

impl AtmosStream {
    /// Takes over a render chosen while the song plays. A head that cannot be used leaves the old one.
    fn follow_render(&mut self) {
        let generation = state::spatial_generation();
        if generation != self.generation {
            self.generation = generation;
            self.finishing = false;
            match decoder() {
                Ok(new) => self.decoder = Some(new),
                Err(e) => tracing::warn!("Dreepy's Atmos render: {e}"),
            }
        }
    }

    /// Drops what lies before the place a seek asked for.
    fn skip(&mut self) {
        let drop = (self.skip_frames as usize).min(self.pending.len() / 2);
        if drop > 0 {
            self.pending.drain(..drop * 2);
            self.skip_frames -= drop as u64;
        }
    }

    /// Decodes until there is something to hand out, or the file ends.
    fn fill(&mut self) -> Result<(), PlaybackReadError> {
        while self.pending.is_empty() && !self.drained {
            let decoder = self
                .decoder
                .as_mut()
                .ok_or(PlaybackReadError::NeverStarted)?;
            // a tracked render is taken a few ms at a time, at the head's orientation then
            if decoder.tracked() {
                decoder.set_orientation(head::pose());
                self.pending = decoder.pull().map_err(fatal)?;
                if self.pending.is_empty() {
                    if self.finishing {
                        self.drained = true;
                    } else {
                        match self.track.format.next_packet() {
                            Ok(Some(packet)) if packet.track_id == self.track.id => {
                                decoder.push(&packet.data).map_err(fatal)?;
                            }
                            Ok(Some(_)) => {}
                            Ok(None) => {
                                decoder.finish().map_err(fatal)?;
                                self.finishing = true;
                            }
                            Err(e) => return Err(fatal(e)),
                        }
                    }
                }
                self.skip();
                continue;
            }
            match self.track.format.next_packet() {
                Ok(Some(packet)) => {
                    if packet.track_id == self.track.id {
                        self.pending = decoder.decode(&packet.data).map_err(fatal)?;
                    }
                }
                Ok(None) => {
                    self.pending = decoder.drain().map_err(fatal)?;
                    self.drained = true;
                }
                Err(e) => return Err(fatal(e)),
            }
            self.skip();
        }
        Ok(())
    }

    fn seek_to(&mut self, time: f64) -> Result<(), SeekError> {
        let time = if time.is_finite() { time.max(0.0) } else { 0.0 };
        // Symphonia's MP4 reader cannot be sought once it has run off the end: open the file again
        if self.drained {
            let mut file = self
                .file
                .try_clone()
                .map_err(|e| SeekError::Unknown(e.to_string()))?;
            file.rewind()
                .map_err(|e| SeekError::Unknown(e.to_string()))?;
            self.track =
                eac3_track(file).ok_or_else(|| SeekError::Unknown("the file changed".into()))?;
        }
        let to = SeekTo::Time {
            time: Time::try_from_secs_f64(time)
                .ok_or_else(|| SeekError::Unknown("no such time".into()))?,
            track_id: Some(self.track.id),
        };
        let seeked = self
            .track
            .format
            .seek(SeekMode::Accurate, to)
            .map_err(|e| SeekError::Unknown(e.to_string()))?;
        if let Some(decoder) = &mut self.decoder {
            decoder.reset();
        }
        // the demuxer's timestamps of an MP4 audio track count samples
        let behind = seeked
            .required_ts
            .get()
            .saturating_sub(seeked.actual_ts.get());
        self.skip_frames = u64::try_from(behind).unwrap_or(0);
        self.position_frames = (time * f64::from(RATE)) as u64;
        self.pending.clear();
        self.drained = false;
        self.finishing = false;
        self.discontinuity = true;
        Ok(())
    }
}

impl MediaStream for AtmosStream {
    fn close(&mut self) {
        self.decoder = None;
        self.pending.clear();
    }

    fn start_playback(&mut self) -> Result<(), PlaybackStartError> {
        self.generation = state::spatial_generation();
        self.decoder = Some(decoder().map_err(PlaybackStartError::MediaError)?);
        Ok(())
    }

    fn stop_playback(&mut self) {
        self.decoder = None;
    }

    fn seek(&mut self, time: f64) -> Result<(), SeekError> {
        if self.decoder.is_none() {
            return Err(SeekError::InvalidState);
        }
        self.seek_to(time)
    }

    fn frame_duration(&self) -> Result<u64, FrameDurationError> {
        match self.decoder {
            Some(_) => Ok(UNIT_FRAMES),
            None => Err(FrameDurationError::NeverStarted),
        }
    }

    fn read_metadata(&mut self) -> Result<Metadata, MetadataError> {
        self.metadata_pending = false;
        Ok(self.metadata.clone())
    }

    fn metadata_updated(&self) -> bool {
        self.metadata_pending
    }

    fn read_image(&mut self) -> Result<Option<Box<[u8]>>, MetadataError> {
        Ok(self.image.clone())
    }

    fn duration_ms(&self) -> Result<u64, TrackDurationError> {
        self.track
            .duration_ms
            .filter(|_| self.decoder.is_some())
            .ok_or(TrackDurationError::NeverStarted)
    }

    fn position_ms(&self) -> Result<u64, TrackDurationError> {
        match self.decoder {
            Some(_) => Ok(self.position_frames * 1000 / u64::from(RATE)),
            None => Err(TrackDurationError::NeverStarted),
        }
    }

    fn channels(&self) -> Result<ChannelSpec, ChannelRetrievalError> {
        Ok(ChannelSpec::Layout(ChannelLayout::Positioned(
            ChannelPosition::FRONT_LEFT | ChannelPosition::FRONT_RIGHT,
        )))
    }

    fn sample_format(&self) -> Result<SampleFormat, ChannelRetrievalError> {
        Ok(SampleFormat::Float32)
    }

    fn sample_rate(&self) -> Result<u32, ChannelRetrievalError> {
        Ok(RATE)
    }

    fn decode_into(&mut self, output: &mut AudioBlock) -> Result<DecodeResult, PlaybackReadError> {
        if self.decoder.is_none() {
            return Err(PlaybackReadError::NeverStarted);
        }
        output.clear();
        self.follow_render();
        self.fill()?;
        if self.pending.is_empty() && self.looping && self.seek_to(0.0).is_ok() {
            self.fill()?;
        }
        if self.pending.is_empty() {
            return Ok(DecodeResult::Eof);
        }
        let position = self.position_frames * 1000 / u64::from(RATE);
        let discontinuity =
            std::mem::take(&mut self.discontinuity).then_some(AudioDiscontinuity::Loop);
        output
            .begin(RATE, Some(position), discontinuity)
            .map_err(block)?;
        let frames = (self.pending.len() / 2).min(output.remaining());
        let planes: Vec<Vec<f64>> = (0..2)
            .map(|c| {
                self.pending[..frames * 2]
                    .iter()
                    .skip(c)
                    .step_by(2)
                    .map(|v| f64::from(*v))
                    .collect()
            })
            .collect();
        output.append_planar(&planes, 0, frames).map_err(block)?;
        self.pending.drain(..frames * 2);
        self.position_frames += frames as u64;
        Ok(DecodeResult::Decoded)
    }

    fn set_looping(&mut self, enabled: bool) {
        self.looping = enabled;
    }
}
