//! Profiles, gear and "loud" (`shared/profiles.ts`, `shared/gear.ts`, `shared/loud.ts`).
//!
//! A profile holds the equalizer, the volume boost and the headphones with their curves, markers, limit and "your loud". The
//! active one is edited in the settings themselves, which is what the audio uses; its saved entry is brought up to date before
//! anything switches away from it, and when the settings are saved.

use serde_json::{Value, json};

use crate::defaults::*;
use crate::math::{self, boost_amount_of, flat_at, gear_base_db};
use crate::taper::db_to_pos;
use crate::types::*;
use crate::util::{clamp, jround};

/// Limits adding only: the built-in profile does not count, and a fork or a migration ignores it.
pub const MAX_PROFILES: usize = 40;
/// The most a filter of a volume group can add or take, dB.
pub const MAX_FILTER_DB: f64 = 20.0;
pub const MAX_EAR_RESULTS: usize = 30;

/// What a profile holds, taken from the settings in use.
pub fn content_of(s: &Settings, id: &str, name: &str) -> Profile {
    Profile {
        id: id.into(),
        name: name.into(),
        groups: s.groups.clone(),
        fixed_filters: s.fixed_filters.clone(),
        gear: s.gear.clone(),
        markers: s.markers.clone(),
        volume_warn_percent: s.volume_warn_percent,
        preamp_db: s.preamp_db,
        boost_amount: s.boost_amount,
        volume_eq_enabled: s.volume_eq_enabled,
        fixed_enabled: s.fixed_enabled,
    }
}

/// The active entry takes what is in use. The built-in one keeps its own sound; the headphones and levels on it are the user's.
fn store(s: &mut Settings) {
    let Some(i) = s.profiles.iter().position(|p| p.id == s.profile_id) else { return };
    let mut c = content_of(s, &s.profiles[i].id, &s.profiles[i].name);
    drop_borrowed(&mut c);
    if c.id == BUILTIN_ID {
        c.groups = std::mem::take(&mut s.profiles[i].groups);
        c.fixed_filters = std::mem::take(&mut s.profiles[i].fixed_filters);
    }
    s.profiles[i] = c;
}

fn load(s: &mut Settings, i: usize) {
    let p = s.profiles[i].clone();
    s.profile_id = p.id;
    s.groups = p.groups;
    s.fixed_filters = p.fixed_filters;
    s.gear = p.gear;
    s.markers = p.markers;
    s.volume_warn_percent = p.volume_warn_percent;
    s.preamp_db = p.preamp_db;
    s.boost_amount = p.boost_amount;
    s.volume_eq_enabled = p.volume_eq_enabled;
    s.fixed_enabled = p.fixed_enabled;
}

pub fn switch_profile(s: &mut Settings, id: &str) {
    let Some(i) = s.profiles.iter().position(|p| p.id == id) else { return };
    if id == s.profile_id {
        return;
    }
    store(s);
    load(s, i);
}

/// `base`, or with a number when it is taken.
pub fn free_name<'a>(taken: impl Iterator<Item = &'a str> + Clone, base: &str) -> String {
    let mut name: String = base.chars().take(100).collect();
    let mut n = 2;
    while taken.clone().any(|t| t == name) {
        let end = format!(" ({n})");
        n += 1;
        name = base.chars().take(100 - end.chars().count()).collect::<String>() + &end;
    }
    name
}

fn names(s: &Settings) -> impl Iterator<Item = &str> + Clone {
    s.profiles.iter().map(|p| p.name.as_str())
}

pub fn can_add(s: &Settings) -> bool {
    s.profiles.iter().filter(|p| p.id != BUILTIN_ID).count() < MAX_PROFILES
}

/// What a new profile holds: the built-in sound and unknown headphones. No "your loud": the preamp is the one from before it
/// was said.
fn fresh_content(s: &Settings, id: &str, name: &str) -> Profile {
    let mut d = default_settings(DEFAULT_WARN_PERCENT);
    d.volume_warn_percent = s.profiles.iter().find(|p| p.id == BUILTIN_ID).map_or(d.volume_warn_percent, |p| p.volume_warn_percent);
    d.preamp_db = s.gear.loud.map_or(s.preamp_db, |l| l.gain_db);
    content_of(&d, id, name)
}

fn push(s: &mut Settings, p: Profile) {
    store(s);
    s.profiles.push(p);
    load(s, s.profiles.len() - 1);
}

/// A new profile, active. `warn_percent`: the host's volume limit for new headphones.
pub fn add_profile(s: &mut Settings, id: &str, warn_percent: Option<f64>) {
    if !can_add(s) || s.profiles.iter().any(|p| p.id == id) {
        return;
    }
    let mut n = 2;
    while s.profiles.iter().any(|p| p.name == format!("Profile {n}")) {
        n += 1;
    }
    let mut p = fresh_content(s, id, &format!("Profile {n}"));
    p.volume_warn_percent = warn_percent.unwrap_or(p.volume_warn_percent);
    push(s, p);
}

/// A copy of the active profile, active.
pub fn duplicate_profile(s: &mut Settings, id: &str) {
    let Some(p) = s.profiles.iter().find(|p| p.id == s.profile_id) else { return };
    if !can_add(s) || s.profiles.iter().any(|p| p.id == id) {
        return;
    }
    let name = free_name(names(s), &format!("{} copy", p.name));
    let c = content_of(s, id, &name);
    push(s, c);
}

/// Removes the active profile and goes to the built-in one, which stays.
pub fn remove_profile(s: &mut Settings) {
    let Some(i) = s.profiles.iter().position(|p| p.id == s.profile_id) else { return };
    if s.profile_id == BUILTIN_ID {
        return;
    }
    s.profiles.remove(i);
    let to = s.profiles.iter().position(|p| p.id == BUILTIN_ID).unwrap_or(0);
    if !s.profiles.is_empty() {
        load(s, to);
    }
}

pub fn rename_profile(s: &mut Settings, id: &str, name: &str) {
    let name = name.trim();
    if id == BUILTIN_ID || name.is_empty() {
        return;
    }
    let name = free_name(s.profiles.iter().filter(|p| p.id != id).map(|p| p.name.as_str()), name);
    if let Some(p) = s.profiles.iter_mut().find(|p| p.id == id) {
        p.name = name;
    }
}

/// The "Amount" of older versions goes into the gains of the groups, and the sound stays. An amount of about 0 switches the
/// boost off and keeps the gains. A gain that would pass what a filter can hold leaves the amount in effect (false), unless
/// `cut`.
pub fn fold_amount(groups: &mut [VolumeGroup], boost_amount: &mut f64, volume_eq_enabled: &mut bool, cut: bool) -> bool {
    let a = boost_amount_of(*boost_amount);
    if a < 0.025 {
        *volume_eq_enabled = false;
    } else if a != 1.0 {
        if !cut && groups.iter().flat_map(|g| &g.filters).any(|f| (f.gain_db * a).abs() > MAX_FILTER_DB) {
            return false;
        }
        for f in groups.iter_mut().flat_map(|g| &mut g.filters) {
            f.gain_db = clamp(f.gain_db * a, -MAX_FILTER_DB, MAX_FILTER_DB);
        }
    }
    *boost_amount = 1.0;
    true
}

/// A copy of the settings with the active profile's saved entry up to date.
pub fn synced(s: &Settings) -> Settings {
    let mut c = s.clone();
    store(&mut c);
    c
}

/// The form that is saved and exported. `gearProfiles` and `gearProfileId` are what older web versions read: each profile's
/// headphones and levels, by the same id and name. `savedProfileId` marks the form.
pub fn stored(s: &Settings) -> Value {
    let c = synced(s);
    let gear_profiles: Vec<Value> = c
        .profiles
        .iter()
        .map(|p| {
            let mut v = serde_json::to_value(p).unwrap_or_default();
            if let Some(o) = v.as_object_mut() {
                o.remove("groups");
                o.remove("fixedFilters");
            }
            v
        })
        .collect();
    let mut v = serde_json::to_value(&c).unwrap_or_default();
    v["savedProfileId"] = json!(c.profile_id);
    v["gearProfileId"] = json!(c.profile_id);
    v["gearProfiles"] = Value::Array(gear_profiles);
    v
}

/// The profiles whose gear gets its exact specs back when the system volume is read (web versions keep this list).
pub fn exact_ids(s: &Settings) -> Vec<String> {
    synced(s).profiles.into_iter().filter(|p| p.gear.exact_later).map(|p| p.id).collect()
}

/// True when the groups and fixed filters are the built-in profile's.
pub fn is_builtin_content(groups: &[VolumeGroup], fixed: &[Filter]) -> bool {
    groups == default_groups() && fixed == default_fixed()
}

/// The built-in profile's sound is never edited: when it is active and the groups or fixed filters are not its own, they are
/// saved in a new profile with the same headphones, which becomes active. True when it did.
pub fn fork_builtin(s: &mut Settings, id: &str) -> bool {
    if s.profile_id != BUILTIN_ID || is_builtin_content(&s.groups, &s.fixed_filters) || s.profiles.iter().any(|p| p.id == id) {
        return false;
    }
    store(s); // the built-in profile keeps the headphones and levels
    if let Some(b) = s.profiles.iter_mut().find(|p| p.id == BUILTIN_ID) {
        b.groups = default_groups();
        b.fixed_filters = default_fixed();
    }
    let name = free_name(names(s), &format!("Custom {DEFAULT_PROFILE_NAME}"));
    let c = content_of(s, id, &name);
    s.profiles.push(c);
    s.profile_id = id.into();
    true
}

/// What the player volume has to give up, dB (0 or less), so that going from `from` to `to` is never a blast: what the volume
/// limit cuts now (it may let go), and the gain that "your loud" had taken over from the volume when the new profile has no
/// loud of its own.
pub fn switch_cut_db(from: &Settings, to: &Settings, cap_cut_db: f64) -> f64 {
    let loud = if from.gear.loud.is_some() && to.gear.loud.is_none() { f64::max(0.0, to.preamp_db - from.preamp_db) } else { 0.0 };
    f64::min(0.0, cap_cut_db) - loud
}

// ---------- Gear ----------

fn r2(x: f64) -> f64 {
    jround(x * 100.0) / 100.0
}

/// Moves every marker, the custom flat at and the custom full-at levels by `delta` dB.
fn shift(markers: &mut [Marker], gear: &mut Gear, groups: &mut [VolumeGroup], delta: f64) {
    for m in markers {
        m.db = r2(m.db + delta);
    }
    gear.flat_at_db = r2(gear.flat_at_db + delta);
    // only the active profile's: each profile has markers of its own
    for g in groups {
        g.full_at_level_db = g.full_at_level_db.map(|v| r2(v + delta));
    }
}

pub fn shift_levels(s: &mut Settings, delta: f64) {
    shift(&mut s.markers, &mut s.gear, &mut s.groups, delta);
}

/// The most a gear reaches, dB SPL: the sensitivity (dB/Vrms) plus the amp output at full volume.
pub fn max_from_specs(sensitivity_db: f64, vrms: f64) -> f64 {
    jround((sensitivity_db + 20.0 * vrms.log10()) * 10.0) / 10.0
}

/// Changes the gear and moves the levels so they keep the same real loudness on the new scale.
fn rescale(s: &mut Settings, change: impl FnOnce(&mut Gear)) {
    let before = gear_base_db(&s.gear, s.volume_warn_percent);
    change(&mut s.gear);
    shift_levels(s, gear_base_db(&s.gear, s.volume_warn_percent) - before);
}

/// Exact specs unknown (on) or known (off).
pub fn set_estimated(s: &mut Settings, on: bool) {
    rescale(s, |g| g.estimated = on);
}

pub fn set_unknown(s: &mut Settings, on: bool) {
    rescale(s, |g| g.unknown = on);
}

/// `level_db`: the uncapped level now, at the user's loudest comfortable volume. That volume becomes `comfort_db`, and the
/// loudest marker moves there.
pub fn calibrate(s: &mut Settings, level_db: f64) {
    s.gear.reference_db = Some(gear_base_db(&s.gear, s.volume_warn_percent) + (s.gear.comfort_db - level_db));
    s.gear.unknown = true;
    match math::loudest_db(&s.markers) {
        None => s.markers.push(Marker { id: "max".into(), name: "Dangerously high".into(), db: s.gear.comfort_db }),
        Some(cap) => shift_levels(s, s.gear.comfort_db - cap),
    }
}

/// Changes the assumed level of the loudest comfortable volume; the scale follows.
pub fn set_comfort(s: &mut Settings, db: f64) {
    let delta = db - s.gear.comfort_db;
    s.gear.comfort_db = db;
    let Some(reference) = s.gear.reference_db else { return };
    s.gear.reference_db = Some(reference + delta);
    if s.gear.unknown {
        shift_levels(s, delta);
    }
}

// ---------- Loud ----------
// "Loud" is the level where the boost ends (flat at); levels against it are shown in %. Older web versions let the user say it,
// which moved the preamp, the markers and flat at together (gear.loud): profiles keep that.

/// A loud borrowed from another profile comes out again, so the profile is as before. A preamp changed since is the profile's
/// own loud from now on.
pub fn drop_borrowed(c: &mut Profile) {
    let Some(mut loud) = c.gear.loud.filter(|l| l.borrowed) else { return };
    if (c.preamp_db - loud.gain_db - loud.shift_db).abs() > 0.005 {
        loud.borrowed = false;
        c.gear.loud = Some(loud);
        return;
    }
    shift(&mut c.markers, &mut c.gear, &mut c.groups, -loud.shift_db);
    c.preamp_db = loud.gain_db;
    c.gear.loud = None;
}

/// What reaches the ear against loud, dB (0 = loud), with every cut in it.
pub fn heard_db(s: &Settings, r: &MathResult) -> f64 {
    r.final_level_db - flat_at(&s.gear, &s.markers)
}

/// A level against loud in %, on the volume slider's scale: half as loud is about 50 %.
pub fn percent_of_loud(db: f64) -> i32 {
    let share = if db <= 0.0 { db_to_pos(db, PLAYER_MIN_DB, 0.0) } else { 2f64.powf(db / 10.0) };
    f64::max(1.0, jround(100.0 * share)) as i32
}

/// The way from the song to the ear, from a result of `compute_level`. The steps add up to `heard`, also as shown with one
/// decimal. `system_db`: the system volume while it is followed (else None, and it has no step).
pub fn loud_path(s: &Settings, r: &MathResult, system_db: Option<f64>) -> LoudPath {
    let row = |id: &str| r.rows.iter().find(|x| x.id == id).map_or(0.0, |x| x.db);
    let gear_and_system = r.rows.first().map_or(0.0, |x| x.db) + row("windows");
    // the system volume at which loud was set, else at the volume limit
    let system = system_db.map_or(0.0, |v| {
        v - s.gear.loud.and_then(|l| l.system_db).unwrap_or(20.0 * (f64::max(1.0, s.volume_warn_percent) / 100.0).log10())
    });
    // what the gear and the system volume add beyond that belongs to how loud the song is here
    let song = row("song") - REFERENCE_LUFS + gear_and_system + REFERENCE_LUFS - flat_at(&s.gear, &s.markers) - system;
    let parts = [
        ("song", song, true),
        ("even", row("replayGain") - s.preamp_db, true),
        ("loud", s.preamp_db, s.preamp_db.abs() >= 0.05),
        ("system", system, system_db.is_some()),
        ("volume", r.player_volume_db, true),
        ("limit", r.cap_cut_db, r.cap_cut_db <= -0.05),
        ("ceiling", r.clip_cut_db, r.clip_cut_db <= -0.05),
    ];
    let round = |x: f64| jround(x * 10.0) / 10.0;
    let mut sum = 0.0;
    let steps = parts
        .iter()
        .filter(|p| p.2)
        .map(|&(id, db, _)| {
            let from = round(sum);
            sum += db;
            PathStep { id: id.into(), from, to: round(sum), db: round(round(sum) - from) }
        })
        .collect();
    LoudPath { steps, heard: round(sum) }
}

#[cfg(test)]
#[path = "profiles_tests.rs"]
mod tests;
