//! Fits parametric EQ bands to a target curve, e.g. the ISO 226 difference dG(f). The bands' frequencies, Qs and types
//! are fixed; only the gains are found (least squares in dB over a log spaced grid, Gauss-Newton with a little damping).

use std::f64::consts::FRAC_1_SQRT_2;

use crate::types::{Filter, FilterType, LabTopology};
use crate::util::round_to;

use super::biquad::{Coefs, coefs_db, rbj};
use super::config::TrebleGuard;
use super::iso226::{ISO_MAX_PHON, ISO_MIN_PHON, iso_differential_db, iso_freqs};

/// The rate the EQ fits are evaluated at; the bands are then played at the real rate.
pub(super) const FIT_RATE: f64 = 48000.0;

pub(super) fn band(kind: Option<FilterType>, freq: f64, q: f64, gain_db: f64) -> Filter {
    Filter { freq, q, gain_db, kind, enabled: true }
}

/// Sum of the bands' responses at each frequency, in dB.
fn bands_db(filters: &[Filter], freqs: &[f64], sample_rate: f64) -> Vec<f64> {
    let cs: Vec<Coefs> = filters.iter().map(|f| rbj(f, sample_rate)).collect();
    freqs.iter().map(|&f| cs.iter().map(|c| coefs_db(c, f, sample_rate)).sum()).collect()
}

/// Solves the small linear system A x = b (Gaussian elimination with pivoting).
fn solve(a: &[Vec<f64>], b: &[f64]) -> Vec<f64> {
    let n = b.len();
    let mut m: Vec<Vec<f64>> = a.iter().zip(b).map(|(row, &v)| row.iter().copied().chain([v]).collect()).collect();
    for c in 0..n {
        let mut p = c;
        for r in c + 1..n {
            if m[r][c].abs() > m[p][c].abs() {
                p = r;
            }
        }
        m.swap(c, p);
        if m[c][c].abs() < 1e-12 {
            continue;
        }
        for r in c + 1..n {
            let k = m[r][c] / m[c][c];
            for j in c..=n {
                m[r][j] -= k * m[c][j];
            }
        }
    }
    let mut x = vec![0.0; n];
    for r in (0..n).rev() {
        if m[r][r].abs() < 1e-12 {
            continue;
        }
        let mut s = m[r][n];
        for j in r + 1..n {
            s -= m[r][j] * x[j];
        }
        x[r] = s / m[r][r];
    }
    x
}

/// Finds the gains of `bands` (their gain is the start) that bring their summed response closest to `target` at `freqs`.
pub(super) fn fit_gains(bands: &[Filter], freqs: &[f64], target: &[f64], sample_rate: f64, iterations: u32) -> Vec<Filter> {
    let (step, damping) = (0.05, 1e-3);
    let mut g: Vec<f64> = bands.iter().map(|b| b.gain_db).collect();
    let with_gains = |gs: &[f64]| -> Vec<Filter> { bands.iter().zip(gs).map(|(b, &gain_db)| Filter { gain_db, ..*b }).collect() };
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).fold(0.0, |s, (v, w)| s + v * w);
    for _ in 0..iterations {
        let r: Vec<f64> = bands_db(&with_gains(&g), freqs, sample_rate).iter().zip(target).map(|(v, t)| t - v).collect();
        // each band's own response, nudged, for the Jacobian (bands add up in dB, so the columns are independent)
        let jacobian: Vec<Vec<f64>> = bands
            .iter()
            .zip(&g)
            .map(|(b, &gain)| {
                let at = |gain_db: f64| bands_db(&[Filter { gain_db, ..*b }], freqs, sample_rate);
                at(gain + step).iter().zip(at(gain)).map(|(a, z)| (a - z) / step).collect()
            })
            .collect();
        let mut a: Vec<Vec<f64>> = jacobian.iter().map(|ji| jacobian.iter().map(|jk| dot(ji, jk)).collect()).collect();
        let rhs: Vec<f64> = jacobian.iter().map(|ji| dot(ji, &r)).collect();
        for (i, row) in a.iter_mut().enumerate() {
            row[i] += damping * (row[i] + 1.0);
        }
        let d = solve(&a, &rhs);
        for (v, d) in g.iter_mut().zip(&d) {
            *v = (*v + d).max(-60.0).min(60.0);
        }
        if d.iter().all(|v| v.abs() < 1e-3) {
            break;
        }
    }
    let rounded: Vec<f64> = g.iter().map(|&v| round_to(v, 100.0)).collect();
    with_gains(&rounded)
}

/// The bands of each EQ topology (gains 0), from the specs. musical-3band: low shelf 70 Hz, a mud peak/dip at 200 Hz and
/// a high shelf at 9 kHz (moved up to 11 kHz, the "air" band, for treble guard air-shifted). iso-fitted-6band: low shelf
/// 45 Hz, peaks at 100 Hz, 250 Hz and 3.15 kHz, high shelf 10 kHz; its sixth band, the sub-sonic high pass, has no gain
/// and is not fitted.
pub(super) fn iso_eq_bands(topology: LabTopology, treble_guard: TrebleGuard) -> Vec<Filter> {
    let air = treble_guard == TrebleGuard::AirShifted;
    let (lsq, hsq, q) = (Some(FilterType::Lsq), Some(FilterType::Hsq), FRAC_1_SQRT_2);
    match topology {
        LabTopology::Musical3Band => vec![
            band(lsq, 70.0, q, 0.0),
            band(None, 200.0, 1.0, 0.0),
            band(hsq, if air { 11000.0 } else { 9000.0 }, q, 0.0),
        ],
        LabTopology::IsoFitted6Band => vec![
            band(lsq, 45.0, q, 0.0),
            band(None, 100.0, 0.9, 0.0),
            band(None, 250.0, 0.9, 0.0),
            band(None, 3150.0, 1.4, 0.0),
            band(hsq, if air { 11000.0 } else { 10000.0 }, q, 0.0),
        ],
    }
}

/// Fitted gains for every whole phon from 20 to 90 against one reference, so playback only looks up.
pub(super) struct IsoEqTable {
    pub ref_phon: f64,
    bands: Vec<Filter>,
    gains: Vec<Vec<f64>>,
}

pub(super) fn iso_eq_table(ref_phon: f64, topology: LabTopology, treble_guard: TrebleGuard) -> IsoEqTable {
    let bands = iso_eq_bands(topology, treble_guard);
    let freqs = iso_freqs();
    let gains = (ISO_MIN_PHON as u32..=ISO_MAX_PHON as u32)
        .map(|p| {
            let target = iso_differential_db(f64::from(p), ref_phon, &freqs);
            fit_gains(&bands, &freqs, &target, FIT_RATE, 12).iter().map(|f| f.gain_db).collect()
        })
        .collect();
    IsoEqTable { ref_phon, bands, gains }
}

/// The bands at any phon from a table, interpolated linearly between whole phons, scaled by `strength` (0..1.25).
pub(super) fn iso_eq_at(t: &IsoEqTable, phon: f64, strength: f64) -> Vec<Filter> {
    let x = phon.max(ISO_MIN_PHON).min(ISO_MAX_PHON) - ISO_MIN_PHON;
    let i = (x.floor() as usize).min(t.gains.len() - 2);
    let u = x - i as f64;
    t.bands
        .iter()
        .enumerate()
        .map(|(k, b)| Filter { gain_db: strength * (t.gains[i][k] + u * (t.gains[i + 1][k] - t.gains[i][k])), ..*b })
        .collect()
}
