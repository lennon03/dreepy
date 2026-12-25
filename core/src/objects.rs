//! The objects that keep state: the processing chain, the meters, the loudness lab and the Atmos decoder.
//! PCM crosses UniFFI as bytes: interleaved 32-bit float, little endian (Android: `ByteBuffer.order(LITTLE_ENDIAN)`).

use std::sync::{Arc, Mutex, MutexGuard};

use crate::types::*;
use crate::{dsp, loudness};

/// A lock whose data stays usable after a panic elsewhere.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whole little endian floats; a trailing part of one is dropped.
fn floats(pcm: &[u8]) -> Vec<f32> {
    pcm.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()
}

#[cfg(feature = "atmos")]
fn bytes(pcm: &[f32]) -> Vec<u8> {
    pcm.iter().flat_map(|v| v.to_le_bytes()).collect()
}

/// The sound chain: song gain, loudness lab, fixed EQ, volume groups, clip and cap cut, convolution, volume.
/// Set it from any thread; process on the audio thread. Changes ramp over 30 ms, cuts before boosts.
#[derive(uniffi::Object)]
pub struct Processor {
    shared: Arc<dsp::Shared>,
}

#[uniffi::export]
impl Processor {
    /// `channels`: 1 to 32. Convolution needs 2 (it is skipped otherwise).
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        Arc::new(Processor { shared: dsp::Shared::new(sample_rate, channels) })
    }

    /// Follow a `compute_level` result. The first one after creation or `reset` is taken at once.
    pub fn apply(&self, result: MathResult, options: ApplyOptions) {
        self.shared.apply(&result, options);
    }

    /// Like `apply`, but whole from the next sample on, with the filters' state kept: a song following without a gap.
    pub fn apply_now(&self, result: MathResult, options: ApplyOptions) {
        self.shared.apply_now(&result, options);
    }

    /// The loudness lab's gain and filters (`LabPlayback.tick`), reached over `ramp_sec`; None = off.
    pub fn set_lab(&self, stage: Option<LabStage>, ramp_sec: f64) {
        self.shared.set_lab(stage, ramp_sec);
    }

    /// A room file (BRIR) as a WAV, or None to remove it.
    pub fn set_impulse_response(&self, wav: Option<Vec<u8>>) -> Result<(), CoreError> {
        self.shared.set_impulse_response(wav.as_deref())
    }

    /// Off while the song is already rendered for headphones (Atmos binaural), or while "Hold for original" is held.
    pub fn set_convolution_enabled(&self, on: bool) {
        self.shared.set_convolution_enabled(on);
    }

    /// Clear filter and convolution state (after a seek or a new song at another place).
    pub fn reset(&self) {
        self.shared.reset();
    }

    /// True when processing leaves every sample as it is (for bit-perfect and "Pure" status).
    pub fn is_transparent(&self) -> bool {
        self.shared.is_transparent()
    }

    /// Processes interleaved float32 little endian PCM and returns the result (same length).
    pub fn process(&self, mut pcm: Vec<u8>) -> Vec<u8> {
        let frames = pcm.len() / 4 / self.shared.channels();
        let cells = std::cell::Cell::from_mut(pcm.as_mut_slice()).as_slice_of_cells();
        self.shared.process_frames(
            frames,
            |i| {
                let b = &cells[i * 4..i * 4 + 4];
                f64::from(f32::from_le_bytes([b[0].get(), b[1].get(), b[2].get(), b[3].get()]))
            },
            |i, v| {
                for (cell, byte) in cells[i * 4..i * 4 + 4].iter().zip((v as f32).to_le_bytes()) {
                    cell.set(byte);
                }
            },
        );
        pcm
    }

    /// The handle for the C ABI (`include/dreepy_core.h`), for processing from C++ without copies. Valid while this object
    /// lives; native code that keeps it calls `dreepy_processor_retain` and `_release`.
    pub fn handle(&self) -> u64 {
        Arc::as_ptr(&self.shared) as usize as u64
    }
}

/// Measures a song's integrated loudness and true peak as it is decoded.
#[derive(uniffi::Object)]
pub struct LoudnessMeter {
    meter: Mutex<loudness::Meter>,
}

#[uniffi::export]
impl LoudnessMeter {
    /// Channels in the order L R C LFE Ls Rs ...
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        Arc::new(LoudnessMeter { meter: Mutex::new(loudness::Meter::new(sample_rate, channels)) })
    }

    /// Interleaved float32 little endian, in pieces of any size (whole frames).
    pub fn push(&self, pcm: Vec<u8>) {
        lock(&self.meter).push_interleaved(&floats(&pcm));
    }

    pub fn finish(&self) -> Measured {
        lock(&self.meter).finish()
    }
}

/// The scan-ahead analysis for the loudness lab (experimental).
#[derive(uniffi::Object)]
pub struct LoudnessAnalyzer {
    analyzer: Mutex<loudness::Analyzer>,
}

#[uniffi::export]
impl LoudnessAnalyzer {
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        Arc::new(LoudnessAnalyzer { analyzer: Mutex::new(loudness::Analyzer::new(sample_rate, channels)) })
    }

    pub fn push(&self, pcm: Vec<u8>) {
        lock(&self.analyzer).push_interleaved(&floats(&pcm));
    }

    pub fn finish(&self) -> LoudnessProfile {
        lock(&self.analyzer).finish()
    }
}

/// The loudness lab during playback: follows the position with the plan of the song.
#[derive(uniffi::Object)]
pub struct LabPlayback {
    playback: Mutex<loudness::LabPlayback>,
}

#[uniffi::export]
impl LabPlayback {
    #[uniffi::constructor]
    pub fn new() -> Arc<Self> {
        Arc::new(LabPlayback { playback: Mutex::new(loudness::LabPlayback::new()) })
    }

    /// The profile of the song that plays; None when it is not known.
    pub fn set_profile(&self, profile: Option<LoudnessProfile>) {
        lock(&self.playback).set_profile(profile);
    }

    /// About ten times a second. None while the lab does nothing.
    pub fn tick(&self, at: LabTick) -> Option<LabStage> {
        lock(&self.playback).tick(&at)
    }
}

/// E-AC-3 JOC (Atmos) to stereo, with OpenJOC.
#[cfg(feature = "atmos")]
#[derive(uniffi::Object)]
pub struct AtmosDecoder {
    decoder: Mutex<crate::atmos::Decoder>,
}

#[cfg(feature = "atmos")]
#[uniffi::export]
impl AtmosDecoder {
    /// `mode`: a spatial mode ("stereo", "binaural-ku100", ...). Binaural needs the head model's bytes (`hrtf_assets`).
    #[uniffi::constructor(default(hrtf = None))]
    pub fn new(mode: String, hrtf: Option<Vec<u8>>) -> Result<Arc<Self>, CoreError> {
        let decoder = crate::atmos::Decoder::new(&mode, hrtf.as_deref())?;
        Ok(Arc::new(AtmosDecoder { decoder: Mutex::new(decoder) }))
    }

    /// One access unit (an MP4 sample of an "ec-3" track). Returns interleaved stereo float32 little endian; may be empty.
    pub fn decode(&self, access_unit: Vec<u8>) -> Result<Vec<u8>, CoreError> {
        Ok(bytes(&lock(&self.decoder).decode(&access_unit)?))
    }

    /// The tail after the last access unit.
    pub fn drain(&self) -> Result<Vec<u8>, CoreError> {
        Ok(bytes(&lock(&self.decoder).drain()?))
    }

    /// Before feeding from another position.
    pub fn reset(&self) {
        lock(&self.decoder).reset();
    }

    /// The rate of the decoded sound; 0 before the first output.
    pub fn sample_rate(&self) -> u32 {
        lock(&self.decoder).sample_rate()
    }

    /// Samples the output lags the input by.
    pub fn latency_frames(&self) -> u32 {
        lock(&self.decoder).latency_frames()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{compute_level, default_settings};

    fn pcm(v: &[f32]) -> Vec<u8> {
        v.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    #[test]
    fn the_processor_across_the_binding_takes_bytes() {
        let p = Processor::new(48000, 2);
        let x = pcm(&[0.5; 64]);
        assert_eq!(p.process(x.clone()), x);
        assert!(p.is_transparent());
        let mut s = default_settings(None);
        s.player_volume_db = -20.0;
        let r = compute_level(LevelInput {
            settings: s,
            system_volume_db: 0.0,
            track: None,
            sample_rate: 48000.0,
            silent: false,
            peak_db: None,
            no_cap: false,
            dac_db: None,
            boost_override: None,
        });
        p.reset();
        p.apply(r, ApplyOptions { apply_volume: true, apply_replay_gain: true });
        let out = p.process(x.clone());
        assert_eq!(out.len(), x.len());
        assert_ne!(out, x);
        // the same processor through the C ABI
        let mut floats = [0.5f32; 64];
        p.reset();
        unsafe { crate::capi::dreepy_processor_process_f32(p.handle(), floats.as_mut_ptr(), 32) };
        assert_eq!(pcm(&floats), out);
        // a part of a frame at the end is left as it is
        assert_eq!(p.process(vec![1, 2, 3]), [1, 2, 3]);
    }

    #[test]
    fn a_song_is_measured_from_bytes() {
        let m = LoudnessMeter::new(48000, 1);
        let sine: Vec<f32> = (0..96000).map(|i| (i as f32 * 1000.0 * std::f32::consts::TAU / 48000.0).sin() * 0.1).collect();
        m.push(pcm(&sine));
        let r = m.finish();
        assert!((r.lufs.unwrap() + 23.01).abs() < 0.1, "{r:?}");
        assert!((r.peak_db.unwrap() + 20.0).abs() < 0.1, "{r:?}");
    }
}
