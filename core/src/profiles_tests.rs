//! `shared/profiles.test.ts`, `gear.test.ts`, `loud.test.ts` and `amount.test.ts` ported.

use super::*;
use crate::math::{compute_level, gear_base_db, loudest_db, unread_system_db};
use crate::settings::clean_settings;

fn close(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} is not {b} (±{tol})");
}

fn fresh() -> Settings {
    default_settings(60.0)
}

fn level_with(s: &Settings, windows: f64, track: Option<TrackLevel>, no_cap: bool) -> MathResult {
    compute_level(&LevelInput {
        settings: s.clone(),
        system_volume_db: windows,
        track,
        sample_rate: 48000.0,
        silent: false,
        peak_db: None,
        no_cap,
        dac_db: None,
        boost_override: None,
    })
}

fn track(g: f64, l: Option<f64>) -> Option<TrackLevel> {
    Some(TrackLevel { track_gain_db: Some(g), loudness_lufs: l })
}

#[test]
fn profiles_keep_their_own_bands_when_switching() {
    let mut s = fresh();
    duplicate_profile(&mut s, "b");
    let names: Vec<_> = s.profiles.iter().map(|p| p.name.clone()).collect();
    assert_eq!(names, [DEFAULT_PROFILE_NAME.to_string(), format!("{DEFAULT_PROFILE_NAME} copy")]);
    s.fixed_filters = vec![filter(100.0, 1.0, 3.0)];
    switch_profile(&mut s, BUILTIN_ID);
    assert_eq!(s.fixed_filters, default_fixed());
    switch_profile(&mut s, "b");
    assert_eq!(s.fixed_filters, vec![filter(100.0, 1.0, 3.0)]);
}

#[test]
fn removing_goes_to_the_builtin_which_cannot_be_removed() {
    let mut s = fresh();
    add_profile(&mut s, "b", None);
    add_profile(&mut s, "c", None);
    switch_profile(&mut s, "b");
    remove_profile(&mut s);
    assert_eq!(s.profile_id, BUILTIN_ID);
    assert_eq!(s.profiles.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), [BUILTIN_ID, "c"]);
    remove_profile(&mut s);
    assert_eq!((s.profiles.len(), s.profile_id.as_str()), (2, BUILTIN_ID));
}

#[test]
fn the_limit_leaves_the_builtin_out_and_a_fork_ignores_it() {
    let mut s = fresh();
    for i in 0..MAX_PROFILES + 3 {
        add_profile(&mut s, &format!("n{i}"), None);
    }
    assert_eq!(s.profiles.len(), MAX_PROFILES + 1);
    switch_profile(&mut s, BUILTIN_ID);
    s.fixed_filters.clear();
    assert!(fork_builtin(&mut s, "f"));
    assert_eq!(s.profiles.len(), MAX_PROFILES + 2);
}

#[test]
fn fork_saves_edits_of_the_builtin_in_a_new_profile() {
    let mut s = fresh();
    assert!(!fork_builtin(&mut s, "f1"));
    s.groups[0].filters[0].gain_db = 5.0;
    assert!(fork_builtin(&mut s, "f1"));
    assert_eq!(s.profile_id, "f1");
    assert_eq!(s.profiles[1].name, format!("Custom {DEFAULT_PROFILE_NAME}"));
    assert_eq!(s.profiles[1].gear, s.gear);
    assert_eq!(s.profiles[0].groups, default_groups());
    assert_eq!(s.profiles[1].groups[0].filters[0].gain_db, 5.0);
    assert!(!fork_builtin(&mut s, "f2"));
    switch_profile(&mut s, BUILTIN_ID);
    assert_eq!(s.groups, default_groups());
    s.fixed_filters.clear();
    assert!(fork_builtin(&mut s, "f2"));
    assert_eq!(s.profiles.last().unwrap().name, format!("Custom {DEFAULT_PROFILE_NAME} (2)"));
}

/// A second profile with everything different.
fn two() -> Settings {
    let mut s = known_gear();
    add_profile(&mut s, "b", None);
    s.profiles[1].name = "HD 600".into();
    s.fixed_filters = vec![filter(100.0, 1.0, 3.0)];
    s.groups[0].power = 2.0;
    s.groups[1].full_at_level_db = Some(60.0);
    s.gear.kind = GearKind::Headphones;
    s.gear.starting_gain_db = 90.0;
    s.gear.iem_curve_id = "x".into();
    s.markers = vec![Marker { id: "a".into(), name: "A".into(), db: 50.0 }, Marker { id: "max".into(), name: "M".into(), db: 85.0 }];
    s.volume_warn_percent = 30.0;
    s.preamp_db = -3.0;
    s.volume_eq_enabled = false;
    s.fixed_enabled = true;
    switch_profile(&mut s, BUILTIN_ID);
    s
}

#[test]
fn a_profile_switches_all_it_holds_and_back_changes_nothing() {
    let level = |s: &Settings| level_with(s, -10.0, track(-6.0, Some(-12.0)), false);
    let mut s = two();
    let was = s.clone();
    let heard = level(&s);
    switch_profile(&mut s, "b");
    assert_eq!(s.gear.kind, GearKind::Headphones);
    assert_eq!((s.volume_warn_percent, s.preamp_db, s.boost_amount, s.volume_eq_enabled, s.fixed_enabled, s.markers.len()), (30.0, -3.0, 1.0, false, true, 2));
    assert_ne!(level(&s), heard);
    switch_profile(&mut s, BUILTIN_ID);
    assert_eq!(s, was);
    assert_eq!(level(&s), heard);
}

#[test]
fn the_builtin_keeps_its_sound_and_takes_headphones_and_levels() {
    let mut s = fresh();
    s.gear.kind = GearKind::Speakers;
    s.preamp_db = -4.0;
    assert!(!fork_builtin(&mut s, "f"));
    add_profile(&mut s, "b", None);
    switch_profile(&mut s, BUILTIN_ID);
    assert_eq!((s.gear.kind, s.preamp_db), (GearKind::Speakers, -4.0));
    assert_eq!(s.profiles[0].groups, default_groups());
}

#[test]
fn add_starts_with_the_builtin_sound_without_the_loud_that_was_said() {
    let mut s = known_gear();
    s.preamp_db = -20.0;
    s.gear.loud = Some(GearLoud { system_db: None, gain_db: -2.0, shift_db: -18.0, borrowed: false });
    add_profile(&mut s, "n", None);
    assert_eq!(s.profiles.last().unwrap().name, "Profile 2");
    assert!(s.gear.estimated && s.gear.loud.is_none());
    assert_eq!((s.preamp_db, s.fixed_enabled), (-2.0, false));
    assert_eq!(s.groups, default_groups());
}

#[test]
fn names_of_copies_stay_apart_and_renaming() {
    let mut s = two();
    switch_profile(&mut s, "b");
    duplicate_profile(&mut s, "c");
    switch_profile(&mut s, "b");
    duplicate_profile(&mut s, "d");
    let names: Vec<_> = s.profiles[1..].iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["HD 600", "HD 600 copy", "HD 600 copy (2)"]);
    rename_profile(&mut s, "d", "HD 600");
    assert_eq!(s.profiles[3].name, "HD 600 (2)");
    rename_profile(&mut s, BUILTIN_ID, "x");
    assert_eq!(s.profiles[0].name, DEFAULT_PROFILE_NAME);
}

#[test]
fn the_player_volume_gives_up_what_a_switch_would_make_a_blast() {
    let (mut a, mut b) = (fresh(), fresh());
    assert_eq!(switch_cut_db(&a, &b, 0.0), 0.0);
    assert_eq!(switch_cut_db(&a, &b, -6.0), -6.0);
    a.gear.loud = Some(GearLoud { system_db: None, gain_db: 0.0, shift_db: -20.0, borrowed: false });
    a.preamp_db = -20.0;
    assert_eq!(switch_cut_db(&a, &b, 0.0), -20.0);
    b.gear.loud = Some(GearLoud { system_db: None, gain_db: 0.0, shift_db: -5.0, borrowed: false });
    assert_eq!(switch_cut_db(&a, &b, 0.0), 0.0);
}

// ---------- gear ----------

#[test]
fn gear_base_and_rows() {
    let mut s = known_gear();
    assert_eq!(gear_base_db(&s.gear, 60.0), 133.3);
    s.gear.unknown = true; // not set up yet: nothing changes
    assert_eq!(gear_base_db(&s.gear, 60.0), 133.3);
    let rows = |s: &Settings| level_with(s, -20.0, track(-6.0, None), true).rows;
    assert_eq!(rows(&s)[0].id, "startingGain");
    s.gear.reference_db = Some(100.0);
    assert_eq!(gear_base_db(&s.gear, 60.0), 100.0);
    assert_eq!(rows(&s)[0], LevelRow { id: "reference".into(), label: "Set up by ear".into(), db: 100.0 });
    assert!(!rows(&s).iter().any(|r| r.id == "startingGain"));
}

#[test]
fn calibrate_puts_the_comfortable_volume_and_the_loudest_marker_at_comfort() {
    let level = |s: &Settings| level_with(s, -12.0, track(-6.0, None), true).level_db;
    let mut s = known_gear();
    s.gear.comfort_db = 75.0;
    calibrate(&mut s, level(&known_gear()));
    assert!(s.gear.unknown);
    close(level(&s), 75.0, 1e-9);
    assert_eq!(loudest_db(&s.markers), Some(75.0));

    let mut s = known_gear();
    let gaps = |s: &Settings| s.markers.iter().map(|m| m.db - s.markers[3].db).collect::<Vec<_>>();
    let before = gaps(&s);
    calibrate(&mut s, 90.0);
    assert_eq!(gaps(&s), before);
    let mut n = known_gear();
    n.markers.clear();
    calibrate(&mut n, 90.0);
    assert_eq!(n.markers, [Marker { id: "max".into(), name: "Dangerously high".into(), db: 80.0 }]);
}

#[test]
fn set_unknown_on_and_off_restores_the_markers() {
    let mut s = known_gear();
    let at = level_with(&s, -12.0, track(-6.0, None), true).level_db;
    calibrate(&mut s, at);
    let (markers, flat) = (s.markers.clone(), s.gear.flat_at_db);
    set_unknown(&mut s, false);
    assert_eq!(gear_base_db(&s.gear, 60.0), 133.3);
    assert_ne!(s.markers, markers);
    set_unknown(&mut s, true);
    for (a, b) in s.markers.iter().zip(&markers) {
        close(a.db, b.db, 0.05);
    }
    close(s.gear.flat_at_db, flat, 0.05);
    let mut t = known_gear();
    set_unknown(&mut t, true);
    assert_eq!(t.markers, known_gear().markers);
}

#[test]
fn set_comfort_moves_the_reference_and_the_markers_in_unknown_mode() {
    let mut s = known_gear();
    set_comfort(&mut s, 90.0);
    assert_eq!((s.gear.comfort_db, s.gear.reference_db), (90.0, None));
    calibrate(&mut s, 50.0);
    let reference = s.gear.reference_db.unwrap();
    set_comfort(&mut s, 85.0);
    assert_eq!(s.gear.reference_db, Some(reference - 5.0));
    assert_eq!(loudest_db(&s.markers), Some(85.0));
    let mut t = known_gear();
    t.gear.reference_db = Some(100.0);
    set_comfort(&mut t, 90.0);
    assert_eq!(t.gear.reference_db, Some(110.0));
    assert_eq!(t.markers, known_gear().markers);
}

#[test]
fn shift_levels_rounds_to_a_hundredth_and_specs() {
    let mut s = known_gear();
    shift_levels(&mut s, 0.123456);
    assert_eq!(s.markers[1].db, 54.12);
    assert_eq!(s.gear.flat_at_db, 80.12);
    assert_eq!(max_from_specs(121.0, 4.1), 133.3);
}

// ---------- loud ----------

#[test]
fn percent_of_loud_is_on_the_slider_scale() {
    assert_eq!([0.0, -10.0, 10.0, -200.0].map(percent_of_loud), [100, 49, 200, 1]);
}

#[test]
fn the_steps_of_the_loud_path_add_up() {
    for base in [fresh(), known_gear()] {
        for preamp in [-20.0, -10.0, 0.0, 6.0] {
            for volume in [0.0, -12.0, -40.0] {
                let mut s = base.clone();
                s.preamp_db = preamp;
                s.player_volume_db = volume;
                for t in [track(0.0, None), track(-8.8, Some(-9.2)), track(7.8, Some(-25.8)), None] {
                    let windows = unread_system_db(&s);
                    let r = level_with(&s, windows, t, false);
                    let p = loud_path(&s, &r, Some(windows));
                    close(p.steps.iter().map(|x| x.db).sum(), p.heard, 0.05);
                    close(p.heard, heard_db(&s, &r), 0.051);
                }
            }
        }
    }
}

// ---------- the amount folded into the groups ----------

/// An own profile (or the built-in one) with this amount.
fn saved(amount: f64, own: bool) -> Settings {
    let mut s = fresh();
    if own {
        add_profile(&mut s, "a", None);
    }
    s.boost_amount = amount;
    s
}

fn load(s: &Settings) -> Settings {
    clean_settings(&stored(s), &[], 60.0)
}

/// Every filter's gain at several volumes.
fn heard(s: &Settings) -> Vec<f64> {
    [0.0, -6.0, -12.0, -20.0, -35.0, -60.0]
        .iter()
        .flat_map(|&v| {
            let mut s = s.clone();
            s.player_volume_db = v;
            let r = level_with(&s, unread_system_db(&s), track(-4.0, None), false);
            r.groups.into_iter().flat_map(|g| g.filters.into_iter().map(|f| f.gain_db)).collect::<Vec<_>>()
        })
        .collect()
}

fn same(a: &[f64], b: &[f64]) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        close(*x, *y, 1e-9);
    }
}

#[test]
fn the_amount_folds_into_the_groups_with_the_same_sound() {
    for amount in [0.05, 0.5, 0.95, 1.2, 1.5] {
        let before = saved(amount, true);
        let s = load(&before);
        same(&heard(&s), &heard(&before));
        assert_eq!((s.boost_amount, s.profiles.iter().find(|p| p.id == "a").unwrap().boost_amount, s.volume_eq_enabled), (1.0, 1.0, true));
        same(&heard(&load(&s)), &heard(&before));
    }
}

#[test]
fn the_amount_folds_in_every_profile() {
    let mut s = saved(0.5, true);
    add_profile(&mut s, "b", None);
    s.boost_amount = 1.3;
    let mut before = s.clone();
    let mut after = load(&s);
    for id in ["a", "b", "a"] {
        switch_profile(&mut before, id);
        switch_profile(&mut after, id);
        same(&heard(&after), &heard(&before));
        assert_eq!(after.boost_amount, 1.0);
    }
}

#[test]
fn an_amount_of_about_zero_switches_the_boost_off() {
    let s = load(&saved(0.01, true));
    assert_eq!((s.volume_eq_enabled, s.boost_amount), (false, 1.0));
    assert_eq!(s.groups, saved(0.0, true).groups);
}

#[test]
fn a_gain_that_would_pass_20_db_keeps_the_amount() {
    let mut before = saved(1.5, true);
    before.groups[0].filters[0].gain_db = 18.0;
    let s = load(&before);
    assert_eq!((s.boost_amount, s.groups[0].filters[0].gain_db), (1.5, 18.0));
    same(&heard(&s), &heard(&before));
}

#[test]
fn the_builtin_in_use_moves_what_it_held_to_its_own_profile() {
    let before = saved(0.5, false);
    let s = load(&before);
    same(&heard(&s), &heard(&before));
    assert_eq!((s.profile_id.as_str(), s.boost_amount, s.profiles[0].boost_amount), ("p-amount", 1.0, 1.0));
    assert_eq!(s.profiles[0].groups, default_groups());
    assert_eq!(load(&s).profiles.len(), 2);
}

#[test]
fn the_builtin_not_in_use_keeps_its_amount_until_it_is() {
    let mut s = saved(0.5, false);
    add_profile(&mut s, "a", None);
    let mut before = s.clone();
    let mut after = load(&s);
    assert_eq!(after.profiles.iter().find(|p| p.id == BUILTIN_ID).unwrap().boost_amount, 0.5);
    switch_profile(&mut before, BUILTIN_ID);
    switch_profile(&mut after, BUILTIN_ID);
    same(&heard(&after), &heard(&before));
    let next = load(&after);
    same(&heard(&next), &heard(&before));
    assert_eq!((next.profile_id.as_str(), next.boost_amount), ("p-amount", 1.0));
}

#[test]
fn folding_may_cut_what_a_filter_cannot_hold() {
    let mut s = saved(1.5, true);
    s.groups[0].filters[0].gain_db = 18.0;
    assert!(fold_amount(&mut s.groups, &mut s.boost_amount, &mut s.volume_eq_enabled, true));
    assert_eq!((s.boost_amount, s.groups[0].filters[0].gain_db), (1.0, 20.0));
}
