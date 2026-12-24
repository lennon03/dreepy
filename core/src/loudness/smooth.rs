//! Smoothing of control timelines (one value per hop, e.g. the sliding LUFS every 100 ms).
//! Files: zero-phase, since the whole timeline is known, so a change starts before the moment it happens.
//! Live: causal attack / release ballistics, which can only follow.

/// Forward-backward one-pole smoothing: no lag and no overshoot, the kernel is symmetric. The time constant is a third
/// of `lookahead_sec`. Each pass starts at its edge value, so the ends do not ramp in from zero.
pub(super) fn zero_phase_smooth(values: &[f64], hop_sec: f64, lookahead_sec: f64) -> Vec<f64> {
    let n = values.len();
    let mut out = values.to_vec();
    if n == 0 || !(lookahead_sec > 0.0) {
        return out;
    }
    let a = (-hop_sec / (lookahead_sec / 3.0)).exp();
    for i in 1..n {
        out[i] = a * out[i - 1] + (1.0 - a) * out[i];
    }
    for i in (0..n - 1).rev() {
        out[i] = a * out[i + 1] + (1.0 - a) * out[i];
    }
    out
}

/// Asymmetric one-pole ballistics over a timeline: rising input follows the attack time, falling input the release time.
/// Changes within the deadband are ignored, so the output does not wobble.
pub(super) fn causal_smooth(values: &[f64], hop_sec: f64, attack_ms: f64, release_ms: f64, deadband_db: f64) -> Vec<f64> {
    let up = (-hop_sec / f64::max(attack_ms / 1000.0, 1e-6)).exp();
    let down = (-hop_sec / f64::max(release_ms / 1000.0, 1e-6)).exp();
    let mut value = f64::NAN;
    values
        .iter()
        .map(|&x| {
            if value.is_nan() {
                value = x; // the first value is taken as it is
                return value;
            }
            let d = x - value;
            if !(d.abs() <= deadband_db) {
                let a = if d > 0.0 { up } else { down };
                value = a * value + (1.0 - a) * x;
            }
            value
        })
        .collect()
}
