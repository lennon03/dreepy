//! Equal-loudness contours (ISO 226) for the adaptive loudness core.
//!
//! The contour is computed with the published Formula (1) of ISO 226:2023 from three values per frequency: the exponent
//! alpha_f, the transfer function L_U and the hearing threshold T_f. The standard's Table 1 of those values is not
//! shipped. Built in instead: our own smooth functions of log frequency for the three values (within about 1 dB of the
//! 2003 contours at 20..90 phon, mostly within 0.5 dB).

pub(super) const ISO_MIN_PHON: f64 = 20.0;
pub(super) const ISO_MAX_PHON: f64 = 90.0;
/// Above 5 kHz the standard covers only up to 80 phon.
const ISO_MAX_PHON_HF: f64 = 80.0;

/// Third-octave frequencies 20 Hz .. 12.5 kHz (exact base-10 values), the range the contours are defined on.
pub(super) fn iso_freqs() -> Vec<f64> {
    (0..29).map(|i| 1000.0 * 10f64.powf(f64::from(i - 17) / 10.0)).collect()
}

fn bump(x: f64, a: f64, c: f64, w: f64) -> f64 {
    let d = (x - c) / w;
    a * (-(d * d)).exp()
}

/// Our approximation of (alpha, L_U, T_f) at f (x = decades from 1 kHz). Exactly 0.3, 0 and 2.4 at 1 kHz.
fn approx_params(f: f64) -> (f64, f64, f64) {
    let x = (f / 1000.0).log10();
    // the exponent grows toward low frequencies (contours bunch up there) and a little toward 12.5 kHz
    let alpha = 0.3 + if x < 0.0 { 0.3195 * (-x / 1.7).powf(1.573) } else { 0.04838 * (x / 1.1).powf(6.652) };
    // outer and middle ear: a roll-off below about 550 Hz, a dip near 1.5 kHz, the ear canal peak near 3 kHz, a dip near 8.6 kHz
    let low = f64::max(0.0, -0.2605 - x);
    let lu = -15.37 * (low * low) + bump(x, -4.132, 0.1733, 0.1072) + bump(x, 3.066, 0.498, 0.1531) + bump(x, -12.01, 0.9362, 0.1675);
    // threshold: a power law at low frequencies, the best hearing near 3.3 kHz, a steep rise at the top
    let th = |y: f64| 2.18 * 10f64.powf(-0.9268 * y) + bump(y, -18.55, 0.5182, 0.2485) + 0.0005672 * 10f64.powf(4.0 * y);
    (alpha, lu, 2.4 + th(x) - th(0.0))
}

/// Formula (1) of ISO 226:2023: the SPL of a tone at the given values that is as loud as `phon` dB at 1 kHz.
fn formula((alpha, lu, tf): (f64, f64, f64), phon: f64) -> f64 {
    let level = 4e-10f64.powf(0.3 - alpha) * (10f64.powf(0.03 * phon) - 10f64.powf(0.072));
    (10.0 / alpha) * (level + 10f64.powf((alpha * (tf + lu)) / 10.0)).log10() - lu
}

/// The highest valid phon at f: 90 up to 4 kHz, 80 from 5 kHz, a straight line between.
fn max_phon_at(f: f64) -> f64 {
    if f <= 4000.0 {
        return ISO_MAX_PHON;
    }
    if f >= 5000.0 {
        return ISO_MAX_PHON_HF;
    }
    ISO_MAX_PHON + ((ISO_MAX_PHON_HF - ISO_MAX_PHON) * (f - 4000.0)) / 1000.0
}

/// The equal-loudness contour: SPL (dB) at each of `freqs` that sounds as loud as `phon` at 1 kHz. Phon is clamped to
/// the valid range at each frequency; frequencies outside 20 Hz .. 12.5 kHz are held at the edge.
fn contour_spl(phon: f64, freqs: &[f64]) -> Vec<f64> {
    freqs
        .iter()
        .map(|&f0| {
            let f = f0.max(20.0).min(12500.0);
            let p = phon.max(ISO_MIN_PHON).min(max_phon_at(f));
            formula(approx_params(f), p)
        })
        .collect()
}

/// The contour relative to its 1 kHz value.
pub(super) fn relative_contour(phon: f64, freqs: &[f64]) -> Vec<f64> {
    let at_1k = contour_spl(phon, &[1000.0])[0];
    contour_spl(phon, freqs).into_iter().map(|v| v - at_1k).collect()
}

/// dG(f): how many dB more than 1 kHz each frequency needs at `phon_now` to keep the balance heard at `phon_ref`.
/// Positive below the reference level (more bass and some treble), negative above it.
pub(super) fn iso_differential_db(phon_now: f64, phon_ref: f64, freqs: &[f64]) -> Vec<f64> {
    let now = relative_contour(phon_now, freqs);
    let reference = relative_contour(phon_ref, freqs);
    now.iter().zip(&reference).map(|(v, r)| v - r).collect()
}
