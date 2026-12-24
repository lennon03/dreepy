//! ISO 226-weighted loudness (roadmap.txt, gate.txt idea 3): the blocks and gates of LUFS, but the signal weighted by
//! the inverted equal-loudness contour at one listening level instead of K-weighting. Not a standard.
//! The weighting is a fitted cascade of shelves and peaks, and its scale is shifted so pink noise reads the same as
//! with K-weighting: an average song keeps about its LUFS value.

use std::f64::consts::FRAC_1_SQRT_2;

use crate::types::FilterType;

use super::biquad::{Coefs, cascade_db, rbj};
use super::fit::{band, fit_gains};
use super::iso226::{iso_freqs, relative_contour};
use super::kweight::k_weighting;

pub(super) struct IsoWeighting {
    pub coefs: Vec<Coefs>,
    /// Factor on the weighted mean square (the pink noise shift).
    pub energy_gain: f64,
}

/// Mean of |H|^2 over log frequency 20 Hz .. 20 kHz (below Nyquist): the power pink noise gets through the cascade.
fn pink_power(cs: &[Coefs], sample_rate: f64) -> f64 {
    let top = f64::min(20000.0, sample_rate * 0.45);
    let n = 400;
    let mut s = 0.0;
    for i in 0..n {
        s += 10f64.powf(cascade_db(cs, 20.0 * (top / 20.0).powf((f64::from(i) + 0.5) / f64::from(n)), sample_rate) / 10.0);
    }
    s / f64::from(n)
}

/// The ISO 226 weighting at `phon` for a sample rate. Fitting takes a few ms; build it once per analysis.
pub(super) fn iso_weighting(phon: f64, sample_rate: f64) -> IsoWeighting {
    let (lsq, hsq, q) = (Some(FilterType::Lsq), Some(FilterType::Hsq), FRAC_1_SQRT_2);
    // shelves walk down the steep low end, peaks follow the ear's bumps and dips above 1 kHz
    let bands = [
        band(lsq, 25.0, q, -10.0),
        band(lsq, 70.0, q, -10.0),
        band(lsq, 200.0, q, -5.0),
        band(lsq, 600.0, q, -1.0),
        band(None, 1400.0, 2.0, 0.0),
        band(None, 3500.0, 1.2, 3.0),
        band(None, 9000.0, 1.6, -5.0),
        band(hsq, 13000.0, q, 0.0),
    ];
    // the target: minus the contour (relative to 1 kHz), held flat above 12.5 kHz like the contour itself
    let freqs: Vec<f64> = iso_freqs().into_iter().chain([14000.0, 16000.0, 18000.0]).filter(|&f| f < sample_rate * 0.45).collect();
    let target: Vec<f64> = relative_contour(phon, &freqs).iter().map(|v| -v).collect();
    let coefs: Vec<Coefs> = fit_gains(&bands, &freqs, &target, sample_rate, 20).iter().map(|f| rbj(f, sample_rate)).collect();
    let energy_gain = pink_power(&k_weighting(sample_rate), sample_rate) / pink_power(&coefs, sample_rate);
    IsoWeighting { coefs, energy_gain }
}
