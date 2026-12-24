//! Magic value finder (`shared/magic.ts`): volume group values that keep the bass and treble of a reference level when the
//! volume goes down. Method and assumptions: roadmap.txt, "Magic value finder".
//!
//! Equal-loudness compensation after ISO 226:2003. At a level L below the reference X, a tone at f needs
//! `comp(f, L) = [Lp(f, L) - Lp(1 kHz, L)] - [Lp(f, X) - Lp(1 kHz, X)]` more dB than the 1 kHz part to sound as loud,
//! relative to it, as it did at X (Lp = the contour's SPL at f for that many phon). The level at the ear is taken as phon. The
//! groups' filters are kept; per level the group gains that come closest to comp (least squares in dB over 20 Hz to 12.5 kHz,
//! log spaced) are found, and each group's Power curve (gain, exponent, Start) is fitted to those gains.

use crate::curves::{self, Dot};
use crate::math::{combined_response_db, interpolate_curve, log_freqs};
use crate::types::*;
use crate::util::{clamp, jround};

pub const MAGIC_DEFAULT_DB: f64 = 75.0;
pub const MAGIC_MIN_DB: f64 = 30.0;
pub const MAGIC_MAX_DB: f64 = 100.0;

// ISO 226:2003, Table 1: frequency, alpha_f, L_U, T_f
const ISO_F: [f64; 29] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0, 500.0, 630.0, 800.0, 1000.0, 1250.0,
    1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0, 10000.0, 12500.0,
];
const ISO_A: [f64; 29] = [
    0.532, 0.506, 0.480, 0.455, 0.432, 0.409, 0.387, 0.367, 0.349, 0.330, 0.315, 0.301, 0.288, 0.276, 0.267, 0.259, 0.253, 0.250,
    0.246, 0.244, 0.243, 0.243, 0.243, 0.242, 0.242, 0.245, 0.254, 0.271, 0.301,
];
const ISO_L: [f64; 29] = [
    -31.6, -27.2, -23.0, -19.1, -15.9, -13.0, -10.3, -8.1, -6.2, -4.5, -3.1, -2.0, -1.1, -0.4, 0.0, 0.3, 0.5, 0.0, -2.7, -4.1,
    -1.0, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1,
];
const ISO_T: [f64; 29] = [
    78.5, 68.7, 59.5, 51.1, 44.0, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3.0, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2,
    -6.0, -5.4, -1.5, 6.0, 12.6, 13.9, 12.3,
];
/// The phon range the formula is given for. Levels outside are clamped.
const ISO_MIN_PHON: f64 = 20.0;
const ISO_MAX_PHON: f64 = 90.0;
/// 1000 Hz in the table.
const K1: usize = 17;

/// SPL (dB) of the ISO 226:2003 equal-loudness contour of `phon` at the table frequency with index i.
fn contour_at(i: usize, phon: f64) -> f64 {
    let (p, a, l, t) = (clamp(phon, ISO_MIN_PHON, ISO_MAX_PHON), ISO_A[i], ISO_L[i], ISO_T[i]);
    let af = 4.47e-3 * (10f64.powf(0.025 * p) - 1.15) + (0.4 * 10f64.powf((t + l) / 10.0 - 9.0)).powf(a);
    (10.0 / a) * af.log10() - l + 94.0
}

fn table(f: impl Fn(usize) -> f64) -> Vec<CurvePoint> {
    ISO_F.iter().enumerate().map(|(i, &freq)| CurvePoint { freq, db: f(i) }).collect()
}

/// ISO 226:2003 contour: the SPL at each of `freqs` that sounds as loud as `phon` dB at 1 kHz.
pub fn iso226(phon: f64, freqs: &[f64]) -> Vec<f64> {
    interpolate_curve(&table(|i| contour_at(i, phon)), freqs)
}

/// dB to add at each of `freqs`, relative to 1 kHz, so listening at `level_db` keeps the balance heard at `ref_db`. 0 at and
/// above the reference.
pub fn loudness_comp_db(level_db: f64, ref_db: f64, freqs: &[f64]) -> Vec<f64> {
    if !(level_db < ref_db) {
        return vec![0.0; freqs.len()];
    }
    let rel = |phon: f64, i: usize| contour_at(i, phon) - contour_at(K1, phon);
    interpolate_curve(&table(|i| rel(level_db, i) - rel(ref_db, i)), freqs)
}

const SR: f64 = 48000.0;

/// The group's filters at gain g of its largest one (the others in proportion; all at g when every gain is 0).
fn group_filters(g: &VolumeGroup, gain: f64) -> Vec<Filter> {
    let on: Vec<Filter> = g.filters.iter().copied().filter(|f| f.enabled).collect();
    let big = on.iter().fold(0.0f64, |m, f| if f.gain_db.abs() > m.abs() { f.gain_db } else { m });
    on.iter().map(|f| Filter { gain_db: if big == 0.0 { gain } else { (gain * f.gain_db) / big }, ..*f }).collect()
}

fn resp_at(g: &VolumeGroup, gain: f64, freqs: &[f64]) -> Vec<f64> {
    combined_response_db(&group_filters(g, gain), freqs, SR)
}

/// Solves A x = b (small, symmetric positive definite after the ridge) by Gauss-Jordan elimination with pivoting.
fn solve(a: &[Vec<f64>], b: &[f64]) -> Vec<f64> {
    let n = b.len();
    let mut m: Vec<Vec<f64>> = a.iter().zip(b).map(|(r, &v)| r.iter().copied().chain([v]).collect()).collect();
    for c in 0..n {
        let mut p = c;
        for r in c + 1..n {
            if m[r][c].abs() > m[p][c].abs() {
                p = r;
            }
        }
        m.swap(c, p);
        let d = m[c][c];
        if d.abs() < 1e-12 {
            continue;
        }
        for r in 0..n {
            if r != c {
                let k = m[r][c] / d;
                for j in c..=n {
                    m[r][j] -= k * m[c][j];
                }
            }
        }
    }
    (0..n).map(|i| if m[i][i].abs() < 1e-12 { 0.0 } else { m[i][n] / m[i][i] }).collect()
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// The gains of the groups that bring their summed response closest to `target`, least squares in dB.
fn best_gains(groups: &[&VolumeGroup], target: &[f64], freqs: &[f64]) -> Vec<f64> {
    let n = groups.len();
    let mut gains = vec![6.0; n];
    for _ in 0..6 {
        // a filter's response in dB is close to proportional to its gain; the shape at the gain found so far makes it exact
        let unit: Vec<Vec<f64>> = groups
            .iter()
            .enumerate()
            .map(|(k, g)| {
                let at = if f64::abs(gains[k]) < 1.0 { if gains[k] < 0.0 { -1.0 } else { 1.0 } } else { gains[k] };
                resp_at(g, at, freqs).into_iter().map(|r| r / at).collect()
            })
            .collect();
        let mut a: Vec<Vec<f64>> = unit.iter().map(|x| unit.iter().map(|y| dot(x, y)).collect()).collect();
        let trace = (0..n).map(|i| a[i][i]).sum::<f64>() / n.max(1) as f64;
        for (i, row) in a.iter_mut().enumerate() {
            row[i] += 1e-6 * trace + 1e-9; // a tiny ridge: two groups on the same frequencies still get one answer
        }
        let b: Vec<f64> = unit.iter().map(|x| dot(x, target)).collect();
        gains = solve(&a, &b).into_iter().map(|x| clamp(x, -20.0, 20.0)).collect();
    }
    gains
}

fn round(x: f64, d: i32) -> f64 {
    let p = 10f64.powi(d);
    jround(x * p) / p
}

/// Fits the groups' Power curves so that, from `low_db` up to flat, the boost keeps the bass and treble heard at `ref_db`.
/// Only the groups that are on and have a filter that is on take part. Each is full at `low_db`. None when the range is empty
/// or no group can take part. Deterministic.
pub fn find_magic_values(groups: &[VolumeGroup], ref_db: f64, flat_db: f64, low_db: f64) -> Option<MagicResult> {
    if ![ref_db, flat_db, low_db].iter().all(|v| v.is_finite()) || !(low_db < flat_db) {
        return None;
    }
    let used: Vec<&VolumeGroup> = groups.iter().filter(|g| g.enabled && g.filters.iter().any(|f| f.enabled)).collect();
    let span = flat_db - low_db;
    if used.is_empty() || span > 1000.0 {
        return None;
    }
    let freqs = log_freqs(96, 20.0, 12500.0);
    let levels: Vec<f64> = (0..=span.ceil() as u32).map(|i| f64::max(low_db, flat_db - f64::from(i))).collect();
    let mut sse_sum = 0.0;
    let per: Vec<(f64, Vec<f64>)> = levels
        .iter()
        .map(|&level| {
            let target = loudness_comp_db(level, ref_db, &freqs);
            let gains = best_gains(&used, &target, &freqs);
            let resp: Vec<Vec<f64>> = used.iter().zip(&gains).map(|(g, &gain)| resp_at(g, gain, &freqs)).collect();
            sse_sum += (0..freqs.len()).map(|i| (resp.iter().map(|r| r[i]).sum::<f64>() - target[i]).powi(2)).sum::<f64>();
            (level, gains)
        })
        .collect();
    let rms_db = (sse_sum / (per.len() * freqs.len()) as f64).sqrt();
    let out = used
        .iter()
        .enumerate()
        .map(|(k, g)| {
            let points: Vec<LevelBoost> =
                per.iter().rev().map(|(level, gains)| LevelBoost { level_db: round(*level, 2), boost: round(gains[k], 3) }).collect(); // quietest first
            let dots: Vec<Dot> = points.iter().map(|p| Dot { u: clamp((flat_db - p.level_db) / span, 0.0, 1.0), b: p.boost }).collect();
            let fit = curves::fit_shape(CurveKind::Power, &dots, 20.0, false)?;
            let gain_db = round(fit.gain, 1);
            let power = fit.params.exponent.unwrap_or(1.0);
            let out_offset = fit.params.out_offset.unwrap_or(0.0);
            let params = CurveParams { exponent: Some(power), out_offset: Some(out_offset), ..Default::default() };
            let miss = dots.iter().map(|p| (gain_db * curves::shape(CurveKind::Power, &params, p.u) - p.b).abs()).fold(0.0, f64::max);
            Some(MagicGroup {
                id: g.id.clone(),
                name: g.name.clone(),
                gain_db,
                power,
                out_offset,
                full_at_db: round(span, 2),
                full_at_level_db: round(low_db, 2),
                miss_db: round(miss, 2),
                points,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    Some(MagicResult { ref_db, flat_db, low_db, groups: out, rms_db: round(rms_db, 2) })
}

/// Puts a result in the groups (by id; groups not in it are left alone): Power curve, its exponent and Start, Full at the
/// bottom of the range, and every filter scaled so the largest has the fitted gain (rounded to 0.1 dB, +-20). Returns how
/// many groups changed.
pub fn apply_magic(groups: &mut [VolumeGroup], r: &MagicResult) -> usize {
    let mut n = 0;
    for m in &r.groups {
        let Some(g) = groups.iter_mut().find(|g| g.id == m.id) else { continue };
        let big = g.filters.iter().filter(|f| f.enabled).fold(0.0f64, |a, f| if f.gain_db.abs() > a.abs() { f.gain_db } else { a });
        for f in &mut g.filters {
            if big == 0.0 && !f.enabled {
                continue;
            }
            f.gain_db = clamp(round(if big == 0.0 { m.gain_db } else { (f.gain_db * m.gain_db) / big }, 1), -20.0, 20.0) + 0.0;
        }
        g.curve = CurveKind::Power;
        g.power = m.power;
        let mut rest = g.params.clone().unwrap_or_default();
        rest.out_offset = None;
        g.params = if m.out_offset > 0.0 {
            rest.out_offset = Some(m.out_offset);
            Some(rest)
        } else {
            (rest != CurveParams::default()).then_some(rest)
        };
        g.full_at_db = m.full_at_db;
        g.full_at_level_db = Some(m.full_at_level_db);
        g.full_at_marker = None;
        n += 1;
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::{default_groups, default_settings, filter};
    use crate::math::{compute_level, flat_at};

    fn close(a: f64, b: f64, tol: f64) {
        assert!((a - b).abs() <= tol, "{a} is not {b} (±{tol})");
    }

    fn app3(flat: f64, low: f64) -> MagicResult {
        find_magic_values(&default_groups(), MAGIC_DEFAULT_DB, flat, low).unwrap()
    }

    #[test]
    fn iso_226_check_values() {
        for p in [20.0, 40.0, 60.0, 80.0] {
            close(iso226(p, &[1000.0])[0], p, 0.05);
        }
        let want = [(20.0, 99.85), (31.5, 88.17), (100.0, 64.37), (4000.0, 36.65), (12500.0, 51.49)];
        let got = iso226(40.0, &want.map(|w| w.0));
        for ((_, db), got) in want.iter().zip(got) {
            close(got, *db, 0.05);
        }
    }

    #[test]
    fn compensation_grows_as_it_gets_quieter() {
        let f = [31.5, 100.0, 1000.0, 12500.0];
        assert_eq!(loudness_comp_db(75.0, 75.0, &f), vec![0.0; 4]);
        assert_eq!(loudness_comp_db(80.0, 75.0, &f), vec![0.0; 4]);
        let mut last = 0.0;
        for level in [70.0, 60.0, 50.0, 40.0] {
            let c = loudness_comp_db(level, 75.0, &f);
            close(c[2], 0.0, 1e-9);
            assert!(c[0] > last && c[0] > c[1] && c[3] > 0.0);
            last = c[0];
        }
    }

    #[test]
    fn app3_at_75_with_flat_at_75() {
        let r = app3(75.0, 40.0);
        assert_eq!(r.groups.iter().map(|g| g.id.as_str()).collect::<Vec<_>>(), ["bass", "treble"]);
        let (bass, treble) = (&r.groups[0], &r.groups[1]);
        close(bass.gain_db, 18.2, 0.5);
        close(bass.power, 1.0, 0.05);
        assert!(treble.gain_db > 0.5 && treble.gain_db < 3.0);
        for g in &r.groups {
            assert_eq!((g.out_offset, g.full_at_db, g.full_at_level_db), (0.0, 35.0, 40.0));
            assert!(g.miss_db < 0.3);
            assert_eq!(g.points[0].level_db, 40.0);
            assert_eq!(*g.points.last().unwrap(), LevelBoost { level_db: 75.0, boost: 0.0 });
        }
        assert_eq!(app3(67.0, 40.0), app3(67.0, 40.0));
    }

    #[test]
    fn flat_below_the_reference_starts_with_a_boost() {
        let r = app3(67.0, 40.0);
        let bass = &r.groups[0];
        assert!(bass.out_offset > 0.1);
        close(bass.gain_db * bass.out_offset, bass.points.last().unwrap().boost, 0.5);
        let r = find_magic_values(&default_groups(), 40.0, 75.0, 40.0).unwrap();
        assert!(r.groups.iter().all(|g| g.gain_db == 0.0));
    }

    #[test]
    fn groups_that_are_off_are_left_out() {
        let mut g = default_groups();
        g[1].enabled = false;
        assert_eq!(find_magic_values(&g, 75.0, 75.0, 40.0).unwrap().groups.len(), 1);
        g[0].filters[0].enabled = false;
        assert!(find_magic_values(&g, 75.0, 75.0, 40.0).is_none());
        assert!(find_magic_values(&default_groups(), 75.0, 60.0, 60.0).is_none());
        assert!(find_magic_values(&default_groups(), f64::NAN, 75.0, 40.0).is_none());
    }

    #[test]
    fn applied_the_boost_follows_the_fit() {
        let mut s = default_settings(60.0);
        s.markers.clear();
        s.gear.flat_at_db = 75.0;
        s.gear.flat_at_marker = None;
        let r = find_magic_values(&s.groups, MAGIC_DEFAULT_DB, flat_at(&s.gear, &s.markers), 40.0).unwrap();
        assert_eq!(apply_magic(&mut s.groups, &r), 2);
        assert_eq!((s.groups[0].curve, s.groups[0].params.clone(), s.groups[0].full_at_level_db), (CurveKind::Power, None, Some(40.0)));
        let mut input = LevelInput {
            settings: s,
            system_volume_db: 0.0,
            track: None,
            sample_rate: 48000.0,
            silent: false,
            peak_db: None,
            no_cap: true,
            dac_db: None,
            boost_override: None,
        };
        let base = compute_level(&input).level_db;
        for p in r.groups[0].points.iter().step_by(7) {
            input.system_volume_db = p.level_db - base;
            close(compute_level(&input).groups[0].boost_db, p.boost, 0.5);
        }
    }

    #[test]
    fn other_filters_keep_their_share() {
        let mut g = default_groups();
        g[0].filters.push(filter(60.0, 1.0, 4.85));
        g[0].full_at_marker = Some("low".into());
        let mut r = find_magic_values(&g, 75.0, 67.0, 40.0).unwrap();
        let mut gone = r.groups[0].clone();
        gone.id = "gone".into();
        r.groups.push(gone);
        assert_eq!(apply_magic(&mut g, &r), 2);
        close(g[0].filters[1].gain_db, g[0].filters[0].gain_db / 2.0, 0.5);
        assert!(g[0].params.as_ref().unwrap().out_offset.unwrap() > 0.0);
        assert_eq!(g[0].full_at_marker, None);
    }
}
