//! E-AC-3 JOC (Atmos) to stereo with OpenJOC (https://github.com/chyinan/OpenJOC), one access unit at a time. The web
//! version runs the same decoder as WebAssembly (`shared/openjoc.ts`).

use openjoc_api::{
    BinauralConfig, BinauralLfePolicy, BuiltinHrtf, DialnormMode, DownmixPolicy, DrcPolicy, OpenJocConfig, OpenJocPacket,
    OpenJocSession, OpenJocStatus, RenderMode, SofaLoadLimits, ValidationProfile,
};

use crate::spatial;
use crate::types::CoreError;

fn decode_error(e: impl std::fmt::Display) -> CoreError {
    CoreError::Decode(e.to_string().chars().take(256).collect())
}

pub struct Decoder {
    session: OpenJocSession,
    sample_rate: u32,
}

impl Decoder {
    /// `mode`: a spatial mode ("stereo", "binaural-ku100", ...). `hrtf`: the head model's bytes; None for stereo and for the
    /// heads inside the library.
    pub fn new(mode: &str, hrtf: Option<&[u8]>) -> Result<Self, CoreError> {
        if !spatial::is_render(mode) {
            return Err(CoreError::Invalid(format!("Unknown spatial mode \"{mode}\".")));
        }
        let layout = if spatial::is_wide(mode) { "9.1.6" } else { "7.1.4" };
        let mut config = OpenJocConfig {
            render_mode: RenderMode::Stereo,
            speaker_layout: "2.0".into(),
            downmix: DownmixPolicy::Auto,
            drc: DrcPolicy::Line,
            dialnorm: DialnormMode::Default,
            validation_profile: ValidationProfile::Auto,
            ..OpenJocConfig::default()
        };
        let Some(id) = spatial::hrtf_of(mode) else {
            return Ok(Self::of(OpenJocSession::new(config).map_err(decode_error)?));
        };
        let bundled = spatial::bundled(id);
        let Some(bytes) = hrtf.or(bundled.as_deref()) else {
            return Err(CoreError::Invalid("The head model is not downloaded.".into()));
        };
        if !spatial::hrtf_valid(id, bytes) {
            return Err(CoreError::Invalid("The head model file is not the expected one.".into()));
        }
        config.render_mode = RenderMode::Binaural;
        config.speaker_layout = layout.into();
        let builtin = match id {
            "ku100" => Some(BuiltinHrtf::SadieD1Ku100),
            "kemar" => Some(BuiltinHrtf::SadieD2Kemar),
            _ => None,
        };
        let session = match builtin {
            Some(head) => {
                config.binaural = Some(BinauralConfig::builtin(head, layout));
                OpenJocSession::new_with_hrtf_asset(config, bytes)
            }
            None => {
                config.binaural = Some(BinauralConfig::from_sofa_bytes(bytes.to_vec(), layout, BinauralLfePolicy::Exclude));
                OpenJocSession::new_with_sofa_load_limits(config, SofaLoadLimits::default())
            }
        };
        Ok(Self::of(session.map_err(decode_error)?))
    }

    fn of(session: OpenJocSession) -> Self {
        Decoder { session, sample_rate: 0 }
    }

    fn collect(&mut self, out: &mut Vec<f32>) -> Result<(), CoreError> {
        while let Some(frame) = self.session.receive_frame() {
            if frame.channel_count != 2 {
                return Err(decode_error(format!("{} channels instead of 2", frame.channel_count)));
            }
            self.sample_rate = frame.sample_rate;
            out.extend_from_slice(&frame.interleaved_f32);
        }
        Ok(())
    }

    /// One access unit (an MP4 sample of an "ec-3" track). Gives interleaved stereo, which may be nothing yet.
    pub fn decode(&mut self, access_unit: &[u8]) -> Result<Vec<f32>, CoreError> {
        let mut out = Vec::new();
        self.collect(&mut out)?;
        let packet = OpenJocPacket { data: access_unit, pts_samples: None, discontinuity: false, preroll: false };
        let status = self.session.push_packet(packet).map_err(decode_error)?;
        if status == OpenJocStatus::OutputPending {
            return Err(decode_error("output was not taken"));
        }
        self.collect(&mut out)?;
        Ok(out)
    }

    /// The tail after the last access unit.
    pub fn drain(&mut self) -> Result<Vec<f32>, CoreError> {
        let mut out = Vec::new();
        self.collect(&mut out)?;
        self.session.drain().map_err(decode_error)?;
        self.collect(&mut out)?;
        Ok(out)
    }

    /// Before feeding from another position.
    pub fn reset(&mut self) {
        self.session.reset();
    }

    /// 0 before the first output.
    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn latency_frames(&self) -> u32 {
        self.session.latency_samples() as u32
    }
}

/// The access units of a raw E-AC-3 stream (frames back to back), as byte ranges. For players that read an elementary stream
/// rather than MP4 samples.
pub fn access_units(stream: &[u8]) -> Result<Vec<std::ops::Range<usize>>, CoreError> {
    let traces = openjoc_api::trace_access_units(stream, None).map_err(decode_error)?;
    let mut at = 0;
    Ok(traces
        .iter()
        .map(|t| {
            let range = at..at + t.byte_length;
            at = range.end;
            range
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode_all(mode: &str, stream: &[u8]) -> (Vec<f32>, u32) {
        let mut d = Decoder::new(mode, None).unwrap();
        let mut out = Vec::new();
        for u in access_units(stream).unwrap() {
            out.extend(d.decode(&stream[u]).unwrap());
        }
        out.extend(d.drain().unwrap());
        (out, d.sample_rate())
    }

    const SHORT: &[u8] = include_bytes!("../../shared/fixtures/openjoc/joc.ec3");
    const LONG: &[u8] = include_bytes!("../../shared/fixtures/openjoc/joc.lifecycle.ec3");

    /// The RMS of the left channel.
    fn rms(out: &[f32]) -> f64 {
        (out.iter().step_by(2).map(|v| f64::from(*v).powi(2)).sum::<f64>() / (out.len() / 2) as f64).sqrt()
    }

    /// The check values are what the web version's decoder (vendor/openjoc/openjoc.wasm) gives for the same files.
    #[test]
    fn stereo_is_what_the_web_version_decodes() {
        for (stream, frames, level) in [(SHORT, 1568, 0.3272905450389095), (LONG, 196640, 0.0002165562521439384)] {
            let (out, rate) = decode_all("stereo", stream);
            assert_eq!((rate, out.len() / 2), (48000, frames));
            assert!((rms(&out) / level - 1.0).abs() < 1e-3, "{}", rms(&out));
        }
    }

    #[test]
    fn the_dreepy_head_decodes_the_fixture() {
        for mode in ["binaural-dreepy", "binaural-dreepy+916"] {
            let (out, rate) = decode_all(mode, LONG);
            assert_eq!(rate, 48000, "{mode}");
            assert!(out.len() / 2 >= 196640, "{mode}: {}", out.len() / 2);
            assert!(out.iter().all(|v| v.is_finite()) && out.iter().any(|v| *v != 0.0), "{mode}");
        }
    }

    #[test]
    fn reset_gives_the_same_again() {
        let mut d = Decoder::new("stereo", None).unwrap();
        let units = access_units(SHORT).unwrap();
        let run = |d: &mut Decoder| units.iter().flat_map(|u| d.decode(&SHORT[u.clone()]).unwrap()).collect::<Vec<_>>();
        let first = run(&mut d);
        d.drain().unwrap();
        d.reset();
        assert_eq!(run(&mut d), first);
    }

    #[test]
    fn what_cannot_be_is_refused() {
        assert!(Decoder::new("surround", None).is_err());
        assert!(Decoder::new("binaural-ku100", None).is_err());
        assert!(Decoder::new("binaural-ku100", Some(b"no")).is_err());
        let mut d = Decoder::new("stereo", None).unwrap();
        assert!(d.decode(&[0u8; 100]).is_err());
    }
}
