//! What the settings page works out that needs no window: the player volume's curve, how levels are shown, markers, Set by
//! ear's draft and the undo of a change.

use std::collections::HashMap;

use dreepy_core::{
    EarPoint, EarResult, Filter, Marker, Settings, VolumeGroup, flat_at_db, percent_range,
    sorted_markers,
};

use super::session::Shares;

// ---------- the player volume ----------

// The curve of upstream's volume control (`playback/thread/device_controller.rs`): slider position to linear gain.
const LN_50: f64 = 3.912_023_005_43;
const LINEAR: f64 = 0.295_751_527_165;

pub fn gain_of_slider(v: f64) -> f64 {
    if v >= 0.99 {
        1.0
    } else if v > 0.1 {
        (LN_50 * v).exp() / 50.0
    } else {
        v.max(0.0) * LINEAR
    }
}

/// The slider position whose gain is `db`; -60 dB and below is silence.
pub fn slider_for_db(db: f64) -> f64 {
    if db >= 0.0 {
        return 1.0;
    }
    if db <= -60.0 {
        return 0.0;
    }
    let gain = 10f64.powf(db / 20.0);
    if gain > gain_of_slider(0.100_001) {
        // just under 0.99: from there on the slider is full
        ((50.0 * gain).ln() / LN_50).min(0.989_999)
    } else {
        (gain / LINEAR).min(0.1)
    }
}

// ---------- numbers ----------

/// The place of a frequency on the graphs' logarithmic axis: 0 at 20 Hz, 1 at 20 kHz.
pub fn log_x(freq: f64) -> f64 {
    (freq / 20.0).ln() / 1000f64.ln()
}

/// A round step that cuts `span` into about `target` parts (`web/eq/util.ts`).
pub fn nice_step(span: f64, target: f64) -> f64 {
    let raw = span / target;
    let mag = 10f64.powf(raw.log10().floor());
    let n = raw / mag;
    mag * if n < 1.5 {
        1.0
    } else if n < 3.5 {
        2.0
    } else if n < 7.5 {
        5.0
    } else {
        10.0
    }
}

/// A number as typed into a field; a comma is a decimal point.
pub fn parse_number(text: &str) -> Option<f64> {
    let t = text.trim().replace(',', ".");
    let digits = t.strip_prefix(['-', '+']).unwrap_or(&t);
    let valid = digits.chars().any(|c| c.is_ascii_digit())
        && digits.chars().all(|c| c.is_ascii_digit() || c == '.');
    valid.then(|| t.parse().ok()).flatten()
}

/// A field's number: at most `decimals`, without trailing zeros.
pub fn shown_number(v: f64, decimals: i32) -> String {
    format!("{}", round_to(v, decimals))
}

pub fn round_to(v: f64, decimals: i32) -> f64 {
    let k = 10f64.powi(decimals);
    (v * k).round() / k + 0.0
}

pub fn signed_db(db: f64) -> String {
    let db = if db.abs() < 0.05 { 0.0 } else { db };
    format!("{}{db:.1} dB", if db > 0.0 { "+" } else { "" })
}

/// Quietest marker to flat: the range a level's percentage runs over (`web/eq/util.ts`, levelRange).
pub fn level_range(s: &Settings) -> (f64, f64) {
    let flat = flat_at_db(s.clone());
    match percent_range(s.markers.clone()) {
        None => (flat - 40.0, flat),
        Some(r) if flat > r.min_db => (r.min_db, flat),
        Some(r) => (r.min_db, r.max_db),
    }
}

pub fn percent_of(db: f64, s: &Settings) -> f64 {
    let (lo, hi) = level_range(s);
    (db - lo) / (hi - lo) * 100.0
}

/// A level as the user sees it.
pub fn level_text(db: f64, s: &Settings) -> String {
    let p = percent_of(db, s).round();
    if p < 0.0 {
        "Below 0%".into()
    } else if p > 100.0 {
        "Over 100%".into()
    } else {
        format!("{}%", p + 0.0)
    }
}

/// Where the fits and the Magic finder go down to: the margin under the quietest marker.
pub fn low_db(s: &Settings) -> f64 {
    let flat = flat_at_db(s.clone());
    let low = s
        .markers
        .iter()
        .map(|m| m.db)
        .reduce(f64::min)
        .map_or(flat - 40.0, |l| l - s.low_margin_db);
    low.min(flat - 5.0)
}

// ---------- a group's boost ----------

/// The gain of the group's strongest filter that is on.
pub fn strongest_gain(g: &VolumeGroup) -> f64 {
    g.filters.iter().fold(0.0, |m, f| {
        if f.enabled && f.gain_db.abs() > m.abs() {
            f.gain_db
        } else {
            m
        }
    })
}

/// Sets the strongest filter of group `id` to `to` dB; the others keep their share of it (`web/eq/GroupSlider.svelte`).
/// `had`: the shares of the last move, which stay while the gains are the ones it wrote.
pub fn set_group_boost(s: &mut Settings, id: &str, to: f64, had: Option<Shares>) -> Option<Shares> {
    // an "amount" an older version left in effect goes into the gains first
    dreepy_core::profiles::fold_amount(
        &mut s.groups,
        &mut s.boost_amount,
        &mut s.volume_eq_enabled,
        true,
    );
    let g = s.groups.iter_mut().find(|g| g.id == id)?;
    let gains: Vec<f64> = g.filters.iter().map(|f| f.gain_db).collect();
    let big = strongest_gain(g);
    let shares = had.filter(|k| k.wrote == gains).unwrap_or_else(|| Shares {
        wrote: Vec::new(),
        of: gains
            .iter()
            .map(|x| if big == 0.0 { 1.0 } else { x / big })
            .collect(),
        sign: if big < 0.0 { -1.0 } else { 1.0 },
    });
    for (f, share) in g.filters.iter_mut().zip(&shares.of) {
        f.gain_db = round_to(to * share, 1).clamp(-20.0, 20.0);
    }
    Some(Shares {
        wrote: g.filters.iter().map(|f| f.gain_db).collect(),
        ..shares
    })
}

// ---------- markers ----------

pub const MAX_MARKERS: usize = 20;
const LOWEST: f64 = -20.0;
const HIGHEST: f64 = 120.0;

/// Where a marker may be: the loudest stays above the others, and the others below it.
pub fn marker_bounds(markers: &[Marker], id: &str) -> (f64, f64) {
    let list = sorted_markers(markers.to_vec());
    let Some(top) = list.last() else {
        return (LOWEST, HIGHEST);
    };
    if top.id == id {
        let lo = list
            .len()
            .checked_sub(2)
            .map_or(LOWEST, |i| list[i].db + 1.0);
        (lo.min(HIGHEST), HIGHEST)
    } else {
        (LOWEST, (top.db - 1.0).max(LOWEST))
    }
}

/// A new marker in the widest gap, else below the quietest.
pub fn add_marker(markers: &mut Vec<Marker>, id: String) {
    if markers.len() >= MAX_MARKERS {
        return;
    }
    let v = sorted_markers(markers.clone());
    let mut db = v.first().map_or(67.0, |m| m.db - 3.0);
    let mut widest = 2.0 - 1e-9;
    for pair in v.windows(2) {
        if pair[1].db - pair[0].db > widest {
            widest = pair[1].db - pair[0].db;
            db = ((pair[1].db + pair[0].db) / 2.0).round();
        }
    }
    markers.push(Marker {
        id,
        name: "New marker".into(),
        db: db.max(LOWEST),
    });
}

/// Removes a marker without changing the sound: what referred to it keeps the value it had.
pub fn remove_marker(s: &mut Settings, id: &str) {
    let flat = flat_at_db(s.clone());
    let before = s.clone();
    for g in &mut s.groups {
        if g.full_at_marker.as_deref() == Some(id) {
            let below = dreepy_core::full_at_db(g.clone(), before.clone()).clamp(0.01, 200.0);
            g.full_at_db = below;
            g.full_at_level_db = Some(flat - below);
            g.full_at_marker = None;
        }
    }
    if s.gear.flat_at_marker.as_deref() == Some(id) {
        s.gear.flat_at_db = flat.clamp(-100.0, 300.0);
        s.gear.flat_at_marker = None;
    }
    s.markers.retain(|m| m.id != id);
}

// ---------- Set by ear ----------

pub const MAX_DOTS: usize = 20;

/// An unfinished Set by ear: the dots, and the sliders moved at a level that are not plotted yet.
#[derive(Debug, Clone, Default)]
pub struct Draft {
    /// The id of the saved result this draft goes into.
    pub editing: Option<String>,
    pub song: String,
    /// Quietest first.
    pub points: Vec<EarPoint>,
    pub touched: Option<(f64, HashMap<String, f64>)>,
}

const SAME_LEVEL_DB: f64 = 0.5;

impl Draft {
    pub fn dot_at(&self, level: f64) -> Option<&EarPoint> {
        self.points
            .iter()
            .find(|p| (p.level_db - level).abs() < SAME_LEVEL_DB)
    }

    /// The boosts the sliders were moved to at this level.
    pub fn touched_at(&self, level: f64) -> Option<&HashMap<String, f64>> {
        self.touched
            .as_ref()
            .filter(|(at, _)| (at - level).abs() < SAME_LEVEL_DB)
            .map(|(_, boosts)| boosts)
    }

    /// What is heard at `level`: the sliders, else the dot there, else `curve` (through the dots, or the boost in use).
    pub fn sound_at(
        &self,
        level: f64,
        groups: &[String],
        curve: impl Fn(&str) -> f64,
    ) -> HashMap<String, f64> {
        let touched = self.touched_at(level);
        let dot = self.dot_at(level);
        groups
            .iter()
            .map(|id| {
                let v = touched
                    .and_then(|t| t.get(id))
                    .or_else(|| dot.and_then(|d| d.boosts.get(id)))
                    .copied()
                    .unwrap_or_else(|| round_to(curve(id), 1));
                (id.clone(), if v.is_finite() { v } else { 0.0 })
            })
            .collect()
    }

    /// The sliders hold something that no dot has.
    pub fn moved(&self, level: f64) -> bool {
        match (self.touched_at(level), self.dot_at(level)) {
            (Some(t), Some(d)) => t.iter().any(|(id, v)| d.boosts.get(id) != Some(v)),
            (Some(_), None) => true,
            (None, _) => false,
        }
    }

    /// Adds a dot at `level` with what is heard; a dot at the same level is replaced.
    pub fn plot(
        &mut self,
        level: f64,
        sound: HashMap<String, f64>,
        name: String,
        marker: Option<String>,
    ) {
        let mut boosts = self
            .dot_at(level)
            .map(|d| d.boosts.clone())
            .unwrap_or_default();
        let replaces = self.dot_at(level).is_some();
        if !replaces && self.points.len() >= MAX_DOTS {
            return;
        }
        boosts.extend(sound);
        self.points
            .retain(|p| (p.level_db - level).abs() >= SAME_LEVEL_DB);
        self.points.push(EarPoint {
            level_db: level,
            marker,
            name,
            boosts,
        });
        self.points
            .sort_by(|a, b| a.level_db.total_cmp(&b.level_db));
        self.touched = None;
    }

    /// Dots counted for finishing: what is set now is plotted then.
    pub fn count(&self, level: f64) -> usize {
        self.points.len() + usize::from(self.moved(level) && self.dot_at(level).is_none())
    }
}

/// The slider range of a group's boost.
pub fn ear_range(group: &VolumeGroup) -> (f64, f64) {
    let big = group
        .filters
        .iter()
        .fold(0.0, |m, f| f64::max(m, f.gain_db.abs()));
    let ext = f64::max(6.0, big * 2.0);
    if dreepy_core::largest_gain_db(group.clone()) < 0.0 {
        (-ext, f64::min(3.0, ext / 4.0))
    } else {
        (f64::max(-3.0, -ext / 4.0), ext)
    }
}

pub fn ear_names(s: &Settings) -> HashMap<String, String> {
    s.groups
        .iter()
        .map(|g| (g.id.clone(), g.name.clone()))
        .collect()
}

pub fn result_label(r: &EarResult) -> String {
    if let Some(name) = r.name.as_ref().filter(|n| !n.is_empty()) {
        return name.clone();
    }
    let date = chrono::DateTime::from_timestamp_millis(r.at as i64)
        .map(|d| {
            d.with_timezone(&chrono::Local)
                .format("%-d %b %Y %H:%M")
                .to_string()
        })
        .unwrap_or_default();
    if r.song.is_empty() {
        date
    } else {
        format!("{date} · {}", r.song)
    }
}

// ---------- the graphs by volume (`web/eq/graphScale.ts`) ----------

/// (low, top, step) of the dB axis: 0 to +12 whatever the boost; more only when a boost is larger, below 0 only for cuts.
pub fn db_scale(values: impl IntoIterator<Item = f64>) -> (f64, f64, f64) {
    let (min, max) = values
        .into_iter()
        .filter(|v| v.is_finite())
        .fold((0.0_f64, 0.0_f64), |(a, z), v| (a.min(v), z.max(v)));
    let top = [12.0, 15.0, 20.0, 30.0]
        .into_iter()
        .find(|t| max <= t + 0.05)
        .unwrap_or_else(|| (max / 10.0).ceil() * 10.0);
    let step = if top == 12.0 {
        3.0
    } else if top >= 30.0 {
        10.0
    } else {
        5.0
    };
    let low = if min < -0.05 {
        -((-min - 0.05) / step).ceil() * step
    } else {
        0.0
    };
    (low, top, step)
}

/// A boost as written above the graphs: "+9.7", "−2.0", "0".
pub fn boost_text(v: f64) -> String {
    if !v.is_finite() {
        "-".into()
    } else if v.abs() < 0.05 {
        "0".into()
    } else {
        format!("{}{:.1}", if v > 0.0 { "+" } else { "−" }, v.abs())
    }
}

pub fn axis_db(v: f64) -> String {
    let v = round_to(v, 1);
    if v > 0.0 {
        format!("+{v}")
    } else if v < 0.0 {
        format!("−{}", -v)
    } else {
        "0".into()
    }
}

/// A marker's name placed under an axis: which mark, what is written, its centre and its row.
#[derive(Debug, Clone, PartialEq)]
pub struct Name {
    pub mark: usize,
    pub text: String,
    pub x: f32,
    pub row: usize,
}

/// Which marker names are written: at most two rows, centred under their place and kept between `left` and `right`. The
/// current one goes first, then the loudest, the quietest and the others. `marks` are quietest first, (name, x).
pub fn fit_names(
    marks: &[(String, f32)],
    current: Option<usize>,
    left: f32,
    right: f32,
    cut: usize,
) -> Vec<Name> {
    let n = marks.len();
    let order = current
        .into_iter()
        .chain(n.checked_sub(1))
        .chain((n > 0).then_some(0))
        .chain(0..n);
    let mut put: Vec<(Name, f32)> = Vec::new();
    let mut seen = vec![false; n];
    for i in order {
        if i >= n || std::mem::replace(&mut seen[i], true) {
            continue;
        }
        let (name, at) = &marks[i];
        let text = if name.chars().count() > cut {
            format!("{}…", name.chars().take(cut - 1).collect::<String>())
        } else {
            name.clone()
        };
        let half = text.chars().count() as f32 * 3.35 + 2.0;
        let x = at.max(left + half).min(right - half);
        let row = (0..2).find(|r| {
            put.iter()
                .all(|(q, qh)| q.row != *r || (q.x - x).abs() > qh + half + 8.0)
        });
        if let Some(row) = row {
            put.push((
                Name {
                    mark: i,
                    text,
                    x,
                    row,
                },
                half,
            ));
        }
    }
    let mut out: Vec<Name> = put.into_iter().map(|(n, _)| n).collect();
    out.sort_by_key(|n| n.mark);
    out
}

/// How near a drag of "Full below" has to come to a marker to take it, in percent.
const SNAP: f64 = 2.0;

/// The marker a move of "Full below" from `from` to `to` (both in percent) lands on (`web/eq/fullAt.ts`). A drag takes
/// the nearest one within reach; a key takes the first it steps onto or over, so the next press leaves it again.
pub fn snap_mark(from: f64, to: f64, marks: &[(String, f64)], by_key: bool) -> Option<String> {
    let way = if to == from {
        0.0
    } else {
        (to - from).signum()
    };
    let near = marks.iter().filter(|(_, at)| {
        if by_key {
            (at - from) * way > 1e-6 && (to - at) * way > -1e-6
        } else {
            (at - to).abs() <= SNAP
        }
    });
    near.min_by(|a, b| {
        let key = |at: f64| if by_key { at * way } else { (at - to).abs() };
        key(a.1).total_cmp(&key(b.1))
    })
    .map(|m| m.0.clone())
}

/// The marker last passed going up. `dbs` are quietest first.
pub fn passed_mark(dbs: &[f64], db: f64) -> Option<usize> {
    dbs.iter().rposition(|m| db >= m - 0.05)
}

fn lowest(s: &Settings) -> f64 {
    let low = s.markers.iter().map(|m| m.db).reduce(f64::min);
    low.map_or_else(|| flat_at_db(s.clone()) - 40.0, |l| l - s.low_margin_db)
}

/// The levels the preview's slider runs over: up to flat, or the volume limit when that is lower.
pub fn preview_range(s: &Settings) -> (f64, f64) {
    let low = lowest(s);
    let hi = dreepy_core::volume_cap_db(s.clone()).min(flat_at_db(s.clone()).max(low + 5.0));
    (low.min(hi - 5.0), hi)
}

/// The levels the plot by volume shows: up to flat.
pub fn chart_range(s: &Settings) -> (f64, f64) {
    let flat = flat_at_db(s.clone());
    (lowest(s).min(flat - 5.0), flat)
}

/// The plot's range grows to hold the levels shown outside it, by at most 3 dB, and without a jump at the edge.
pub fn grown_range((lo, hi): (f64, f64), at: impl IntoIterator<Item = f64>) -> (f64, f64) {
    at.into_iter()
        .filter(|v| v.is_finite())
        .fold((lo, hi), |(a, b), v| {
            let a = if v < lo {
                a.min(v - (lo - v).min(3.0))
            } else {
                a
            };
            let b = if v > hi {
                b.max(v + (v - hi).min(3.0))
            } else {
                b
            };
            (a, b)
        })
}

// ---------- the Equalizer page's history ----------

/// What its undo and redo put back.
#[derive(Debug, Clone, PartialEq)]
pub struct EqSnapshot {
    pub groups: Vec<VolumeGroup>,
    pub fixed: Vec<Filter>,
    pub preamp_db: f64,
}

const MAX_STEPS: usize = 50;

#[derive(Debug, Default)]
pub struct History {
    /// The profile it belongs to.
    pub profile: Option<String>,
    /// A change that waits to be recorded.
    pub pending: Option<EqSnapshot>,
    done: Vec<EqSnapshot>,
    undone: Vec<EqSnapshot>,
}

impl History {
    pub fn restart(&mut self, profile: String, now: EqSnapshot) {
        *self = History {
            profile: Some(profile),
            done: vec![now],
            ..History::default()
        };
    }

    pub fn current(&self) -> Option<&EqSnapshot> {
        self.done.last()
    }

    pub fn can_undo(&self) -> bool {
        self.done.len() > 1
    }

    pub fn can_redo(&self) -> bool {
        !self.undone.is_empty()
    }

    pub fn record(&mut self, now: EqSnapshot) {
        self.pending = None;
        if self.done.last() == Some(&now) {
            return;
        }
        self.done.push(now);
        if self.done.len() > MAX_STEPS {
            self.done.remove(0);
        }
        self.undone.clear();
    }

    /// The state before the one in `now`.
    pub fn undo(&mut self, now: EqSnapshot) -> Option<EqSnapshot> {
        self.record(now);
        if !self.can_undo() {
            return None;
        }
        self.undone.extend(self.done.pop());
        self.done.last().cloned()
    }

    pub fn redo(&mut self) -> Option<EqSnapshot> {
        let next = self.undone.pop()?;
        self.pending = None;
        self.done.push(next.clone());
        Some(next)
    }
}

// ---------- undo of a change to the groups ----------

/// The sound before and after a change (Magic finder, Set by ear), so it can be put back while nothing else changed it.
#[derive(Debug, Clone)]
pub struct Undo {
    pub before: Settings,
    pub after: Settings,
}

impl Undo {
    pub fn possible(&self, now: &Settings) -> bool {
        now.profile_id == self.after.profile_id && now.groups == self.after.groups
    }

    /// The settings with the groups and profile from before; saved results stay.
    pub fn apply(&self, now: &Settings) -> Settings {
        let mut s = self.before.clone();
        s.ear_results = now.ear_results.clone();
        s
    }
}

/// The share of a raised boost to start with, so that a change never jumps louder: 1 when nothing rises by more than 1 dB.
pub fn ease_share(before: &[(String, f64)], after: &[(String, f64)]) -> f64 {
    after.iter().fold(1.0, |share, (id, db)| {
        let was = before
            .iter()
            .find(|(i, _)| i == id)
            .map_or(0.0, |(_, v)| v.max(0.0));
        if *db > was + 1.0 {
            f64::min(share, was / db)
        } else {
            share
        }
    })
}

/// The dB the sidebar picture's scale must reach above its line, and (in the smaller room under it) below: 12 at least,
/// in steps of 6. `base` and `top`: the line and the top, % from the top.
pub fn graph_span(total: &[f64], base: f64, top: f64) -> f64 {
    let up = total.iter().copied().fold(0.0, f64::max);
    let down = total.iter().map(|d| -d).fold(0.0, f64::max);
    let need = f64::max(up, down * (base - top) / (100.0 - base - top));
    f64::max(12.0, (need / 6.0 - 0.01).ceil() * 6.0)
}

/// The groups' colours at one frequency, each weighed by how much it does there. `at`: (0xRRGGBB, dB).
pub fn group_mix(at: &[(u32, f64)]) -> u32 {
    let weight = |db: f64| db.abs().powi(4);
    let sum: f64 = at.iter().map(|a| weight(a.1)).sum();
    if sum <= 1e-9 {
        return at.first().map_or(0, |a| a.0);
    }
    [16u32, 8, 0].iter().fold(0, |mixed, &shift| {
        let part: f64 = at
            .iter()
            .map(|a| weight(a.1) * f64::from((a.0 >> shift) & 0xff))
            .sum();
        mixed | (((part / sum).round() as u32) << shift)
    })
}

/// "+4.2 dB", "0 dB", "-3 dB".
pub fn signed_amount(db: f64) -> String {
    let v = if db.abs() < 0.05 {
        0.0
    } else {
        round_to(db, 1)
    };
    format!("{}{} dB", if v > 0.0 { "+" } else { "" }, v)
}

#[cfg(test)]
mod tests {
    use super::*;
    use dreepy_core::default_settings;

    #[test]
    fn the_slider_position_gives_back_the_level() {
        assert_eq!(slider_for_db(0.0), 1.0);
        assert_eq!(slider_for_db(-80.0), 0.0);
        for db in [-55.0, -40.0, -30.0, -12.0, -6.0, -1.0] {
            let got = 20.0 * gain_of_slider(slider_for_db(db)).log10();
            assert!((got - db).abs() < 0.05, "{got} {db}");
        }
        // the curve has no position between -0.34 dB and full: never louder than asked
        assert!(20.0 * gain_of_slider(slider_for_db(-0.2)).log10() < -0.2);
    }

    #[test]
    fn levels_are_shown_over_the_marker_range() {
        let s = default_settings(Some(100.0));
        assert_eq!(level_text(50.0, &s), "0%");
        assert_eq!(level_text(90.0, &s), "100%");
        assert_eq!(level_text(70.0, &s), "50%");
        assert_eq!(level_text(20.0, &s), "Below 0%");
        assert_eq!(level_text(100.0, &s), "Over 100%");
    }

    #[test]
    fn a_removed_marker_leaves_the_sound_as_it_was() {
        let mut s = default_settings(Some(100.0));
        s.groups[0].full_at_marker = Some("low".into());
        let full = dreepy_core::full_at_db(s.groups[0].clone(), s.clone());
        let flat = flat_at_db(s.clone());
        remove_marker(&mut s, "low");
        remove_marker(&mut s, "max");
        assert_eq!(flat_at_db(s.clone()), flat);
        assert_eq!(
            dreepy_core::full_at_db(s.groups[0].clone(), s.clone()),
            full
        );
        assert!(s.markers.iter().all(|m| m.id != "low" && m.id != "max"));
    }

    #[test]
    fn a_groups_slider_keeps_the_shares_through_zero() {
        let mut s = default_settings(Some(100.0));
        let mut two = s.groups[0].filters[0];
        two.gain_db = 4.85;
        s.groups[0].filters.push(two);
        let k = set_group_boost(&mut s, "bass", 0.0, None);
        assert_eq!(s.groups[0].filters[1].gain_db, 0.0);
        set_group_boost(&mut s, "bass", 8.0, k);
        assert_eq!(s.groups[0].filters[0].gain_db, 8.0);
        assert_eq!(s.groups[0].filters[1].gain_db, 4.0);
    }

    #[test]
    fn the_graphs_axis_and_names() {
        assert_eq!(db_scale([9.7, 6.0]), (0.0, 12.0, 3.0));
        assert_eq!(db_scale([13.0, -0.5]), (-5.0, 15.0, 5.0));
        assert_eq!(db_scale([31.0]), (0.0, 40.0, 10.0));
        assert_eq!(boost_text(-2.0), "−2.0");
        let marks = [
            ("Quiet".to_string(), 10.0),
            ("Normal".to_string(), 14.0),
            ("Loud".to_string(), 18.0),
        ];
        let names = fit_names(&marks, None, 0.0, 400.0, 24);
        // two rows only: the loudest and the quietest show
        assert_eq!(names.iter().map(|n| n.mark).collect::<Vec<_>>(), [0, 2]);
        assert_eq!(passed_mark(&[50.0, 68.0], 60.0), Some(0));
        assert_eq!(grown_range((50.0, 90.0), [49.0, 100.0]), (48.0, 103.0));
    }

    #[test]
    fn full_below_takes_a_marker_it_comes_near() {
        let marks = [("quiet".to_string(), 45.0), ("normal".to_string(), 75.0)];
        let snap = |from, to, key| snap_mark(from, to, &marks, key);
        assert_eq!(snap(60.0, 46.5, false).as_deref(), Some("quiet"));
        assert_eq!(snap(60.0, 48.0, false), None);
        // a key takes the marker it steps onto, and the next press leaves it
        assert_eq!(snap(44.0, 45.0, true).as_deref(), Some("quiet"));
        assert_eq!(snap(45.0, 46.0, true), None);
        assert_eq!(snap(40.0, 80.0, true).as_deref(), Some("quiet"));
    }

    #[test]
    fn equalizer_history() {
        let at = |preamp_db| EqSnapshot {
            groups: Vec::new(),
            fixed: Vec::new(),
            preamp_db,
        };
        let mut h = History::default();
        h.restart("a".into(), at(0.0));
        assert!(!h.can_undo());
        h.record(at(1.0));
        // a change not recorded yet is undone as a step of its own
        assert_eq!(h.undo(at(2.0)), Some(at(1.0)));
        assert_eq!(h.undo(at(1.0)), Some(at(0.0)));
        assert_eq!(h.undo(at(0.0)), None);
        assert_eq!(h.redo(), Some(at(1.0)));
        h.record(at(5.0));
        assert!(!h.can_redo());
    }

    #[test]
    fn typed_numbers_and_axes() {
        assert_eq!(parse_number(" -3,5"), Some(-3.5));
        assert_eq!(parse_number("3 dB"), None);
        assert_eq!(parse_number("-"), None);
        assert_eq!(shown_number(2.0, 1), "2");
        assert_eq!(shown_number(0.701, 2), "0.7");
        assert_eq!(nice_step(12.0, 4.0), 2.0);
        assert!((log_x(20000.0) - 1.0).abs() < 1e-9);
    }

    #[test]
    fn markers_stay_in_order() {
        let mut s = default_settings(Some(100.0));
        assert_eq!(marker_bounds(&s.markers, "max"), (81.0, 120.0));
        assert_eq!(marker_bounds(&s.markers, "low"), (-20.0, 89.0));
        add_marker(&mut s.markers, "n".into());
        // the widest gap is 50..68
        assert_eq!(s.markers.last().unwrap().db, 59.0);
    }

    #[test]
    fn set_by_ear_draft() {
        let groups = vec!["bass".to_string()];
        let mut d = Draft::default();
        let curve = |_: &str| 2.04;
        assert_eq!(d.sound_at(70.0, &groups, curve)["bass"], 2.0);
        d.touched = Some((70.0, HashMap::from([("bass".to_string(), 5.0)])));
        assert!(d.moved(70.2));
        assert_eq!(d.count(70.0), 1);
        assert_eq!(d.sound_at(75.0, &groups, curve)["bass"], 2.0);
        let sound = d.sound_at(70.0, &groups, curve);
        d.plot(70.0, sound, "a".into(), None);
        d.plot(
            60.0,
            HashMap::from([("bass".to_string(), 8.0)]),
            "b".into(),
            None,
        );
        d.plot(
            60.2,
            HashMap::from([("bass".to_string(), 9.0)]),
            "c".into(),
            None,
        );
        assert_eq!(d.points.len(), 2);
        assert_eq!(d.points[0].boosts["bass"], 9.0);
        assert_eq!(d.sound_at(70.0, &groups, curve)["bass"], 5.0);
        assert!(!d.moved(70.0));
    }

    #[test]
    fn a_boost_that_rises_comes_in_from_where_it_was() {
        let a = |v: f64| vec![("bass".to_string(), v)];
        assert_eq!(ease_share(&a(3.0), &a(3.5)), 1.0);
        assert_eq!(ease_share(&a(3.0), &a(6.0)), 0.5);
        assert_eq!(ease_share(&a(0.0), &a(6.0)), 0.0);
        assert_eq!(ease_share(&a(6.0), &a(1.0)), 1.0);
    }

    #[test]
    fn undo_works_while_the_sound_is_as_it_was_left() {
        let before = default_settings(Some(100.0));
        let mut after = before.clone();
        after.groups[0].filters[0].gain_db = 3.0;
        let undo = Undo {
            before: before.clone(),
            after: after.clone(),
        };
        assert!(undo.possible(&after));
        assert_eq!(undo.apply(&after).groups, before.groups);
        after.groups[0].filters[0].gain_db = 4.0;
        assert!(!undo.possible(&after));
    }

    #[test]
    fn the_sidebar_picture_scales_and_colours() {
        assert_eq!(graph_span(&[0.0, 9.0], 68.0, 4.0), 12.0);
        assert_eq!(graph_span(&[13.0], 68.0, 4.0), 18.0);
        assert_eq!(graph_span(&[-9.0], 68.0, 4.0), 24.0);
        assert_eq!(group_mix(&[(0xff0000, 6.0), (0x0000ff, 0.0)]), 0xff0000);
        assert_eq!(group_mix(&[(0xff0000, 3.0), (0x0000ff, 3.0)]), 0x800080);
        assert_eq!(signed_amount(4.24), "+4.2 dB");
        assert_eq!(signed_amount(0.01), "0 dB");
        assert_eq!(signed_amount(-3.0), "-3 dB");
    }
}
