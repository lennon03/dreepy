//! Settings from storage, a file or an older web version, made safe (`shared/settings.ts`). Never panics.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use crate::defaults::*;
use crate::math::{MAX_BOOST_AMOUNT, boost_amount_of};
use crate::profiles::{self, fold_amount, fork_builtin, free_name};
use crate::spatial;
use crate::types::*;
use crate::util::clamp;

type Obj = Map<String, Value>;

fn fin(x: &Value) -> Option<f64> {
    x.as_f64().filter(|v| v.is_finite())
}
fn num(x: &Value, lo: f64, hi: f64, other: f64) -> f64 {
    fin(x).map_or(other, |v| clamp(v, lo, hi))
}
fn text(x: &Value, other: &str, max: usize) -> String {
    x.as_str().map_or_else(|| other.into(), |s| s.chars().take(max).collect())
}
fn flag(x: &Value) -> Option<bool> {
    x.as_bool()
}
fn get<'a>(o: &'a Obj, k: &str) -> &'a Value {
    o.get(k).unwrap_or(&Value::Null)
}

/// The usable entries of a list.
fn list<T>(x: &Value, max: usize, mut clean: impl FnMut(&Obj) -> Option<T>) -> Vec<T> {
    x.as_array().map_or_else(Vec::new, |a| a.iter().filter_map(Value::as_object).filter_map(&mut clean).take(max).collect())
}

/// The same, each with an id of its own: a second one with an id gets another, so nothing is dropped for it.
fn named<T>(x: &Value, max: usize, mut clean: impl FnMut(&Obj, String) -> Option<T>) -> Vec<T> {
    let mut ids = HashSet::new();
    list(x, max, |v| {
        let mut id = text(get(v, "id"), "", 100);
        if id.is_empty() {
            id = "x".into();
        }
        while ids.contains(&id) {
            id.push('x');
        }
        let c = clean(v, id.clone())?;
        ids.insert(id);
        Some(c)
    })
}

// The ranges are the widest any version wrote. What is optional and unusable goes.
fn filter_of(x: &Obj) -> Option<Filter> {
    let (freq, q, gain) = (fin(get(x, "freq"))?, fin(get(x, "q"))?, fin(get(x, "gainDb"))?);
    Some(Filter {
        freq: clamp(freq, 10.0, 30000.0),
        q: clamp(q, 0.01, 100.0),
        gain_db: clamp(gain, -20.0, 20.0),
        kind: match get(x, "type").as_str() {
            Some("lsq") => Some(FilterType::Lsq),
            Some("hsq") => Some(FilterType::Hsq),
            _ => None,
        },
        enabled: flag(get(x, "enabled")) != Some(false),
    })
}

fn filters(x: &Value) -> Vec<Filter> {
    list(x, 32, filter_of)
}

fn curve_of(x: &Value) -> CurveKind {
    serde_json::from_value(x.clone()).unwrap_or(CurveKind::Power)
}

fn params_of(x: &Obj) -> CurveParams {
    let f = |k: &str| fin(get(x, k));
    CurveParams {
        exponent: f("exponent"),
        offset: f("offset"),
        out_offset: f("outOffset"),
        decay: f("decay"),
        center: f("center"),
        gamma: f("gamma"),
        smooth: f("smooth"),
        threshold: f("threshold"),
        lut: get(x, "lut").as_array().map(|a| {
            a.iter()
                .filter_map(|v| {
                    let v = v.as_array()?;
                    let (u, factor) = (fin(v.first()?)?, fin(v.get(1)?)?);
                    Some(LutPoint { u: clamp(u, 0.0, 1.0), factor: clamp(factor, -1.0, 1.0) })
                })
                .collect()
        }),
    }
}

fn groups(x: &Value) -> Vec<VolumeGroup> {
    named(x, 20, |v, id| {
        Some(VolumeGroup {
            id,
            name: text(get(v, "name"), "Group", 100),
            curve: curve_of(get(v, "curve")),
            power: num(get(v, "power"), 0.01, 20.0, 1.0),
            params: get(v, "params").as_object().map(params_of),
            full_at_db: num(get(v, "fullAtDb"), 0.01, 200.0, 18.0),
            full_at_level_db: fin(get(v, "fullAtLevelDb")).map(|v| clamp(v, -200.0, 400.0)),
            full_at_marker: get(v, "fullAtMarker").as_str().map(String::from),
            filters: filters(get(v, "filters")),
            enabled: flag(get(v, "enabled")) != Some(false),
        })
    })
}

fn markers(x: &Value) -> Vec<Marker> {
    named(x, 20, |v, id| {
        let db = fin(get(v, "db"))?;
        Some(Marker { id, name: text(get(v, "name"), "Marker", 100), db: clamp(db, -300.0, 300.0) })
    })
}

fn gear_of(x: &Obj) -> Gear {
    let d = default_gear();
    let id = |k: &str, other: String| {
        let s = text(get(x, k), "", 100);
        if s.is_empty() { other } else { s }
    };
    let estimated = flag(get(x, "estimated")) == Some(true); // absent: saved before the default gear was estimated
    let loud = get(x, "loud").as_object().and_then(|l| {
        let (gain, shift) = (fin(get(l, "gainDb"))?, fin(get(l, "shiftDb"))?);
        Some(GearLoud {
            system_db: fin(get(l, "systemDb")),
            gain_db: clamp(gain, -30.0, 30.0),
            shift_db: clamp(shift, -600.0, 600.0),
            borrowed: flag(get(l, "borrowed")) == Some(true),
        })
    });
    Gear {
        kind: serde_json::from_value(get(x, "kind").clone()).unwrap_or(d.kind),
        iem_curve_id: id("iemCurveId", d.iem_curve_id),
        target_curve_id: id("targetCurveId", d.target_curve_id),
        starting_gain_db: num(get(x, "startingGainDb"), 0.0, 300.0, d.starting_gain_db),
        estimated,
        max_from: serde_json::from_value(get(x, "maxFrom").clone()).unwrap_or(MaxFrom::Specs),
        sensitivity_db: Some(num(get(x, "sensitivityDb"), 0.0, 200.0, 112.0)),
        amp_vrms: Some(num(get(x, "ampVrms"), 0.01, 100.0, 1.0)),
        flat_at_db: num(get(x, "flatAtDb"), -100.0, 300.0, d.flat_at_db),
        flat_at_marker: match x.get("flatAtMarker") {
            None => d.flat_at_marker,
            Some(v) => v.as_str().map(String::from),
        },
        unknown: flag(get(x, "unknown")) == Some(true),
        reference_db: fin(get(x, "referenceDb")).map(|v| clamp(v, -300.0, 300.0)),
        comfort_db: num(get(x, "comfortDb"), 50.0, 110.0, d.comfort_db),
        loud,
        exact_later: estimated && flag(get(x, "exactLater")) == Some(true),
    }
}

fn ear_results(x: &Value) -> Vec<EarResult> {
    let strings = |v: &Value| -> HashMap<String, String> {
        v.as_object().map_or_else(HashMap::new, |o| o.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).collect())
    };
    named(x, profiles::MAX_EAR_RESULTS, |v, id| {
        let mut points = list(get(v, "points"), 20, |p| {
            Some(EarPoint {
                level_db: fin(get(p, "levelDb"))?,
                marker: get(p, "marker").as_str().map(String::from),
                name: text(get(p, "name"), "", 100),
                boosts: get(p, "boosts")
                    .as_object()
                    .map_or_else(HashMap::new, |o| o.iter().filter_map(|(k, v)| Some((k.clone(), fin(v)?))).collect()),
            })
        });
        points.sort_by(|a, b| a.level_db.total_cmp(&b.level_db));
        (points.len() >= 2).then(|| EarResult {
            id,
            name: get(v, "name").as_str().map(String::from),
            at: num(get(v, "at"), 0.0, 8e15, 0.0),
            song: text(get(v, "song"), "", 300),
            names: strings(get(v, "names")),
            points,
        })
    })
}

/// The values of a profile that `x` holds in a usable form; what it lacks is left out.
#[derive(Clone, Default)]
struct Part {
    groups: Option<Vec<VolumeGroup>>,
    fixed_filters: Option<Vec<Filter>>,
    gear: Option<Gear>,
    markers: Option<Vec<Marker>>,
    volume_warn_percent: Option<f64>,
    preamp_db: Option<f64>,
    boost_amount: Option<f64>,
    volume_eq_enabled: Option<bool>,
    fixed_enabled: Option<bool>,
}

impl Part {
    fn of(x: &Obj) -> Self {
        let number = |k: &str, lo: f64, hi: f64| fin(get(x, k)).map(|v| clamp(v, lo, hi));
        Part {
            groups: get(x, "groups").is_array().then(|| groups(get(x, "groups"))),
            fixed_filters: get(x, "fixedFilters").is_array().then(|| filters(get(x, "fixedFilters"))),
            gear: get(x, "gear").as_object().map(gear_of),
            markers: get(x, "markers").is_array().then(|| markers(get(x, "markers"))),
            volume_warn_percent: number("volumeWarnPercent", 1.0, 100.0),
            preamp_db: number("preampDb", -30.0, 30.0),
            boost_amount: number("boostAmount", 0.0, MAX_BOOST_AMOUNT),
            volume_eq_enabled: flag(get(x, "volumeEqEnabled")),
            fixed_enabled: flag(get(x, "fixedEnabled")),
        }
    }

    /// What is here, else what `now` holds.
    fn over(self, now: &Profile, id: String, name: String) -> Profile {
        Profile {
            id,
            name,
            groups: self.groups.unwrap_or_else(|| now.groups.clone()),
            fixed_filters: self.fixed_filters.unwrap_or_else(|| now.fixed_filters.clone()),
            gear: self.gear.unwrap_or_else(|| now.gear.clone()),
            markers: self.markers.unwrap_or_else(|| now.markers.clone()),
            volume_warn_percent: self.volume_warn_percent.unwrap_or(now.volume_warn_percent),
            preamp_db: self.preamp_db.unwrap_or(now.preamp_db),
            boost_amount: self.boost_amount.unwrap_or(now.boost_amount),
            volume_eq_enabled: self.volume_eq_enabled.unwrap_or(now.volume_eq_enabled),
            fixed_enabled: self.fixed_enabled.unwrap_or(now.fixed_enabled),
        }
    }
}

struct Entry {
    id: String,
    name: String,
    part: Part,
}

/// Every value of `p` set, as a part.
fn whole(p: &Profile) -> Part {
    let p = p.clone();
    Part {
        groups: Some(p.groups),
        fixed_filters: Some(p.fixed_filters),
        gear: Some(p.gear),
        markers: Some(p.markers),
        volume_warn_percent: Some(p.volume_warn_percent),
        preamp_db: Some(p.preamp_db),
        boost_amount: Some(p.boost_amount),
        volume_eq_enabled: Some(p.volume_eq_enabled),
        fixed_enabled: Some(p.fixed_enabled),
    }
}

fn assign(to: &mut Part, from: Part) {
    macro_rules! take {
        ($($f:ident),*) => {$(if from.$f.is_some() { to.$f = from.$f; })*};
    }
    take!(groups, fixed_filters, gear, markers, volume_warn_percent, preamp_db, boost_amount, volume_eq_enabled, fixed_enabled);
}

/// The name an untouched gear profile of an older version had: it says nothing about the headphones.
const PLAIN_GEAR: &str = "My gear";

fn lab_of(x: &Value) -> Option<LoudnessLab> {
    let o = x.as_object()?;
    let mode: LabMode = serde_json::from_value(get(o, "mode").clone()).ok()?;
    let d = default_lab();
    let number = |k: &str, other: f64, lo: f64, hi: f64| num(get(o, k), lo, hi, other);
    Some(LoudnessLab {
        mode,
        strength: number("strength", d.strength, 0.0, 1.25),
        max_swing_db: number("maxSwingDb", d.max_swing_db, 0.0, 12.0),
        smoothing: serde_json::from_value(get(o, "smoothing").clone()).unwrap_or(d.smoothing),
        lookahead_sec: number("lookaheadSec", d.lookahead_sec, 0.2, 5.0),
        eq_topology: serde_json::from_value(get(o, "eqTopology").clone()).unwrap_or(d.eq_topology),
        spectral_tilt: flag(get(o, "spectralTilt")).unwrap_or(d.spectral_tilt),
        min_bass_scale: number("minBassScale", d.min_bass_scale, 0.0, 1.0),
    })
}

/// Settings with every usable part of `raw` kept: a bad value takes the default, a bad entry of a list is left out. The
/// built-in profile's sound is as this version ships it; whoever has it active and unchanged moves along, an own edit in it
/// stays and is forked by the next `fork_builtin`.
///
/// Older web versions kept two lists, EQ profiles and gear profiles. The two active ones become one profile; every other EQ
/// profile gets the active headphones, every other gear profile the active sound. The same reading takes back what an older
/// version changed in the form saved since (`profiles::stored`). `exact_ids`: the gear older versions remembered as "exact
/// again later". `warn_percent`: the host's default volume limit.
pub fn clean_settings(raw: &Value, exact_ids: &[String], warn_percent: f64) -> Settings {
    let d = default_settings(warn_percent);
    let Some(x) = raw.as_object() else { return d };
    let returning = get(x, "savedProfileId").is_string(); // this version of the form saved it before

    let mut entries: Vec<Entry> = named(get(x, "profiles"), 500, |p, id| {
        let mut part = Part::of(p);
        part.groups = Some(groups(get(p, "groups")));
        part.fixed_filters = Some(filters(get(p, "fixedFilters")));
        Some(Entry { id, name: text(get(p, "name"), "Custom", 100), part })
    });
    let mut lists: Vec<Entry> =
        named(get(x, "gearProfiles"), 500, |p, id| Some(Entry { id, name: text(get(p, "name"), "Gear", 100), part: Part::of(p) }));

    let shipped = d.profiles[0].clone();
    let found = entries.iter().position(|p| p.id == BUILTIN_ID);
    let mut builtin = match found {
        Some(i) => entries.remove(i),
        None => Entry { id: BUILTIN_ID.into(), name: String::new(), part: Part::default() },
    };
    let old_groups = builtin.part.groups.clone().unwrap_or_else(|| shipped.groups.clone());
    let old_fixed = builtin.part.fixed_filters.clone().unwrap_or_else(|| shipped.fixed_filters.clone());
    builtin.name = DEFAULT_PROFILE_NAME.into();
    builtin.part.groups = Some(shipped.groups.clone());
    builtin.part.fixed_filters = Some(shipped.fixed_filters.clone());
    entries.insert(0, builtin);

    let profile_id = get(x, "profileId").as_str();
    // an active profile that is not in the list: what is active counts as an edit of the built-in one, so it gets a profile again
    let own = entries.iter().position(|p| Some(p.id.as_str()) == profile_id && p.id != BUILTIN_ID);
    let own_part = own.map(|i| &entries[i].part);
    let was_groups = if get(x, "groups").is_array() {
        groups(get(x, "groups"))
    } else {
        own_part.and_then(|p| p.groups.clone()).unwrap_or_else(|| old_groups.clone())
    };
    let was_fixed = if get(x, "fixedFilters").is_array() {
        filters(get(x, "fixedFilters"))
    } else {
        own_part.and_then(|p| p.fixed_filters.clone()).unwrap_or_else(|| old_fixed.clone())
    };
    let (sound_groups, sound_fixed) = if own.is_none() && was_groups == old_groups && was_fixed == old_fixed {
        (shipped.groups.clone(), shipped.fixed_filters.clone())
    } else {
        (was_groups, was_fixed)
    };

    let gear_profile_id = get(x, "gearProfileId").as_str();
    let has_gear = get(x, "gear").is_object();
    let old_gear = lists
        .iter()
        .position(|p| Some(p.id.as_str()) == gear_profile_id)
        .or_else(|| (!has_gear && !lists.is_empty()).then_some(0));
    let top = Part::of(x);
    let from = entries[own.unwrap_or(0)].part.clone();
    let old = old_gear.map(|i| lists[i].part.clone()).unwrap_or_default();
    let mut now = Profile {
        id: String::new(),
        name: String::new(),
        groups: sound_groups,
        fixed_filters: sound_fixed,
        gear: top.gear.or(old.gear).or(from.gear).unwrap_or_else(|| d.gear.clone()),
        markers: top.markers.or(old.markers).or(from.markers).unwrap_or_else(|| d.markers.clone()),
        volume_warn_percent: top.volume_warn_percent.or(old.volume_warn_percent).or(from.volume_warn_percent).unwrap_or(d.volume_warn_percent),
        preamp_db: top.preamp_db.or(from.preamp_db).unwrap_or(0.0),
        boost_amount: top.boost_amount.or(from.boost_amount).unwrap_or(1.0),
        // on when missing, not the first start's off: saved settings without a switch were heard with it on
        volume_eq_enabled: top.volume_eq_enabled.or(from.volume_eq_enabled).unwrap_or(true),
        fixed_enabled: top.fixed_enabled.or(from.fixed_enabled).unwrap_or(true),
    };
    let exact = |g: &mut Gear, id: Option<&str>| {
        if g.estimated && id.is_some_and(|id| exact_ids.iter().any(|e| e == id)) {
            g.exact_later = true;
        }
    };
    exact(&mut now.gear, gear_profile_id.or(profile_id));
    for g in &mut lists {
        if let Some(gear) = &mut g.part.gear {
            exact(gear, Some(&g.id));
        }
    }

    // the gear list: what an older version has as headphones
    let gear_id = {
        let s = text(get(x, "gearProfileId"), "", 100);
        if s.is_empty() { "gear1".to_string() } else { s }
    };
    let mut in_use = old_gear;
    if !lists.is_empty() && in_use.is_none() {
        let id = if lists.iter().any(|p| p.id == gear_id) { format!("{gear_id}x") } else { gear_id.clone() };
        lists.push(Entry { id, name: PLAIN_GEAR.into(), part: Part::default() });
        in_use = Some(lists.len() - 1);
    }
    if let Some(i) = in_use {
        let part = &mut lists[i].part;
        part.gear = Some(now.gear.clone());
        part.markers = Some(now.markers.clone());
        part.volume_warn_percent = Some(now.volume_warn_percent);
    }

    /// A new entry holding `now` with `c` over it.
    fn add(entries: &mut Vec<Entry>, now: &Profile, id: &str, name: &str, c: Part) -> usize {
        let mut id = id.to_string();
        while entries.iter().any(|p| p.id == id) {
            id.push('x');
        }
        let name = free_name(entries.iter().map(|p| p.name.as_str()), name);
        let mut part = whole(now);
        assign(&mut part, c);
        entries.push(Entry { id, name, part });
        entries.len() - 1
    }
    fn renamed(entries: &[Entry], name: &str) -> String {
        free_name(entries.iter().map(|p| p.name.as_str()), name)
    }
    let mut active = own.unwrap_or(0);

    if !returning {
        // the first start with one kind of profile: the two that were active are one, so nothing sounds different
        if let Some(i) = in_use {
            let gear_name = if lists[i].name == PLAIN_GEAR { String::new() } else { lists[i].name.clone() };
            if active == 0 {
                if !gear_name.is_empty() {
                    active = add(&mut entries, &now, &lists[i].id, &gear_name, Part::default());
                }
            } else if !gear_name.is_empty() && gear_name != entries[active].name {
                entries[active].name = renamed(&entries, &format!("{gear_name} · {}", entries[active].name));
            }
        }
        for (i, g) in lists.iter().enumerate() {
            if Some(i) != in_use {
                add(&mut entries, &now, &g.id, &g.name, g.part.clone());
            }
        }
    } else {
        for (i, g) in lists.iter().enumerate() {
            match entries.iter().position(|e| e.id == g.id) {
                None => {
                    add(&mut entries, &now, &g.id, &g.name, g.part.clone());
                }
                Some(p) if Some(i) == in_use || g.name == entries[p].name => assign(&mut entries[p].part, g.part.clone()),
                Some(0) => {
                    // the built-in one's name is fixed
                    assign(&mut entries[0].part, g.part.clone());
                    add(&mut entries, &now, &g.id, &g.name, g.part.clone());
                }
                Some(p) => {
                    assign(&mut entries[p].part, g.part.clone());
                    entries[p].name = renamed(&entries, &format!("{} · {}", g.name, entries[p].name));
                }
            }
        }
    }
    let mut full: Vec<Profile> = entries.iter().map(|e| e.part.clone().over(&now, e.id.clone(), e.name.clone())).collect();

    // An older version switched one of its two lists: what is in use may be no profile any more, so it gets one
    let switched = returning
        && !lists.is_empty()
        && (profile_id != get(x, "savedProfileId").as_str() || gear_profile_id != get(x, "savedProfileId").as_str());
    if switched {
        let is = |p: &Profile| {
            let mut a = p.clone();
            a.id.clear();
            a.name.clear();
            a == now
        };
        let in_use_entry = in_use.and_then(|i| full.iter().position(|p| p.id == lists[i].id));
        let found = [in_use_entry, Some(active)].into_iter().flatten().find(|&i| is(&full[i]));
        active = found.unwrap_or_else(|| {
            let name = match in_use.map(|i| &lists[i].name) {
                Some(n) if *n != full[active].name => format!("{n} · {}", full[active].name),
                _ => full[active].name.clone(),
            };
            let mut id = format!("p{gear_id}");
            while full.iter().any(|p| p.id == id) {
                id.push('x');
            }
            let mut p = now.clone();
            p.name = free_name(full.iter().map(|p| p.name.as_str()), &name);
            p.id = id;
            full.push(p);
            full.len() - 1
        });
    }
    // the active profile holds what is active; the built-in one keeps its own sound
    {
        let p = &mut full[active];
        let (id, name, groups_, fixed_) = (p.id.clone(), p.name.clone(), p.groups.clone(), p.fixed_filters.clone());
        *p = Profile { id, name, ..now.clone() };
        if p.id == BUILTIN_ID {
            p.groups = groups_;
            p.fixed_filters = fixed_;
        }
    }

    let mut ab = HashSet::new();
    let mut s = Settings {
        version: 1,
        eq_enabled: true,
        fixed_enabled: now.fixed_enabled,
        volume_eq_enabled: now.volume_eq_enabled,
        boost_ease: None,
        boost_amount: now.boost_amount,
        profile_id: full[active].id.clone(),
        profiles: full,
        groups: now.groups,
        fixed_filters: now.fixed_filters,
        ear_results: ear_results(get(x, "earResults")),
        markers: now.markers,
        volume_warn_percent: now.volume_warn_percent,
        low_margin_db: num(get(x, "lowMarginDb"), 0.0, 40.0, 0.0),
        gear: now.gear,
        preamp_db: now.preamp_db,
        ab_ids: get(x, "abIds")
            .as_array()
            .map_or_else(Vec::new, |a| a.iter().filter_map(fin).map(|v| v as i64).filter(|v| ab.insert(*v)).take(12).collect()),
        player_volume_db: num(get(x, "playerVolumeDb"), PLAYER_MIN_DB, 0.0, d.player_volume_db),
        magic_ref_db: fin(get(x, "magicRefDb")).map(|v| clamp(v, 30.0, 100.0)),
        loudness_lab: lab_of(get(x, "loudnessLab")),
        spatial_mode: spatial::clean_mode(get(x, "spatialMode").as_str().unwrap_or("")),
    };
    if flag(get(x, "eqEnabled")) == Some(false) {
        effects_off(&mut s);
    }
    fold_amounts(&mut s);
    s
}

/// Each profile's "Amount" into its gains, once. The built-in profile's sound is not edited: in use, what it held moves to a
/// profile of its own; not in use, its amount stays until it is.
fn fold_amounts(s: &mut Settings) {
    for p in &mut s.profiles {
        if p.id != BUILTIN_ID || boost_amount_of(p.boost_amount) < 0.025 {
            fold_amount(&mut p.groups, &mut p.boost_amount, &mut p.volume_eq_enabled, false);
        }
    }
    if s.profile_id != BUILTIN_ID {
        fold_amount(&mut s.groups, &mut s.boost_amount, &mut s.volume_eq_enabled, false);
        return;
    }
    if boost_amount_of(s.boost_amount) == 1.0 || !fold_amount(&mut s.groups, &mut s.boost_amount, &mut s.volume_eq_enabled, false) {
        return; // untouched, or it cannot
    }
    let mut id = String::from("p-amount");
    while s.profiles.iter().any(|p| p.id == id) {
        id.push('x');
    }
    fork_builtin(s, &id);
}

/// There is no switch for all effects any more: whoever had it off keeps the silence through each effect's own switch, in
/// every profile.
fn effects_off(s: &mut Settings) {
    s.fixed_enabled = false;
    s.volume_eq_enabled = false;
    for p in &mut s.profiles {
        p.fixed_enabled = false;
        p.volume_eq_enabled = false;
    }
    if let Some(lab) = &mut s.loudness_lab {
        lab.mode = LabMode::Off;
    }
}

/// Settings from their JSON text; what cannot be read is a first start.
pub fn from_json(json: &str, warn_percent: f64) -> Settings {
    clean_settings(&serde_json::from_str(json).unwrap_or(Value::Null), &[], warn_percent)
}

/// What an exported file holds, or None when it is not one or not a whole one.
pub fn read_export(json: &str, warn_percent: f64) -> Option<Exported> {
    let x: Value = serde_json::from_str(json).ok()?;
    if x.get("app")?.as_str()? != "Dreepy" || x.get("exportVersion")?.as_f64()? != 1.0 {
        return None;
    }
    let s = x.get("settings")?;
    if s.get("version")?.as_f64()? != 1.0 || !s.get("gear")?.is_object() {
        return None;
    }
    if !["profiles", "groups", "fixedFilters", "markers"].iter().all(|k| s.get(k).is_some_and(Value::is_array)) {
        return None;
    }
    let null = Value::Null;
    let curves = list(x.get("curves").unwrap_or(&null), 200, |c| {
        let mut points: Vec<CurvePoint> = get(c, "points").as_array().map_or_else(Vec::new, |a| {
            a.iter()
                .filter_map(|p| {
                    let p = p.as_array()?;
                    let (freq, db) = (fin(p.first()?)?, fin(p.get(1)?)?);
                    (freq > 0.0).then_some(CurvePoint { freq, db })
                })
                .collect()
        });
        points.sort_by(|a, b| a.freq.total_cmp(&b.freq));
        let id = get(c, "id").as_str()?;
        (points.len() >= 2).then(|| CurveData {
            id: id.into(),
            name: text(get(c, "name"), "Curve", 100),
            kind: if get(c, "kind").as_str() == Some("target") { "target" } else { "iem" }.into(),
            built_in: false,
            points,
        })
    });
    // exactGear: the gear that gets its exact specs back when the system volume is read
    let exact: Vec<String> = x
        .get("exactGear")
        .and_then(Value::as_array)
        .map_or_else(Vec::new, |a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect());
    Some(Exported { settings: clean_settings(s, &exact, warn_percent), curves })
}

pub fn export_json(settings: &Settings, curves: &[CurveData]) -> String {
    let file = serde_json::json!({
        "app": "Dreepy",
        "exportVersion": 1,
        "settings": profiles::stored(settings),
        "exactGear": profiles::exact_ids(settings),
        "curves": curves,
    });
    serde_json::to_string_pretty(&file).unwrap_or_default()
}

#[cfg(test)]
#[path = "settings_tests.rs"]
mod tests;
