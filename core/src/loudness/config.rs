//! Settings of the adaptive ISO 226 loudness core (docs/specs/*handoff_spec.txt, section 5) with the scan-ahead spec's
//! defaults, and the app's few settings (`LoudnessLab`). Only the values the code reads are here.

use crate::defaults::default_lab;
use crate::types::{LabMode, LabSmoothing, LoudnessLab};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Smoothing {
    ZeroPhaseBidirectional,
    PredictiveAttackRamp,
    CausalAsymmetric,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum TrebleGuard {
    #[cfg_attr(not(test), allow(dead_code))]
    RawIso,
    AirShifted,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Config {
    // gain
    pub max_dynamic_swing_db: f64,
    // metering
    pub window_seconds: f64,
    pub abs_gate_lufs: f64,
    pub rel_gate_offset_lu: f64,
    pub silence_hold_enabled: bool,
    // smoothing
    pub smoothing_mode: Smoothing,
    pub lookahead_seconds: f64,
    pub attack_ms: f64,
    pub release_ms: f64,
    pub deadband_db: f64,
    // ISO 226
    pub compensation_strength: f64,
    pub reference_phon: f64,
    pub listening_offset_db: f64,
    // EQ
    pub max_bass_boost_db: f64,
    pub max_treble_boost_db: f64,
    // bass cleanup
    pub mud_dip_freq_hz: f64,
    pub mud_dip_max_db: f64,
    pub spectral_tilt_enabled: bool,
    pub tilt_low_db: f64,
    pub tilt_high_db: f64,
    pub min_bass_scale: f64,
    // treble and output
    pub treble_guard_mode: TrebleGuard,
    pub ceiling_dbtp: f64,
}

/// The scan-ahead spec's defaults (music files).
pub(super) const FILE_DEFAULTS: Config = Config {
    max_dynamic_swing_db: 3.5,
    window_seconds: 10.0,
    abs_gate_lufs: -70.0,
    rel_gate_offset_lu: -10.0,
    silence_hold_enabled: true,
    smoothing_mode: Smoothing::ZeroPhaseBidirectional,
    lookahead_seconds: 1.5,
    attack_ms: 500.0,
    release_ms: 2500.0,
    deadband_db: 0.3,
    compensation_strength: 0.85,
    reference_phon: 80.0,
    listening_offset_db: -12.0,
    max_bass_boost_db: 10.0,
    max_treble_boost_db: 4.5,
    mud_dip_freq_hz: 200.0,
    mud_dip_max_db: -2.0,
    spectral_tilt_enabled: true,
    tilt_low_db: -2.0,
    tilt_high_db: 6.0,
    min_bass_scale: 0.35,
    treble_guard_mode: TrebleGuard::AirShifted,
    ceiling_dbtp: -1.0,
};

/// The numbers clamped to their ranges; one that is not finite takes the default.
pub fn lab_clean(lab: LoudnessLab) -> LoudnessLab {
    let d = default_lab();
    let num = |v: f64, fallback: f64, lo: f64, hi: f64| if v.is_finite() { v.max(lo).min(hi) } else { fallback };
    LoudnessLab {
        strength: num(lab.strength, d.strength, 0.0, 1.25),
        max_swing_db: num(lab.max_swing_db, d.max_swing_db, 0.0, 12.0),
        lookahead_sec: num(lab.lookahead_sec, d.lookahead_sec, 0.2, 5.0),
        min_bass_scale: num(lab.min_bass_scale, d.min_bass_scale, 0.0, 1.0),
        ..lab
    }
}

/// The lab as it applies now, or None when it does nothing: its mode is off, or the effects are (`eq_enabled`).
/// Hybrid's EQ stands in for the volume boost, so with the volume boost off only its gain is left (dynamic).
pub fn active_lab(lab: Option<LoudnessLab>, eq_enabled: bool, volume_eq_enabled: bool) -> Option<LoudnessLab> {
    let lab = lab_clean(lab?);
    if lab.mode == LabMode::Off || !eq_enabled {
        return None;
    }
    let mode = if lab.mode == LabMode::Hybrid && !volume_eq_enabled { LabMode::Dynamic } else { lab.mode };
    Some(LoudnessLab { mode, ..lab })
}

/// The app's few settings as a full core config.
pub(super) fn lab_config(l: &LoudnessLab) -> Config {
    Config {
        compensation_strength: l.strength,
        max_dynamic_swing_db: l.max_swing_db,
        smoothing_mode: match l.smoothing {
            LabSmoothing::ZeroPhase => Smoothing::ZeroPhaseBidirectional,
            LabSmoothing::PredictiveAttack => Smoothing::PredictiveAttackRamp,
            LabSmoothing::Causal => Smoothing::CausalAsymmetric,
        },
        lookahead_seconds: l.lookahead_sec,
        spectral_tilt_enabled: l.spectral_tilt,
        min_bass_scale: l.min_bass_scale,
        ..FILE_DEFAULTS
    }
}
