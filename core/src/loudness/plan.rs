//! Playback planning from a `LoudnessProfile` (pass 2 of the scan-ahead spec, kept simple): a gain timeline limited by
//! the maximum swing and true-peak headroom, a bass scale from the bass-to-mid timeline (spectral tilt), and the
//! adaptive ISO 226 EQ of one moment (shelves + mud dip, bass scaled, boosts clamped).

use crate::types::{Filter, LoudnessProfile};
use crate::util::{clamp, jround, round_to};

use super::config::{Config, Smoothing};
use super::fit::{IsoEqTable, band, iso_eq_at};
use super::meter::NO_READING;
use super::smooth::{causal_smooth, zero_phase_smooth};

/// One value per profile frame.
pub(super) struct Plan {
    pub hop_sec: f64,
    /// The gain to apply on top of the song's static gain.
    pub gain_db: Vec<f64>,
    /// How much more gain the frame can take before its true peak passes the ceiling (looked at over the lookahead).
    pub headroom_db: Vec<f64>,
    /// The smoothed loudness plus the gain, relative to the song's integrated loudness.
    pub level_db: Vec<f64>,
    /// 1 = full bass boost, down to min_bass_scale for bass-heavy passages (all 1 with spectral tilt off).
    pub bass_scale: Vec<f64>,
}

const HEADROOM_MAX_DB: f64 = 24.0;

/// Holds the last reading through gaps (no reading), and takes the first one for a silent start. None when there is none.
fn fill(values: &[f64]) -> Option<Vec<f64>> {
    let mut last = *values.iter().find(|&&v| v > NO_READING)?;
    Some(
        values
            .iter()
            .map(|&v| {
                if v > NO_READING {
                    last = v;
                }
                last
            })
            .collect(),
    )
}

/// Smallest value within +-radius frames.
fn erode(values: &[f64], radius: usize) -> Vec<f64> {
    (0..values.len())
        .map(|i| {
            let around = &values[i.saturating_sub(radius)..=i.saturating_add(radius).min(values.len() - 1)];
            around.iter().copied().fold(f64::INFINITY, f64::min)
        })
        .collect()
}

/// Bass scale for a bass-to-mid ratio: 1 below tilt_low_db, min_bass_scale above tilt_high_db, a smooth ramp between.
pub(super) fn bass_scale_of(bass_to_mid_db: f64, cfg: &Config) -> f64 {
    let u = clamp((bass_to_mid_db - cfg.tilt_low_db) / f64::max(1e-6, cfg.tilt_high_db - cfg.tilt_low_db), 0.0, 1.0);
    1.0 - (1.0 - cfg.min_bass_scale) * u * u * (3.0 - 2.0 * u)
}

/// The plan of a song. Gain: pulls the smoothed sliding loudness towards the song's integrated loudness (quiet parts up,
/// loud parts down), at most the maximum swing either way, and not past the true-peak headroom.
pub(super) fn plan_gain(p: &LoudnessProfile, cfg: &Config) -> Plan {
    let hop = p.hop_sec;
    let n = p.frames.sliding.len();
    let causal = cfg.smoothing_mode == Smoothing::CausalAsymmetric;
    // a reading covers the window BEFORE its frame. The song is known, so take the one whose window is centred on the frame:
    // with the plain one the gain of a quiet part came seconds late and ran on into the loud part after it. Causal stays as
    // it would be live.
    let ahead = if causal { 0 } else { jround(cfg.window_seconds / 2.0 / hop) as usize };
    let sliding: Option<Vec<f64>> = fill(&p.frames.sliding).map(|read| (0..n).map(|i| read[i.saturating_add(ahead).min(n - 1)]).collect());
    let swing = f64::max(0.0, cfg.max_dynamic_swing_db);
    let radius = jround(cfg.lookahead_seconds / hop) as usize;
    // (a profile with too few peaks, from a damaged file, has full headroom there)
    let frame_room: Vec<f64> = (0..n)
        .map(|i| match p.frames.peak.get(i) {
            Some(&pk) if pk > NO_READING => f64::min(HEADROOM_MAX_DB, cfg.ceiling_dbtp - pk),
            _ => HEADROOM_MAX_DB,
        })
        .collect();
    let headroom_db = erode(&frame_room, radius);
    let level = sliding.map(|s| {
        if causal {
            causal_smooth(&s, hop, cfg.attack_ms, cfg.release_ms, cfg.deadband_db)
        } else {
            zero_phase_smooth(&s, hop, cfg.lookahead_seconds)
        }
    });
    let gain_db: Vec<f64> = (0..n)
        .map(|i| level.as_ref().map_or(0.0, |l| f64::max(-swing, swing.min(p.integrated_lufs - l[i]).min(headroom_db[i]))))
        .collect();
    let tilt = if cfg.spectral_tilt_enabled { fill(&p.frames.bass_to_mid) } else { None };
    let tilt = tilt.map(|t| zero_phase_smooth(&t, hop, cfg.lookahead_seconds));
    let level_db = gain_db.iter().enumerate().map(|(i, g)| level.as_ref().map_or(0.0, |l| l[i] - p.integrated_lufs + g)).collect();
    let bass_scale = (0..n).map(|i| tilt.as_ref().and_then(|t| t.get(i)).map_or(1.0, |&v| bass_scale_of(v, cfg))).collect();
    Plan { hop_sec: hop, gain_db, headroom_db, level_db, bass_scale }
}

/// A plan's value at a playback position, interpolated between frames. Frame i is the 400 ms block ending at
/// (i + 1) * hop, so it is centred 0.2 s before that.
pub(super) fn plan_at(values: &[f64], hop_sec: f64, time_sec: f64) -> f64 {
    let Some(last) = values.len().checked_sub(1) else { return 0.0 };
    let x = clamp((time_sec + 0.2) / hop_sec - 1.0, 0.0, last as f64);
    let i = x.floor() as usize;
    values[i] + (values[(i + 1).min(last)] - values[i]) * (x - i as f64)
}

/// The adaptive ISO 226 EQ for one moment: the table at `phon` (never above its reference, so nothing is cut below the
/// reference level), scaled by the compensation strength; bass boosts scaled by bass_scale and clamped, treble boosts
/// clamped; plus the mud dip (a peaking cut, as deep as the bass boost is large).
pub(super) fn iso_eq_for(table: &IsoEqTable, phon: f64, bass_scale: f64, cfg: &Config) -> Vec<Filter> {
    let mut bands = iso_eq_at(table, phon.min(table.ref_phon), cfg.compensation_strength);
    let mut bass = 0.0;
    for f in &mut bands {
        let g = f.gain_db;
        let low = f.freq < 300.0;
        if g > 0.0 {
            f.gain_db = if low { f64::min(g * bass_scale, cfg.max_bass_boost_db) } else { f64::min(g, cfg.max_treble_boost_db) };
        }
        if low {
            bass = f64::max(bass, f.gain_db);
        }
    }
    let dip = if cfg.max_bass_boost_db > 0.0 { cfg.mud_dip_max_db * f64::min(1.0, bass / cfg.max_bass_boost_db) } else { 0.0 };
    bands.push(band(None, cfg.mud_dip_freq_hz, 1.0, round_to(dip, 100.0)));
    bands
}
