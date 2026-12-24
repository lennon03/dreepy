//! `shared/settings.test.ts` and the older-version cases of `profiles.test.ts`, ported.

use super::*;
use crate::profiles::{add_profile, content_of, duplicate_profile, stored, switch_profile, synced};
use serde_json::json;

fn clean(v: &Value) -> Settings {
    clean_settings(v, &[], 60.0)
}

fn value(s: &Settings) -> Value {
    serde_json::to_value(s).unwrap()
}

/// Settings with something in every part.
fn full() -> Settings {
    let mut s = default_settings(60.0);
    add_profile(&mut s, "p1", None);
    s.groups[0].curve = CurveKind::Lut;
    s.groups[0].params = Some(CurveParams {
        offset: Some(0.1),
        lut: Some(vec![LutPoint { u: 0.0, factor: 0.0 }, LutPoint { u: 1.0, factor: 1.0 }]),
        ..Default::default()
    });
    s.groups[0].full_at_level_db = Some(41.25);
    s.groups[0].enabled = false;
    s.groups[1].full_at_marker = Some("low".into());
    s.fixed_filters = vec![Filter { kind: Some(FilterType::Lsq), enabled: false, ..filter(105.5, 0.707, -3.4) }];
    duplicate_profile(&mut s, "g2");
    s.gear.reference_db = Some(101.5);
    s.gear.unknown = true;
    s.preamp_db = -12.5;
    s.magic_ref_db = Some(70.0);
    s.ab_ids = vec![3, 1];
    let point = |level_db, marker: Option<&str>, name: &str, bass| EarPoint {
        level_db,
        marker: marker.map(String::from),
        name: name.into(),
        boosts: [("bass".to_string(), bass)].into(),
    };
    s.ear_results = vec![EarResult {
        id: "e1".into(),
        name: None,
        at: 1.0,
        song: "A - B".into(),
        names: [("bass".to_string(), "Bass".to_string())].into(),
        points: vec![point(50.0, None, "Quiet", 9.0), point(60.0, Some("low"), "Low", 4.0)],
    }];
    synced(&s)
}

#[test]
fn good_settings_come_back_unchanged() {
    for s in [default_settings(60.0), full()] {
        assert_eq!(clean(&value(&s)), s);
        assert_eq!(clean(&stored(&s)), s);
    }
}

#[test]
fn garbage_gives_the_defaults() {
    for x in [Value::Null, json!(5), json!("x"), json!([])] {
        assert_eq!(clean(&x), default_settings(60.0));
    }
    let mut want = default_settings(60.0);
    want.fixed_enabled = true; // something was saved
    want.profiles[0].fixed_enabled = true;
    assert_eq!(clean(&json!({})), want);
    // every part in turn replaced by something else: never panics, and always settings the app can use
    let s = full();
    let base = value(&s);
    let names = |s: &Settings| s.profiles.iter().map(|p| p.name.clone()).collect::<Vec<_>>();
    for k in base.as_object().unwrap().keys() {
        for bad in [Value::Null, json!(5), json!("x"), json!([null, 5, {}]), json!({"a": []})] {
            let mut v = base.clone();
            v[k] = bad.clone();
            let c = clean(&v);
            assert_eq!(clean(&value(&c)), c, "{k} = {bad}");
            assert!(c.profiles.iter().any(|p| p.id == c.profile_id), "{k} = {bad}");
            if k != "profiles" && k != "profileId" {
                assert_eq!(names(&c), names(&s), "{k} = {bad}");
            }
        }
    }
}

#[test]
fn the_fixed_eq_is_off_on_a_first_run_and_on_when_saved_settings_have_no_switch() {
    assert!(!clean(&Value::Null).fixed_enabled);
    let mut old = value(&full());
    old.as_object_mut().unwrap().remove("fixedEnabled");
    for p in old["profiles"].as_array_mut().unwrap() {
        p.as_object_mut().unwrap().remove("fixedEnabled");
    }
    assert!(clean(&old).fixed_enabled);
    let file = json!({"app": "Dreepy", "exportVersion": 1, "settings": old, "curves": []}).to_string();
    assert!(read_export(&file, 60.0).unwrap().settings.fixed_enabled);
    for on in [true, false] {
        old["fixedEnabled"] = json!(on);
        assert_eq!(clean(&old).fixed_enabled, on);
    }
}

#[test]
fn only_the_bad_part_is_lost() {
    let s = full();
    let mut v = value(&s);
    v["groups"] = Value::Null;
    v["markers"] = json!("x");
    v["preampDb"] = json!(900);
    v["fixedFilters"] = json!([null, {"freq": 100, "q": 1}, {"freq": 1e9, "q": 1, "gainDb": -99}]);
    let c = clean(&v);
    assert_eq!(c.groups, s.groups);
    assert_eq!(c.markers, s.markers);
    assert_eq!(c.preamp_db, 30.0);
    assert_eq!(c.fixed_filters, vec![filter(30000.0, 1.0, -20.0)]);
}

#[test]
fn what_is_active_is_kept_when_its_profile_is_not_in_the_list() {
    let s = full();
    let mut v = value(&s);
    let p = v["profiles"][1].clone();
    v["profiles"] = json!([p.clone(), p]);
    v["profileId"] = json!("gone");
    let mut c = clean(&v);
    assert_eq!(c.profiles.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), [BUILTIN_ID, "p1", "p1x"]);
    assert_eq!(c.gear, s.gear);
    assert!(fork_builtin(&mut c, "f"));
    assert_eq!(c.profiles.last().unwrap().groups, s.groups);
    assert_eq!(c.profiles.last().unwrap().gear, s.gear);
}

#[test]
fn a_new_builtin_replaces_the_old_one_and_an_edit_of_it_stays() {
    let mut old = default_settings(60.0);
    old.groups[0].power = 2.0;
    old.fixed_filters.pop();
    old.profiles[0].groups = old.groups.clone();
    old.profiles[0].fixed_filters = old.fixed_filters.clone();
    let mut c = clean(&value(&old));
    assert_eq!((&c.groups, &c.fixed_filters), (&default_groups(), &default_fixed()));
    assert!(!fork_builtin(&mut c, "f"));
    old.groups[0].power = 3.0;
    let mut e = clean(&value(&old));
    assert_eq!(e.groups[0].power, 3.0);
    assert_eq!(e.profiles[0].groups, default_groups());
    assert!(fork_builtin(&mut e, "f"));
}

#[test]
fn an_exported_file_is_read_and_anything_else_refused() {
    let s = full();
    let file = json!({
        "app": "Dreepy", "exportVersion": 1, "settings": stored(&s), "folders": ["x"],
        "curves": [{"id": "custom-a", "name": "A", "kind": "target", "builtIn": false, "points": [[100, 1], [20, 0.5]]}, {"id": "bad", "points": []}],
    });
    let text = file.to_string();
    let read = read_export(&text, 60.0).unwrap();
    assert_eq!(read.settings, s);
    assert_eq!(read.curves.len(), 1);
    assert_eq!(read.curves[0].points, vec![CurvePoint { freq: 20.0, db: 0.5 }, CurvePoint { freq: 100.0, db: 1.0 }]);
    // what we write is read again
    let again = read_export(&export_json(&s, &read.curves), 60.0).unwrap();
    assert_eq!((again.settings, again.curves), (s.clone(), read.curves));
    let with = |k: &str, v: Value| {
        let mut f = file.clone();
        f[k] = v;
        f.to_string()
    };
    for bad in ["".to_string(), "null".into(), "[]".into(), text[..text.len() - 40].to_string(), value(&s).to_string(), with("app", json!("Other")), with("settings", json!({}))] {
        assert!(read_export(&bad, 60.0).is_none(), "{bad:.60}");
    }
}

// ---------- an older version on the same settings ----------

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

const HEAD: [&str; 3] = ["gear", "markers", "volumeWarnPercent"];

fn index(x: &Value, list: &str, id: &str) -> usize {
    x[list].as_array().unwrap().iter().position(|p| p["id"] == id).unwrap()
}

/// What the version before did to the saved settings when a gear profile was picked there.
fn old_pick_gear(x: &mut Value, id: &str) {
    let now = index(x, "gearProfiles", x["gearProfileId"].as_str().unwrap());
    let to = index(x, "gearProfiles", id);
    for k in HEAD {
        x["gearProfiles"][now][k] = x[k].clone();
    }
    for k in HEAD {
        x[k] = x["gearProfiles"][to][k].clone();
    }
    x["gearProfileId"] = json!(id);
}

fn old_pick_eq(x: &mut Value, id: &str) {
    let now = index(x, "profiles", x["profileId"].as_str().unwrap());
    let to = index(x, "profiles", id);
    if x["profiles"][now]["id"] != BUILTIN_ID {
        for k in ["groups", "fixedFilters"] {
            x["profiles"][now][k] = x[k].clone();
        }
    }
    for k in ["groups", "fixedFilters"] {
        x[k] = x["profiles"][to][k].clone();
    }
    x["profileId"] = json!(id);
}

fn holds(s: &Settings, id: &str) -> Profile {
    let mut p = s.profiles.iter().find(|p| p.id == id).unwrap().clone();
    p.id.clear();
    p.name.clear();
    p
}

fn names(s: &Settings) -> Vec<&str> {
    s.profiles.iter().map(|p| p.name.as_str()).collect()
}

#[test]
fn older_version_only_opening_changes_nothing() {
    let mut x = stored(&two());
    // it replaces the built-in entry with its own, which holds nothing but the sound
    let b = &x["profiles"][0];
    x["profiles"][0] = json!({"id": BUILTIN_ID, "name": DEFAULT_PROFILE_NAME, "groups": b["groups"], "fixedFilters": b["fixedFilters"]});
    assert_eq!(clean(&x), synced(&two()));
}

#[test]
fn older_version_an_edit_goes_into_the_profile_in_use() {
    let mut x = stored(&two());
    x["fixedFilters"] = json!([{"freq": 50, "q": 1, "gainDb": 2}]);
    x["gear"]["kind"] = json!("speakers");
    let s = clean(&x);
    assert_eq!((s.profile_id.as_str(), s.gear.kind), (BUILTIN_ID, GearKind::Speakers));
    assert_eq!(names(&s), [DEFAULT_PROFILE_NAME, "HD 600"]);
    let b = two().profiles[1].clone();
    assert_eq!(holds(&s, "b"), Profile { id: String::new(), name: String::new(), ..b });
}

#[test]
fn older_version_picking_there_loses_nothing() {
    let t = two();
    let (a, b) = (holds(&t, BUILTIN_ID), holds(&t, "b"));
    let mut both = stored(&t);
    old_pick_gear(&mut both, "b");
    old_pick_eq(&mut both, "b");
    let s = clean(&both);
    assert_eq!(holds(&s, BUILTIN_ID), a);
    assert_eq!((holds(&s, "b").gear, holds(&s, "b").preamp_db), (b.gear.clone(), b.preamp_db));
    assert_eq!(s.gear, b.gear);
    for pick in [old_pick_gear, old_pick_eq] {
        let mut x = stored(&two());
        pick(&mut x, "b");
        let t = clean(&x);
        assert_eq!((holds(&t, BUILTIN_ID), holds(&t, "b")), (a.clone(), b.clone()));
        let heard: Gear = serde_json::from_value(x["gear"].clone()).unwrap();
        assert_eq!(t.gear, heard);
        assert_eq!(serde_json::to_value(&t.fixed_filters).unwrap().as_array().unwrap().len(), x["fixedFilters"].as_array().unwrap().len());
        assert_eq!(names(&t).len(), 3);
        assert_eq!(clean(&stored(&t)), t);
    }
}

#[test]
fn older_version_new_removed_and_renamed_ones() {
    let mut x = stored(&two());
    let (groups_, gear_, markers_) = (x["groups"].clone(), x["gear"].clone(), x["markers"].clone());
    x["profiles"].as_array_mut().unwrap().push(json!({"id": "n", "name": "Old EQ", "groups": groups_, "fixedFilters": []}));
    x["gearProfiles"].as_array_mut().unwrap().push(json!({"id": "g", "name": "Old gear", "gear": gear_, "markers": markers_, "volumeWarnPercent": 20}));
    let b = index(&x, "gearProfiles", "b");
    x["gearProfiles"][b]["name"] = json!("Sennheiser");
    assert_eq!(names(&clean(&x)), [DEFAULT_PROFILE_NAME, "Sennheiser · HD 600", "Old EQ", "Old gear"]);
    let mut y = stored(&two());
    y["profiles"].as_array_mut().unwrap().remove(1);
    y["gearProfiles"].as_array_mut().unwrap().remove(1);
    assert_eq!(names(&clean(&y)), [DEFAULT_PROFILE_NAME]);
}

#[test]
fn gear_that_is_exact_again_later_is_remembered() {
    let d = default_settings(60.0);
    let mut old = value(&d);
    old["gearProfiles"] = json!([{"id": "gear1", "name": "My gear", "gear": old["gear"], "markers": old["markers"], "volumeWarnPercent": 60}]);
    old["gearProfileId"] = json!("gear1");
    assert!(clean_settings(&old, &["gear1".into()], 60.0).gear.exact_later);
    assert!(!clean_settings(&old, &["other".into()], 60.0).gear.exact_later);
}

#[test]
fn a_host_with_another_volume_limit() {
    let s = from_json("{}", 100.0);
    assert_eq!(s.volume_warn_percent, 100.0);
    assert_eq!(content_of(&s, "x", "x").volume_warn_percent, 100.0);
}
