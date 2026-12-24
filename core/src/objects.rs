//! The objects that keep state: the processing chain, the meters, the loudness lab and the Atmos decoder.
//! PCM crosses UniFFI as bytes: interleaved 32-bit float, little endian (Android: `ByteBuffer.order(LITTLE_ENDIAN)`).

use std::sync::Arc;

use crate::types::*;

/// The sound chain: song gain, loudness lab, fixed EQ, volume groups, clip and cap cut, convolution, volume.
/// Set it from any thread; process on the audio thread. Changes ramp over 30 ms, cuts before boosts.
#[derive(uniffi::Object)]
pub struct Processor {}

#[uniffi::export]
impl Processor {
    /// `channels`: 1 to 32. Convolution needs 2 (it is skipped otherwise).
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        todo!()
    }

    /// Follow a `compute_level` result. The first one after creation or `reset` is taken at once.
    pub fn apply(&self, result: MathResult, options: ApplyOptions) {
        todo!()
    }

    /// The loudness lab's gain and filters (`LabPlayback.tick`), reached over `ramp_sec`; None = off.
    pub fn set_lab(&self, stage: Option<LabStage>, ramp_sec: f64) {
        todo!()
    }

    /// A room file (BRIR) as a WAV, or None to remove it.
    pub fn set_impulse_response(&self, wav: Option<Vec<u8>>) -> Result<(), CoreError> {
        todo!()
    }

    /// Off while the song is already rendered for headphones (Atmos binaural), or while "Hold for original" is held.
    pub fn set_convolution_enabled(&self, on: bool) {
        todo!()
    }

    /// Clear filter and convolution state (after a seek or a new song at another place).
    pub fn reset(&self) {
        todo!()
    }

    /// True when processing leaves every sample as it is (for bit-perfect and "Pure" status).
    pub fn is_transparent(&self) -> bool {
        todo!()
    }

    /// Processes interleaved float32 little endian PCM and returns the result (same length).
    pub fn process(&self, pcm: Vec<u8>) -> Vec<u8> {
        todo!()
    }

    /// The handle for the C ABI (`include/dreepy_core.h`), for processing from C++ without copies. Valid while this object
    /// lives; native code that keeps it calls `dreepy_processor_retain` and `_release`.
    pub fn handle(&self) -> u64 {
        todo!()
    }
}

/// Measures a song's integrated loudness and true peak as it is decoded.
#[derive(uniffi::Object)]
pub struct LoudnessMeter {}

#[uniffi::export]
impl LoudnessMeter {
    /// Channels in the order L R C LFE Ls Rs ...
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        todo!()
    }

    /// Interleaved float32 little endian, in pieces of any size (whole frames).
    pub fn push(&self, pcm: Vec<u8>) {
        todo!()
    }

    pub fn finish(&self) -> Measured {
        todo!()
    }
}

/// The scan-ahead analysis for the loudness lab (experimental).
#[derive(uniffi::Object)]
pub struct LoudnessAnalyzer {}

#[uniffi::export]
impl LoudnessAnalyzer {
    #[uniffi::constructor]
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        todo!()
    }

    pub fn push(&self, pcm: Vec<u8>) {
        todo!()
    }

    pub fn finish(&self) -> LoudnessProfile {
        todo!()
    }
}

/// The loudness lab during playback: follows the position with the plan of the song.
#[derive(uniffi::Object)]
pub struct LabPlayback {}

#[uniffi::export]
impl LabPlayback {
    #[uniffi::constructor]
    pub fn new() -> Arc<Self> {
        todo!()
    }

    /// The profile of the song that plays; None when it is not known.
    pub fn set_profile(&self, profile: Option<LoudnessProfile>) {
        todo!()
    }

    /// About ten times a second. None while the lab does nothing.
    pub fn tick(&self, at: LabTick) -> Option<LabStage> {
        todo!()
    }
}

/// E-AC-3 JOC (Atmos) to stereo, with OpenJOC.
#[cfg(feature = "atmos")]
#[derive(uniffi::Object)]
pub struct AtmosDecoder {}

#[cfg(feature = "atmos")]
#[uniffi::export]
impl AtmosDecoder {
    /// `mode`: a spatial mode ("stereo", "binaural-ku100", ...). Binaural needs the head model's bytes (`hrtf_assets`).
    #[uniffi::constructor(default(hrtf = None))]
    pub fn new(mode: String, hrtf: Option<Vec<u8>>) -> Result<Arc<Self>, CoreError> {
        todo!()
    }

    /// One access unit (an MP4 sample of an "ec-3" track). Returns interleaved stereo float32 little endian; may be empty.
    pub fn decode(&self, access_unit: Vec<u8>) -> Result<Vec<u8>, CoreError> {
        todo!()
    }

    /// The tail after the last access unit.
    pub fn drain(&self) -> Result<Vec<u8>, CoreError> {
        todo!()
    }

    /// Before feeding from another position.
    pub fn reset(&self) {
        todo!()
    }

    /// The rate of the decoded sound; 0 before the first output.
    pub fn sample_rate(&self) -> u32 {
        todo!()
    }

    /// Samples the output lags the input by.
    pub fn latency_frames(&self) -> u32 {
        todo!()
    }
}
