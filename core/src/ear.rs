//! Set by ear: the fitted curves of a result and putting them in the groups (`web/eq/util.ts`, `earSession.svelte.ts`,
//! `groupChange.svelte.ts`), and Set by ear by comparing (`shared/earCompare.ts`).

use std::collections::HashMap;

use crate::defaults::BUILTIN_ID;
use crate::math::{combined_response_db, curve_shape, ear_fit, flat_at, full_at_db_of};
use crate::profiles::{MAX_EAR_RESULTS, MAX_FILTER_DB, fork_builtin};
use crate::types::*;
use crate::util::{clamp, jround};

/// The group's gain at full boost: its largest enabled filter (by size, with its sign), as `compute_level` takes it. 0 when
/// the group is off.
pub fn largest_gain_db(g: &VolumeGroup) -> f64 {
    if !g.enabled {
        return 0.0;
    }
    g.filters.iter().fold(0.0, |m, f| if f.enabled && f.gain_db.abs() > m.abs() { f.gain_db } else { m })
}

/// The groups that can be tuned: the ones with an enabled filter that does something.
pub fn ear_groups(s: &Settings) -> Vec<String> {
    s.groups.iter().filter(|g| largest_gain_db(g) != 0.0).map(|g| g.id.clone()).collect()
}

/// Where the graphs start: the set margin under the quietest marker (flat - 40 with no markers).
fn low_db(s: &Settings) -> f64 {
    let lowest = s.markers.iter().map(|m| m.db).reduce(f64::min);
    lowest.map_or_else(|| flat_at(&s.gear, &s.markers) - 40.0, |l| l - s.low_margin_db)
}

/// One row per group of a result (or of the dots so far): its boost at every point, the fit, and whether it can be put in the
/// group of the active profile. The fit goes on below the quietest point, down to where the graphs start.
pub fn ear_rows(s: &Settings, points: &[EarPoint], names: &HashMap<String, String>, kind: CurveKind) -> Vec<EarRow> {
    let Some(first) = points.first() else { return Vec::new() };
    let flat = flat_at(&s.gear, &s.markers);
    let floor = f64::min(low_db(s), flat - 5.0);
    // in the profile's group order, then the ones that are gone by id
    let mut ids: Vec<&String> = first.boosts.keys().filter(|id| points.iter().all(|p| p.boosts.contains_key(*id))).collect();
    ids.sort_by_key(|id| (s.groups.iter().position(|g| &g.id == *id).unwrap_or(usize::MAX), (*id).clone()));
    ids.into_iter()
        .map(|id| {
            let group = s.groups.iter().find(|g| &g.id == id);
            let boosts: Vec<f64> = points.iter().map(|p| p.boosts[id]).collect();
            let dots: Vec<LevelBoost> = points.iter().zip(&boosts).map(|(p, &boost)| LevelBoost { level_db: p.level_db, boost }).collect();
            let fit = ear_fit(&dots, flat, kind, Some(floor));
            let sendable = group.is_some_and(|g| largest_gain_db(g) != 0.0) && fit.is_some();
            EarRow {
                id: id.clone(),
                name: group.map(|g| g.name.clone()).or_else(|| names.get(id).cloned()).unwrap_or_else(|| id.clone()),
                boosts,
                fit,
                sendable,
            }
        })
        .collect()
}

/// The boost of a row's fit at `level_db`; the group's own curve values when the fit keeps them.
pub fn ear_fit_at(s: &Settings, row: &EarRow, level_db: f64) -> f64 {
    let Some(fit) = &row.fit else { return f64::NAN };
    let group = s.groups.iter().find(|g| g.id == row.id);
    let own_exponent = group.map_or(1.0, |g| g.power);
    let params = fit.params.clone().or_else(|| group.and_then(|g| g.params.clone())).unwrap_or_default();
    let u = (flat_at(&s.gear, &s.markers) - level_db) / fit.span_db;
    fit.gain_db * curve_shape(fit.kind, fit.power.unwrap_or(own_exponent), u, Some(&params))
}

/// Puts the fitted gain, curve and full at of a result into `groups`. Returns how many groups it set.
pub fn apply_ear(s: &Settings, groups: &mut [VolumeGroup], result: &EarResult, kind: CurveKind) -> usize {
    let flat = flat_at(&s.gear, &s.markers);
    let mut n = 0;
    for row in ear_rows(s, &result.points, &result.names, kind) {
        let Some(g) = groups.iter_mut().find(|g| g.id == row.id) else { continue };
        let Some(fit) = row.fit.filter(|_| row.sendable) else { continue };
        let big = largest_gain_db(g);
        if big == 0.0 {
            continue;
        }
        let level = flat - fit.span_db;
        // "no boost" leaves a trace (0.1 dB): a group whose filters are all 0 could not be tuned again
        let tiny = fit.gain_db.abs() < 0.1;
        let gain = if tiny { 0.1 * big.signum() } else { fit.gain_db };
        let step = if tiny { 1000.0 } else { 10.0 };
        for f in &mut g.filters {
            f.gain_db = clamp(jround(((f.gain_db * gain) / big) * step) / step, -MAX_FILTER_DB, MAX_FILTER_DB);
        }
        g.curve = fit.kind;
        if let Some(power) = fit.power {
            g.power = power;
        }
        if let Some(mut params) = fit.params {
            params.exponent = None;
            g.params = Some(params);
        }
        match s.markers.iter().find(|m| (m.db - level).abs() <= 0.05) {
            Some(m) => {
                g.full_at_marker = Some(m.id.clone());
                g.full_at_level_db = None;
            }
            None => {
                g.full_at_level_db = Some(level);
                g.full_at_marker = None;
            }
        }
        g.full_at_db = fit.span_db;
        n += 1;
    }
    n
}

/// A change to the active profile's groups: the boost amount goes to 100% (the values are exact, not a share of them), and the
/// built-in profile moves to a new one.
pub fn change_groups(s: &mut Settings, new_profile_id: &str, change: impl FnOnce(&Settings, &mut [VolumeGroup])) {
    let mut groups = std::mem::take(&mut s.groups);
    let before = Settings { groups: groups.clone(), ..s.clone() };
    change(&before, &mut groups);
    s.groups = groups;
    s.boost_amount = 1.0;
    if s.profile_id == BUILTIN_ID {
        fork_builtin(s, new_profile_id);
    }
}

pub fn apply_ear_result(s: &mut Settings, result: &EarResult, kind: CurveKind, new_profile_id: &str) {
    change_groups(s, new_profile_id, |before, groups| {
        apply_ear(before, groups, result, kind);
    });
}

/// True when this profile's groups are what the result would make them.
pub fn ear_result_in_use(s: &Settings, result: &EarResult, kind: CurveKind) -> bool {
    let mut next = s.groups.clone();
    let canon = |gs: &[VolumeGroup]| {
        gs.iter()
            .map(|g| {
                let full = jround(full_at_db_of(g, &s.gear, &s.markers) * 100.0);
                (g.id.clone(), g.curve, g.power, g.params.clone(), full, g.filters.iter().map(|f| f.gain_db).collect::<Vec<_>>())
            })
            .collect::<Vec<_>>()
    };
    apply_ear(s, &mut next, result, kind) > 0 && canon(&next) == canon(&s.groups) && s.boost_amount == 1.0
}

/// Saves a result, the newest first.
pub fn keep_ear_result(s: &mut Settings, result: EarResult) {
    s.ear_results.retain(|r| r.id != result.id);
    s.ear_results.insert(0, result);
    s.ear_results.truncate(MAX_EAR_RESULTS);
}

// ---------- by comparing ----------
// Two versions are played against the sound at the loud volume, and every answer narrows how much boost a group needs. The
// model of one group: `most` dB at the quiet volume, nothing at the loud one, and a bend for the way between.

const BENDS: [f64; 6] = [0.5, 0.65, 0.8, 1.0, 1.25, 1.6];
const STEPS: u32 = 48;

fn gauss(x: f64, sd: f64) -> f64 {
    (-x * x / (2.0 * sd * sd)).exp()
}

/// `now`: the boost in use at the quiet volume, where the search starts. `largest`: the group's own gain.
pub fn first_guesses(now: f64, largest: f64) -> Vec<Guess> {
    let sign = if largest < 0.0 { -1.0 } else { 1.0 };
    let start = f64::max(0.0, now * sign);
    let top = f64::min(20.0, f64::max(8.0, f64::max(2.0 * largest.abs(), 1.5 * start)));
    let sd = f64::max(2.5, 0.4 * start);
    (0..=STEPS)
        .map(|i| (top * f64::from(i)) / f64::from(STEPS))
        .flat_map(|m| {
            BENDS.map(|bend| Guess { most: m * sign + 0.0, bend, w: gauss(m - start, sd) * gauss(bend.ln(), 0.35) })
        })
        .collect()
}

/// `at`: 0 at the loud volume, 1 at the quiet one.
pub fn guess_at(g: &Guess, at: f64) -> f64 {
    if at <= 0.0 { 0.0 } else { g.most * f64::min(1.0, at).powf(g.bend) }
}

/// The boost the answers point to, and how unsure it is.
pub fn best_at(guesses: &[Guess], at: f64) -> BestGuess {
    let (mut w, mut a, mut b) = (0.0, 0.0, 0.0);
    for g in guesses {
        let x = guess_at(g, at);
        w += g.w;
        a += g.w * x;
        b += g.w * x * x;
    }
    if !(w > 0.0) {
        return BestGuess { mean: 0.0, sd: 0.0 };
    }
    a /= w;
    BestGuess { mean: a, sd: f64::max(0.0, b / w - a * a).sqrt() }
}

/// Two versions either side of the best guess, as far apart as it is unsure: the smaller boost first.
pub fn versions(guesses: &[Guess], at: f64) -> Versions {
    let BestGuess { mean, sd } = best_at(guesses, at);
    let sign = if guesses.iter().any(|g| g.most < 0.0) { -1.0 } else { 1.0 };
    let d = clamp(1.1 * sd, 1.5, 5.0);
    let low = f64::max(0.0, mean * sign - d);
    Versions { a: low * sign + 0.0, b: (low + 2.0 * d) * sign }
}

/// How likely `answer` is when `right` is the boost that sounds right. Nobody answers perfectly, so no answer rules anything
/// out.
fn chance(answer: Answer, a: f64, b: f64, right: f64) -> f64 {
    let x = ((b - right).abs() - (a - right).abs()) / 1.8;
    let same = 0.4 * (-x * x).exp();
    if answer == Answer::Same {
        return 0.03 + 0.94 * same;
    }
    let for_a = 1.0 / (1.0 + (-1.6 * x).exp());
    0.03 + 0.94 * (1.0 - same) * if answer == Answer::A { for_a } else { 1.0 - for_a }
}

pub fn narrow(guesses: &[Guess], at: f64, a: f64, b: f64, answer: Answer) -> Vec<Guess> {
    let mut next: Vec<Guess> = guesses.iter().map(|g| Guess { w: g.w * chance(answer, a, b, guess_at(g, at)), ..*g }).collect();
    let sum: f64 = next.iter().map(|g| g.w).sum();
    for g in &mut next {
        g.w /= sum;
    }
    next
}

/// The questions: every group in turn, mostly at the quiet volume, where the boost matters most.
pub fn plan(groups: &[String]) -> Vec<Question> {
    let ats: &[f64] = if groups.len() > 3 { &[1.0, 0.5] } else { &[1.0, 1.0, 0.5, 1.0] };
    ats.iter().flat_map(|&at| groups.iter().map(move |group| Question { group: group.clone(), at })).collect()
}

/// About how much louder these filters make music, in dB.
pub fn louder_by_db(filters: &[Filter], sample_rate: f64) -> f64 {
    let freqs: Vec<f64> = (0..40).map(|i| 30.0 * 500f64.powf(f64::from(i) / 39.0)).collect();
    // what the ear gets of ordinary music in each band: about even up to 200 Hz, less above, weighted as in loudness measurements
    let db = combined_response_db(filters, &freqs, sample_rate);
    let (mut on, mut off) = (0.0, 0.0);
    for (&f, d) in freqs.iter().zip(db) {
        let w = (f * f / (f * f + 120.0 * 120.0)).powi(2) * if f > 1500.0 { 1.8 } else { 1.0 } * f64::min(1.0, (200.0 / f).powf(0.8));
        off += w;
        on += w * 10f64.powf(d / 10.0);
    }
    10.0 * f64::log10(on / off)
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::{default_settings, filter};

    /// Somebody who always picks the version nearer to `right` dB at the quiet volume.
    fn listen(right: f64, now: f64, largest: f64) -> f64 {
        let mut g = first_guesses(now, largest);
        let questions = plan(&["x".into()]);
        for q in questions.iter().chain(&questions) {
            let v = versions(&g, q.at);
            let want = right * q.at;
            let (da, db) = ((v.a - want).abs(), (v.b - want).abs());
            let answer = if (da - db).abs() < 0.5 { Answer::Same } else if da < db { Answer::A } else { Answer::B };
            g = narrow(&g, q.at, v.a, v.b, answer);
        }
        best_at(&g, 1.0).mean
    }

    #[test]
    fn the_answers_lead_to_the_boost_that_sounds_right() {
        for right in [3.0, 8.0, 12.0] {
            assert!((listen(right, 7.0, 8.0) - right).abs() < 2.0, "{right}");
        }
        assert!((listen(-6.0, -3.0, -4.0) + 6.0).abs() < 2.0);
    }

    #[test]
    fn nothing_at_the_loud_volume_and_never_the_other_way() {
        assert!(first_guesses(5.0, 8.0).iter().all(|g| guess_at(g, 0.0) == 0.0 && guess_at(g, 1.0) >= 0.0));
        let v = versions(&first_guesses(0.0, 6.0), 1.0);
        assert!(v.a >= 0.0 && v.b - v.a >= 3.0);
        let g = first_guesses(6.0, 8.0);
        let v = versions(&g, 1.0);
        assert!(best_at(&narrow(&g, 1.0, v.a, v.b, Answer::A), 1.0).mean < best_at(&g, 1.0).mean);
        assert_eq!(plan(&["a".into(), "b".into()]).iter().filter(|q| q.group == "b").count(), 4);
        let loud = |gain| louder_by_db(&[filter(60.0, 0.5, gain)], 48000.0);
        assert!(loud(0.0).abs() < 1e-6 && loud(10.0) > loud(5.0));
    }

    fn result() -> EarResult {
        let point = |level_db, name: &str, bass: f64, treble: f64| EarPoint {
            level_db,
            marker: None,
            name: name.into(),
            boosts: [("bass".to_string(), bass), ("treble".to_string(), treble)].into(),
        };
        EarResult {
            id: "e1".into(),
            name: None,
            at: 1.0,
            song: "A - B".into(),
            names: HashMap::new(),
            points: vec![point(62.0, "Quiet", 9.0, 4.0), point(80.0, "Normal", 3.0, 1.0)],
        }
    }

    #[test]
    fn a_result_goes_into_the_groups_and_the_builtin_forks() {
        let mut s = default_settings(60.0);
        let was = s.clone();
        let rows = ear_rows(&s, &result().points, &result().names, CurveKind::Power);
        assert_eq!(rows.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["bass", "treble"]);
        assert!(rows.iter().all(|r| r.sendable));
        assert!((ear_fit_at(&s, &rows[0], 62.0) - 9.0).abs() < 0.3);
        apply_ear_result(&mut s, &result(), CurveKind::Power, "n1");
        assert_eq!(s.profile_id, "n1");
        assert_eq!(s.profiles[0].groups, was.groups);
        assert!(ear_result_in_use(&s, &result(), CurveKind::Power));
        assert!(!ear_result_in_use(&was, &result(), CurveKind::Power));
        // the boost heard at the dots is the dots'
        let mut input = LevelInput {
            settings: s.clone(),
            system_volume_db: 0.0,
            track: None,
            sample_rate: 48000.0,
            silent: false,
            peak_db: None,
            no_cap: true,
            dac_db: None,
            boost_override: None,
        };
        let base = crate::math::compute_level(&input).level_db;
        input.system_volume_db = 62.0 - base;
        let r = crate::math::compute_level(&input);
        assert!((r.groups[0].boost_db - 9.0).abs() < 0.3, "{}", r.groups[0].boost_db);
        keep_ear_result(&mut s, result());
        keep_ear_result(&mut s, result());
        assert_eq!(s.ear_results.len(), 1);
    }
}
