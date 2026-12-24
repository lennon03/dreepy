//! All of the level and filter math (`shared/math.ts`). The only copy: the processor and the graphs use this.

use std::f64::consts::PI;

use crate::curves::{self, Dot, Key};
use crate::defaults::*;
use crate::types::*;
use crate::util::{clamp, num, round_to};

// ---------- Curves ----------

/// Shape of the boost against u (0..1): a factor of the max gain. `power` is the exponent.
pub fn curve_shape(kind: CurveKind, power: f64, u: f64, params: Option<&CurveParams>) -> f64 {
    let mut p = params.cloned().unwrap_or_default();
    p.exponent = Some(if num(power, 1.0) > 0.0 { num(power, 1.0) } else { 1.0 });
    curves::shape(kind, &p, num(u, 0.0))
}

/// How much more boost than at the quietest point the curve may reach below it: nobody listened there.
pub const EAR_BEYOND_DB: f64 = 3.0;

/// Fits a group's curve of type `kind` to a Set by ear result: the boost chosen at each level, gain * shape(u) with
/// u = clamp((flat - level) / (flat - quietest), 0, 1). Least squares in dB. Points at the same level are averaged. power /
/// params None = keep the group's own: only one point is below flat, or every boost is about 0 (gain 0). `floor_db`: a level
/// below the quietest point down to where the curve goes on, by at most `EAR_BEYOND_DB` more boost; gain_db and span_db are
/// then those of that end. None without points or when the quietest is not below flat.
pub fn ear_fit(points: &[LevelBoost], flat_db: f64, kind: CurveKind, floor_db: Option<f64>) -> Option<EarFit> {
    let mut sorted: Vec<LevelBoost> = points.iter().copied().filter(|p| p.level_db.is_finite() && p.boost.is_finite()).collect();
    sorted.sort_by(|a, b| a.level_db.total_cmp(&b.level_db));
    let mut pts: Vec<LevelBoost> = Vec::new();
    let mut i = 0;
    while i < sorted.len() {
        let level = sorted[i].level_db;
        let j = i + sorted[i..].iter().take_while(|p| p.level_db == level).count();
        let boost = sorted[i..j].iter().map(|p| p.boost).sum::<f64>() / (j - i) as f64;
        pts.push(LevelBoost { level_db: level, boost });
        i = j;
    }
    if pts.is_empty() || !flat_db.is_finite() || pts[0].level_db >= flat_db {
        return None;
    }
    let mut span_db = flat_db - pts[0].level_db;
    let mut fp: Vec<Dot> = pts.iter().map(|p| Dot { u: clamp((flat_db - p.level_db) / span_db, 0.0, 1.0), b: p.boost }).collect();
    let mut gain = clamp(fp[0].b, -20.0, 20.0);
    let mut power = None;
    let mut params: Option<CurveParams> = None;
    if fp.iter().all(|p| p.b.abs() < 0.05) {
        gain = 0.0;
    } else if fp.iter().filter(|p| p.u > 0.0).count() >= 2 {
        let fit = curves::fit_shape(kind, &fp, 20.0, true)?;
        gain = fit.gain;
        params = Some(fit.params.clone());
        // below the quietest point: to the floor, or to where it has grown by EAR_BEYOND_DB
        let most = clamp(gain.abs() + EAR_BEYOND_DB, 0.0, 20.0);
        let g = gain;
        let grown = |k: f64| g.abs() * curves::extend(kind, &fit.params, k).map_or(1.0, |e| e.0);
        let mut far = match floor_db {
            Some(floor) => f64::max(1.0, (flat_db - floor) / span_db),
            None => 1.0,
        };
        if !far.is_finite() || gain == 0.0 {
            far = 1.0;
        }
        if grown(far) > most {
            let mut lo = 1.0;
            for _ in 0..40 {
                let mid = (lo + far) / 2.0;
                if grown(mid) > most {
                    far = mid;
                } else {
                    lo = mid;
                }
            }
        }
        let on = if far > 1.02 { curves::extend(kind, &fit.params, far) } else { None };
        if let Some((factor, on_params)) = on {
            span_db = round_to(span_db * far, 10.0);
            gain *= factor;
            for (dot, p) in fp.iter_mut().zip(&pts) {
                dot.u = clamp((flat_db - p.level_db) / span_db, 0.0, 1.0);
            }
            params = Some(rounded_params(&on_params));
        }
        if kind == CurveKind::Power || kind == CurveKind::Classic {
            power = Some(params.as_ref().and_then(|p| p.exponent).unwrap_or(1.0));
        }
    }
    let gain_db = round_to(gain, 10.0);
    let used = params.clone().unwrap_or_default();
    let miss_db = fp.iter().map(|p| (gain_db * curves::shape(kind, &used, p.u) - p.b).abs()).fold(f64::NEG_INFINITY, f64::max);
    Some(EarFit { kind, gain_db: gain_db + 0.0, power, params, span_db, exact: miss_db <= 0.3, miss_db })
}

fn rounded_params(p: &CurveParams) -> CurveParams {
    let r = |v: Option<f64>| v.map(|v| round_to(v, 10000.0));
    CurveParams {
        exponent: r(p.exponent),
        offset: r(p.offset),
        out_offset: r(p.out_offset),
        decay: r(p.decay),
        center: r(p.center),
        gamma: r(p.gamma),
        smooth: r(p.smooth),
        threshold: r(p.threshold),
        lut: p.lut.clone(),
    }
}

/// The exponent a fit's shape is drawn with.
pub fn fit_exponent(params: &CurveParams) -> f64 {
    Key::Exponent.value(params)
}

// ---------- Filters ----------

/// RBJ coefficients (peaking, or a shelf with Q), not divided by a0: [b0, b1, b2, a0, a1, a2].
pub fn rbj(kind: Option<FilterType>, f0: f64, q: f64, gain_db: f64, sample_rate: f64) -> [f64; 6] {
    let a = 10f64.powf(gain_db / 40.0);
    let w0 = (2.0 * PI * f0) / sample_rate;
    let alpha = w0.sin() / (2.0 * q);
    let cw = w0.cos();
    match kind {
        None => [1.0 + alpha * a, -2.0 * cw, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cw, 1.0 - alpha / a],
        Some(t) => {
            // a high shelf is the low shelf mirrored
            let k = if t == FilterType::Lsq { 1.0 } else { -1.0 };
            let two = 2.0 * a.sqrt() * alpha;
            let (p, m) = (a + 1.0, a - 1.0);
            [
                a * (p - k * m * cw + two),
                k * 2.0 * a * (m - k * p * cw),
                a * (p - k * m * cw - two),
                p + k * m * cw + two,
                -k * 2.0 * (m + k * p * cw),
                p + k * m * cw - two,
            ]
        }
    }
}

/// A filter ready to be asked at many frequencies.
struct Response {
    c: [f64; 6],
    sample_rate: f64,
    nyquist: f64,
}

impl Response {
    fn of(filter: &Filter, sample_rate: f64) -> Option<Self> {
        let g = num(filter.gain_db, 0.0);
        if g == 0.0 || !filter.enabled {
            return None;
        }
        let nyquist = sample_rate / 2.0;
        let f0 = clamp(num(filter.freq, 1000.0), 0.0, nyquist);
        let q = f64::max(num(filter.q, 1.0), 1e-3);
        Some(Self { c: rbj(filter.kind, f0, q, g, sample_rate), sample_rate, nyquist })
    }
    fn db(&self, freq: f64) -> f64 {
        let [b0, b1, b2, a0, a1, a2] = self.c;
        let w = (2.0 * PI * clamp(num(freq, 1000.0), 0.0, self.nyquist)) / self.sample_rate;
        let (s1, c1) = w.sin_cos();
        let (s2, c2) = (2.0 * w).sin_cos();
        let nr = b0 + b1 * c1 + b2 * c2;
        let ni = -(b1 * s1 + b2 * s2);
        let dr = a0 + a1 * c1 + a2 * c2;
        let di = -(a1 * s1 + a2 * s2);
        let (num2, den2) = (nr * nr + ni * ni, dr * dr + di * di);
        if !(den2 > 0.0) || !(num2 > 0.0) {
            return 0.0;
        }
        10.0 * (num2 / den2).log10()
    }
}

/// RBJ magnitude in dB.
pub fn filter_response_db(filter: &Filter, freq: f64, sample_rate: f64) -> f64 {
    Response::of(filter, sample_rate).map_or(0.0, |r| r.db(freq))
}

pub fn combined_response_db(filters: &[Filter], freqs: &[f64], sample_rate: f64) -> Vec<f64> {
    let rs: Vec<Response> = filters.iter().filter_map(|f| Response::of(f, sample_rate)).collect();
    freqs.iter().map(|&f| rs.iter().map(|r| r.db(f)).sum()).collect()
}

pub fn log_freqs(n: u32, from: f64, to: f64) -> Vec<f64> {
    let count = n.max(2);
    let (a, b) = (from.ln(), to.ln());
    (0..count).map(|i| (a + ((b - a) * f64::from(i)) / f64::from(count - 1)).exp()).collect()
}

/// Interpolate in log frequency; held flat outside the data.
pub fn interpolate_curve(points: &[CurvePoint], freqs: &[f64]) -> Vec<f64> {
    let mut pts: Vec<CurvePoint> = points.iter().copied().filter(|p| p.freq.is_finite() && p.db.is_finite() && p.freq > 0.0).collect();
    pts.sort_by(|a, b| a.freq.total_cmp(&b.freq));
    let Some((&first, &last)) = pts.first().zip(pts.last()) else {
        return vec![0.0; freqs.len()];
    };
    freqs
        .iter()
        .map(|&f| {
            if !(f > 0.0) || f <= first.freq {
                return first.db;
            }
            if f >= last.freq {
                return last.db;
            }
            let (mut lo, mut hi) = (0, pts.len() - 1);
            while hi - lo > 1 {
                let mid = (lo + hi) / 2;
                if pts[mid].freq <= f {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            let (a, b) = (pts[lo], pts[hi]);
            a.db + ((b.db - a.db) * (f / a.freq).ln()) / (b.freq / a.freq).ln()
        })
        .collect()
}

/// dB to add to the target so it sits on the measurement: mean(iem - target) over 300 Hz-3 kHz, log spaced.
pub fn target_shift(iem: &[CurvePoint], target: &[CurvePoint]) -> f64 {
    let fr = log_freqs(200, 300.0, 3000.0);
    let (a, b) = (interpolate_curve(iem, &fr), interpolate_curve(target, &fr));
    a.iter().zip(&b).map(|(x, y)| x - y).sum::<f64>() / fr.len() as f64
}

/// True when a tagger's clipping protection (as rsgain's -c p -m 0) held the gain back: it sits exactly on the peak limit.
pub fn is_gain_capped(gain_db: Option<f64>, peak: Option<f64>) -> bool {
    let (Some(gain), Some(peak)) = (gain_db, peak) else {
        return false;
    };
    if !(peak > 0.0) || gain < 0.0 {
        return false;
    }
    let peak_db = 20.0 * peak.log10();
    (gain + peak_db).abs() <= 0.02 || (gain == 0.0 && peak_db > 0.0)
}

// ---------- Level ----------

/// The most the boost amount can be: one and a half times the groups' own gains.
pub const MAX_BOOST_AMOUNT: f64 = 1.5;
/// The boost amount as a safe factor; anything unreadable counts as 1.
pub fn boost_amount_of(amount: f64) -> f64 {
    clamp(num(amount, 1.0), 0.0, MAX_BOOST_AMOUNT)
}

pub fn gear_name(kind: GearKind) -> &'static str {
    match kind {
        GearKind::Iem => "IEM",
        GearKind::Headphones => "Headphones",
        GearKind::Speakers => "Speakers",
    }
}

/// Gear without exact specs: what it adds so a song at the reference loudness (player 100%, no preamp) is
/// `ESTIMATED_WARN_DB` at the system volume warning. The system volume is taken as 20 log10(share), an approximation.
pub fn estimated_base_db(warn_percent: f64) -> f64 {
    ESTIMATED_WARN_DB - 20.0 * (f64::max(1.0, warn_percent) / 100.0).log10() - REFERENCE_LUFS
}

/// What the gear adds to the level: the reference when it is set up by ear, else the starting gain.
pub fn gear_base_db(gear: &Gear, warn_percent: f64) -> f64 {
    if gear.estimated {
        return estimated_base_db(warn_percent);
    }
    match gear.reference_db {
        Some(r) if gear.unknown => num(r, 0.0),
        _ => num(gear.starting_gain_db, 0.0),
    }
}

/// The system volume to count with while it cannot be read, dB. Estimated gear is anchored at the system volume warning, so it
/// counts as that: full player volume is then exactly the loudest level. Exact gear: 0 dB, the loudest case.
pub fn unread_system_db(s: &Settings) -> f64 {
    if s.gear.estimated { 20.0 * (f64::max(1.0, num(s.volume_warn_percent, 60.0)) / 100.0).log10() } else { 0.0 }
}

/// The markers, quietest first.
pub fn sorted_markers(markers: &[Marker]) -> Vec<Marker> {
    let mut m = markers.to_vec();
    m.sort_by(|a, b| a.db.total_cmp(&b.db));
    m
}

/// The loudest marker, or None without markers. It is not the volume cap.
pub fn loudest_db(markers: &[Marker]) -> Option<f64> {
    markers.iter().map(|m| m.db).reduce(f64::max)
}

/// The volume cap: the level a song of the reference loudness reaches at the system volume warning, player at 100%, no preamp.
pub fn volume_cap_db(s: &Settings) -> f64 {
    let warn = num(s.volume_warn_percent, 60.0);
    gear_base_db(&s.gear, warn) + 20.0 * (f64::max(1.0, warn) / 100.0).log10() + REFERENCE_LUFS
}

/// Quietest to loudest marker, for percentages. None unless two markers differ in level.
pub fn percent_range(markers: &[Marker]) -> Option<LevelRange> {
    let lo = markers.iter().map(|m| m.db).reduce(f64::min)?;
    let hi = loudest_db(markers)?;
    (markers.len() >= 2 && hi > lo).then_some(LevelRange { min_db: lo, max_db: hi })
}

/// The level at and above which nothing is boosted: a marker, or the user's own number.
pub fn flat_at(gear: &Gear, markers: &[Marker]) -> f64 {
    let m = gear.flat_at_marker.as_ref().and_then(|id| markers.iter().find(|x| &x.id == id));
    let own = num(gear.flat_at_db, 80.0);
    m.map_or(own, |m| num(m.db, own))
}

/// dB below flat where the group's boost is full: at its marker or its own level when that is below flat, else full_at_db.
pub fn full_at_db_of(g: &VolumeGroup, gear: &Gear, markers: &[Marker]) -> f64 {
    let at = match g.full_at_marker.as_ref().filter(|id| !id.is_empty()) {
        Some(id) => markers.iter().find(|x| &x.id == id).map(|m| m.db),
        None => g.full_at_level_db,
    };
    let d = at.map_or(0.0, |at| flat_at(gear, markers) - at);
    if d > 0.0 { d } else { num(g.full_at_db, 18.0) }
}

/// Where `level_db` lies in the user's range: 0 = quietest, 100 = loudest. Outside it goes below 0 or above 100.
pub fn level_percent(level_db: f64, range: LevelRange) -> f64 {
    let span = range.max_db - range.min_db;
    if span > 0.0 { ((level_db - range.min_db) / span) * 100.0 } else { 0.0 }
}

fn peak_boost_of(filters: &[Filter], sample_rate: f64) -> f64 {
    let rs: Vec<Response> = filters.iter().filter_map(|f| Response::of(f, sample_rate)).collect();
    if rs.is_empty() {
        return 0.0;
    }
    let limit = (sample_rate / 2.0) * 0.9999;
    let grid = log_freqs(1200, 10.0, 24000.0);
    let own = filters.iter().filter(|f| f.gain_db != 0.0 && f.enabled).map(|f| f.freq).filter(|f| *f > 0.0 && *f < limit);
    grid.iter()
        .copied()
        .filter(|f| *f < limit)
        .chain(own)
        .map(|f| rs.iter().map(|r| r.db(f)).sum::<f64>())
        .fold(0.0, f64::max)
}

/// The most a 5.1 song at full scale reaches once mixed to stereo (L + 0.707 C + 0.707 Ls), dBFS: 7.66.
pub fn mix_peak_db() -> f64 {
    20.0 * (1.0 + std::f64::consts::SQRT_2).log10()
}

/// The peak the clip cut keeps headroom for, as `compute_level` takes it: the song's true peak, or 0 dBFS where it is not
/// known or does not say what comes out (the loudness lab adds gain, a convolution reshapes the peaks). More than two
/// channels are mixed down, so `mix_peak_db` is taken while the song's peak is not known, and nothing lower where the chain
/// changes the peaks.
pub fn headroom_peak_db(peak_db: Option<f64>, chain: HeadroomChain) -> f64 {
    let fallback = if chain.multichannel { mix_peak_db() } else { 0.0 };
    let known = peak_db.map_or(fallback, |p| num(p, fallback));
    if !(chain.lab_gain || chain.convolution) {
        return known;
    }
    if chain.multichannel { f64::max(0.0, known) } else { 0.0 }
}

pub fn compute_level(input: &LevelInput) -> MathResult {
    let s = &input.settings;
    let sample_rate = if num(input.sample_rate, 48000.0) > 0.0 { num(input.sample_rate, 48000.0) } else { 48000.0 };
    let gear = &s.gear;

    // Song and ReplayGain
    let track = input.track;
    let track_gain = track.and_then(|t| t.track_gain_db).filter(|g| g.is_finite());
    // A measured loudness wins: a capped gain does not say how loud the song is.
    let song_loudness = match track_gain {
        Some(g) => track.and_then(|t| t.loudness_lufs).filter(|l| l.is_finite()).unwrap_or(REFERENCE_LUFS - g),
        None => FALLBACK_LOUDNESS,
    };
    // ReplayGain is always on: the preamp plus the song's track gain (a fixed guess only when none could be measured)
    let replay_gain = num(s.preamp_db, 0.0) + track_gain.unwrap_or(FALLBACK_GAIN_DB);

    let player_volume_db = clamp(num(s.player_volume_db, PLAYER_MIN_DB), PLAYER_MIN_DB, 0.0);
    let row = |id: &str, label: &str, db: f64| LevelRow { id: id.into(), label: label.into(), db };
    let gear_row = if gear.estimated {
        row("estimated", "Estimated gear", estimated_base_db(num(s.volume_warn_percent, 60.0)))
    } else if let Some(r) = gear.reference_db.filter(|_| gear.unknown) {
        row("reference", "Set up by ear", num(r, 0.0))
    } else {
        row("startingGain", "Starting gain", num(gear.starting_gain_db, 0.0))
    };
    let mut rows = vec![
        gear_row,
        row("windows", "System volume", num(input.system_volume_db, 0.0)),
        row("player", "Player volume", player_volume_db),
        row("song", "Song loudness", song_loudness),
        row("replayGain", "ReplayGain + preamp", replay_gain),
    ];
    let mut level_db: f64 = rows.iter().map(|r| r.db).sum();

    // Volume cap: the level never goes past what the system volume warning gives
    let max_db = if input.no_cap { f64::INFINITY } else { volume_cap_db(s) };
    let cap_cut_db = if level_db > max_db { max_db - level_db } else { 0.0 };
    if cap_cut_db < 0.0 {
        rows.push(row("cap", "Volume cap", cap_cut_db));
        level_db = max_db;
    }

    // After the cap: the DAC turns down what was cut, and no limit comes from its dB
    if let Some(dac) = input.dac_db.filter(|d| d.is_finite()) {
        level_db += dac - rows[1].db;
        rows[1].db = dac;
    }

    // Distance below flat
    let below_flat_db = f64::max(0.0, flat_at(gear, &s.markers) - level_db);

    // Groups
    let volume_on = s.eq_enabled && s.volume_eq_enabled;
    // an override (Set by ear) is what the user hears, so it is not scaled
    let amount = boost_amount_of(s.boost_amount) * clamp(s.boost_ease.map_or(1.0, |e| num(e, 1.0)), 0.0, 1.0);
    let groups: Vec<GroupResult> = s
        .groups
        .iter()
        .map(|g| {
            let full_at = full_at_db_of(g, gear, &s.markers);
            let u = if below_flat_db <= 0.0 {
                0.0
            } else if full_at > 0.0 {
                clamp(below_flat_db / full_at, 0.0, 1.0)
            } else {
                1.0
            };
            let power = num(g.power, 1.0);
            let mut shaped = curve_shape(g.curve, power, u, g.params.as_ref());
            let mut boost_factor = shaped * amount; // scale of the stored gains
            let largest = g
                .filters
                .iter()
                .fold(0.0f64, |m, f| if f.enabled && num(f.gain_db, 0.0).abs() > m.abs() { num(f.gain_db, 0.0) } else { m });
            let mut boost_db = largest * shaped * amount;

            let explicit = input.boost_override.as_ref().and_then(|o| o.get(&g.id)).copied().filter(|v| v.is_finite());
            if let Some(explicit) = explicit {
                boost_db = explicit;
                boost_factor = if largest != 0.0 { explicit / largest } else { 0.0 };
                shaped = boost_factor;
            }

            let on = volume_on && g.enabled;
            GroupResult {
                id: g.id.clone(),
                name: g.name.clone(),
                curve: g.curve,
                power,
                u,
                shaped,
                boost_db: if on { boost_db } else { 0.0 },
                filters: g
                    .filters
                    .iter()
                    .map(|f| Filter {
                        freq: f.freq,
                        q: f.q,
                        kind: f.kind,
                        gain_db: if on && f.enabled { num(f.gain_db, 0.0) * boost_factor } else { 0.0 },
                        enabled: true,
                    })
                    .collect(),
            }
        })
        .collect();

    let fixed: Vec<Filter> = if s.eq_enabled && s.fixed_enabled {
        s.fixed_filters
            .iter()
            .map(|f| Filter { freq: f.freq, q: f.q, kind: f.kind, gain_db: if f.enabled { f.gain_db } else { 0.0 }, enabled: true })
            .collect()
    } else {
        Vec::new()
    };

    // Clip cut, one pass: only what the volume cap has not already cut, so only the larger of the two needs is met
    let all: Vec<Filter> = fixed.iter().chain(groups.iter().flat_map(|g| g.filters.iter())).copied().collect();
    let peak_boost_db = peak_boost_of(&all, sample_rate);
    let song_peak_db = input.peak_db.map_or(0.0, |p| num(p, 0.0));
    let clip_cut_db = f64::min(0.0, -(song_peak_db + peak_boost_db + replay_gain + player_volume_db + cap_cut_db)) + 0.0;

    MathResult {
        rows,
        level_db,
        below_flat_db,
        groups,
        fixed,
        replay_gain_db: replay_gain,
        player_volume_db,
        peak_boost_db,
        clip_cut_db,
        final_level_db: level_db + clip_cut_db,
        silent: input.silent,
        cap_cut_db,
    }
}

/// The same result without the boost and the equalizer ("Hold for original"): every filter at 0 dB, everything else as it
/// was, so it is never louder than what played and no level moves. The filters stay in place, so the chain only ramps gains.
pub fn original_level(mut r: MathResult) -> MathResult {
    for f in &mut r.fixed {
        f.gain_db = 0.0;
    }
    for g in &mut r.groups {
        g.boost_db = 0.0;
        for f in &mut g.filters {
            f.gain_db = 0.0;
        }
    }
    r.peak_boost_db = 0.0;
    r
}

#[cfg(test)]
#[path = "math_tests.rs"]
mod tests;
