//! Is the output bit-perfect, and if not, why. The checks of upstream's `bit_perfect_status`
//! (src/playback/thread/audio_engine.rs), for a player that has no equalizer, ReplayGain, resampler or volume of its own.

use hummingbird_output::devices::format::SampleFormat;

pub struct Path {
    /// The device is opened by the exclusive provider, not through the system's mixer.
    pub exclusive: bool,
    /// A mono song is sent to both sides of a stereo device.
    pub mixed: bool,
    pub source: Option<SampleFormat>,
    pub lossy: bool,
    pub device: SampleFormat,
    /// Bits the device really uses, when fewer than the sample type holds (24-in-32).
    pub valid_bits: Option<u32>,
    /// The output code's own measurement over the last second.
    pub exact: Option<bool>,
}

/// None: not known yet (nothing has been sent). Ok: bit-perfect. Err: the reason it is not.
pub fn check(p: &Path) -> Option<Result<(), &'static str>> {
    if !p.exclusive {
        return Some(Err("Not in exclusive mode"));
    }
    if p.mixed {
        return Some(Err("Mono sent to both sides"));
    }
    let device_bits = p.valid_bits.unwrap_or_else(|| p.device.bits());
    let narrow = p.source.is_some_and(|source| {
        if source.is_float() {
            !(source == SampleFormat::Float32 && p.device == SampleFormat::Float32)
        } else {
            p.device.is_float() || device_bits < source.bits()
        }
    });
    if narrow {
        return Some(Err("Bit depth mismatch"));
    }
    match p.exact {
        Some(false) => Some(Err(if p.lossy { "Lossy file, rounded for the device" } else { "Bit depth mismatch" })),
        Some(true) => Some(Ok(())),
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use SampleFormat::*;

    fn path() -> Path {
        Path { exclusive: true, mixed: false, source: Some(Signed24), lossy: false, device: Signed32, valid_bits: None, exact: Some(true) }
    }

    #[test]
    fn bit_perfect_only_when_every_stage_passes() {
        assert_eq!(check(&path()), Some(Ok(())));
        assert_eq!(check(&Path { exact: None, ..path() }), None);
        assert_eq!(check(&Path { exclusive: false, ..path() }), Some(Err("Not in exclusive mode")));
        assert_eq!(check(&Path { mixed: true, ..path() }), Some(Err("Mono sent to both sides")));
        assert_eq!(check(&Path { device: Signed16, ..path() }), Some(Err("Bit depth mismatch")));
        assert_eq!(check(&Path { valid_bits: Some(16), ..path() }), Some(Err("Bit depth mismatch")));
        assert_eq!(check(&Path { valid_bits: Some(24), ..path() }), Some(Ok(())));
        assert_eq!(check(&Path { device: Float32, ..path() }), Some(Err("Bit depth mismatch")));
        assert_eq!(check(&Path { source: Some(Float32), device: Float32, ..path() }), Some(Ok(())));
        assert_eq!(check(&Path { source: None, lossy: true, exact: Some(false), ..path() }), Some(Err("Lossy file, rounded for the device")));
    }
}
