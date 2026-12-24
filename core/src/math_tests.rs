//! `shared/math.test.ts` ported, with its check values.

use super::*;
use crate::curves;

/// No markers, player at -40 dB so the volume cap does not hold the level.
fn clone() -> Settings {
    let mut s = known_gear();
    s.markers = vec![];
    s.player_volume_db = -40.0;
    s
}

fn tagged() -> Option<TrackLevel> {
    Some(TrackLevel { track_gain_db: Some(-4.0), loudness_lufs: None })
}

fn gain(g: f64) -> Option<TrackLevel> {
    Some(TrackLevel { track_gain_db: Some(g), loudness_lufs: None })
}

fn input(s: &Settings, windows: f64, track: Option<TrackLevel>) -> LevelInput {
    LevelInput {
        settings: s.clone(),
        system_volume_db: windows,
        track,
        sample_rate: 48000.0,
        silent: false,
        peak_db: None,
        no_cap: false,
        dac_db: None,
        boost_override: None,
    }
}

fn level(s: &Settings, windows: f64, track: Option<TrackLevel>) -> MathResult {
    compute_level(&input(s, windows, track))
}

fn close(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} is not {b} (±{tol})");
}

/// Settings + Windows volume that give exactly `d` dB below flat for a track tagged -4 dB.
fn at_d(d: f64) -> MathResult {
    let s = clone();
    let base = level(&s, 0.0, tagged()).level_db;
    level(&s, s.gear.flat_at_db - d - base, tagged())
}

#[test]
fn check_values_bass_and_treble() {
    for (d, bass, treble) in [(5.0, 1.59, 1.41), (9.0, 3.65, 2.74), (15.0, 7.5, 4.88), (18.0, 9.7, 6.0), (25.0, 9.7, 6.0)] {
        let r = at_d(d);
        close(r.below_flat_db, d, 1e-6);
        close(r.groups[0].boost_db, bass, 0.05);
        close(r.groups[1].boost_db, treble, 0.05);
    }
}

#[test]
fn check_value_top_of_scale() {
    let r = level(&clone(), 0.0, None);
    close(r.rows[0].db + r.rows[1].db, 133.3, 0.05);
}

#[test]
fn check_value_target_shift() {
    let read = |text: &str| -> Vec<CurvePoint> { crate::files::parse_curve(text) };
    let shift = target_shift(
        &read(include_str!("../data/kasier.csv")),
        &read(include_str!("../data/iem-df-tilt-0.4-bass-8.txt")),
    );
    close(shift, 61.0, 0.05);
}

#[test]
fn rows_add_up_to_the_level() {
    for track in [None, tagged(), Some(TrackLevel::default())] {
        let mut i = input(&clone(), -26.4, track);
        i.sample_rate = 44100.0;
        let r = compute_level(&i);
        close(r.rows.iter().map(|r| r.db).sum(), r.level_db, 1e-9);
    }
}

#[test]
fn songs_with_a_gain_and_the_fallback_total_minus_18() {
    let s = clone();
    for track in [tagged(), None, Some(TrackLevel::default())] {
        let r = level(&s, 0.0, track);
        let db = |id: &str| r.rows.iter().find(|x| x.id == id).unwrap().db;
        close(db("song") + db("replayGain"), -18.0, 1e-9);
    }
}

#[test]
fn the_preamp_is_added_to_the_track_gain() {
    let mut s = clone();
    let before = level(&s, 0.0, tagged());
    close(before.replay_gain_db, -4.0, 1e-9);
    s.preamp_db = -6.0;
    let after = level(&s, 0.0, tagged());
    close(after.replay_gain_db - before.replay_gain_db, -6.0, 1e-9);
    close(after.level_db - before.level_db, -6.0, 1e-9);
}

#[test]
fn clip_cut_cancels_boost_above_full_scale_and_is_never_positive() {
    let mut s = clone();
    s.player_volume_db = 0.0;
    s.preamp_db = 8.0; // cancels the fallback gain
    let r = level(&s, -60.0, None);
    assert!(r.peak_boost_db > 5.0);
    close(r.clip_cut_db, -r.peak_boost_db, 1e-9);
    close(r.final_level_db, r.level_db + r.clip_cut_db, 1e-9);
    close(level(&clone(), 0.0, tagged()).clip_cut_db, 0.0, 1e-12);
}

#[test]
fn switches_off_the_eq() {
    let mut s = clone();
    s.eq_enabled = false;
    let r = level(&s, -60.0, tagged());
    assert!(r.fixed.is_empty());
    assert_eq!(r.peak_boost_db, 0.0);
    assert!(r.groups.iter().all(|g| g.boost_db == 0.0));
}

#[test]
fn no_nan_with_garbage_input() {
    let mut s = clone();
    s.gear.starting_gain_db = f64::NAN;
    let r = level(&s, f64::NAN, None);
    assert!(r.level_db.is_finite() && r.clip_cut_db.is_finite());
}

#[test]
fn override_replaces_the_curve_and_scales_other_filters() {
    let mut s = clone();
    s.groups = vec![VolumeGroup {
        curve: CurveKind::Steady,
        full_at_db: 30.0,
        filters: vec![filter(20.0, 0.52, 12.8), filter(89.0, 0.32, 7.2)],
        ..default_groups().remove(0)
    }];
    let mut i = input(&s, -20.0, tagged());
    i.boost_override = Some([("bass".to_string(), 6.4)].into());
    let r = compute_level(&i);
    close(r.groups[0].boost_db, 6.4, 1e-9);
    close(r.groups[0].filters[0].gain_db, 6.4, 1e-9);
    close(r.groups[0].filters[1].gain_db, 7.2 * 6.4 / 12.8, 1e-9);
}

fn pts(p: &[(f64, f64)]) -> Vec<LevelBoost> {
    p.iter().map(|&(level_db, boost)| LevelBoost { level_db, boost }).collect()
}
fn fit(p: &[(f64, f64)], flat: f64, floor: Option<f64>) -> Option<EarFit> {
    ear_fit(&pts(p), flat, CurveKind::Power, floor)
}

#[test]
fn ear_fit_two_points_that_can_be_reached() {
    let f = fit(&[(54.0, 9.0), (62.0, 3.0)], 67.0, None).unwrap();
    close(f.gain_db, 9.0, 0.5);
    close(f.power.unwrap(), (3f64 / 9.0).ln() / (5f64 / 13.0).ln(), 0.05);
    assert!(f.exact);
}

#[test]
fn ear_fit_three_points_from_a_known_curve() {
    let p: Vec<(f64, f64)> = [54.0, 58.0, 63.0].iter().map(|&l| (l, 8.0 * ((67.0 - l) / 13.0f64).powf(1.8))).collect();
    let f = fit(&p, 67.0, None).unwrap();
    assert_eq!((f.gain_db, f.power, f.exact), (8.0, Some(1.8), true));
    assert!(f.miss_db < 0.1);
}

#[test]
fn ear_fit_nothing_to_fit() {
    assert!(fit(&[], 67.0, None).is_none());
    let one = fit(&[(54.0, 9.0)], 67.0, None).unwrap();
    assert_eq!((one.gain_db, one.power, one.params, one.span_db), (9.0, None, None, 13.0));
    assert!(fit(&[(70.0, 9.0), (75.0, 3.0)], 67.0, None).is_none());
    let f = fit(&[(54.0, 9.0), (67.0, 0.1)], 67.0, None).unwrap();
    assert_eq!((f.gain_db, f.power, f.exact), (9.0, None, true));
    let f = fit(&[(54.0, 9.0), (67.0, 2.0)], 67.0, None).unwrap();
    assert_eq!((f.power, f.exact), (None, false));
    let f = fit(&[(54.0, 0.02), (62.0, 0.0)], 67.0, None).unwrap();
    assert_eq!((f.gain_db, f.power, f.exact), (0.0, None, true));
}

#[test]
fn ear_fit_louder_at_loud_is_clamped_and_told() {
    let f = fit(&[(54.0, 4.0), (62.0, 8.0)], 67.0, None).unwrap();
    assert_eq!(f.power, Some(0.4));
    assert!(!f.exact);
    assert!(f.miss_db > 2.0);
}

#[test]
fn ear_fit_two_near_equal_dots_make_no_step_at_flat() {
    for p in [[(72.0, 5.0), (78.0, 5.0)], [(54.0, 5.0), (62.0, 5.0)], [(70.0, 5.0), (72.0, 5.0)]] {
        let flat = if p[0].0 >= 70.0 { 90.0 } else { 67.0 };
        let f = fit(&p, flat, Some(flat - 40.0)).unwrap();
        let power = f.power.unwrap();
        assert!(power >= 0.4);
        assert!(f.gain_db * (1.0 / f.span_db).powf(power) < 2.2);
        assert!(f.miss_db < 1.2);
    }
}

#[test]
fn ear_fit_enough_dots_may_say_something_unusual() {
    let p: Vec<(f64, f64)> = [54.0, 57.0, 60.0, 63.0, 65.0].iter().map(|&l| (l, 6.0 * ((67.0 - l) / 13.0f64).powf(0.3))).collect();
    assert!(fit(&p, 67.0, None).unwrap().miss_db < 0.3);
}

#[test]
fn ear_fit_the_boost_goes_on_below_the_quietest_dot() {
    let p = [(68.0, 7.0), (80.0, 2.6)];
    let at = |f: &EarFit, l: f64| f.gain_db * curve_shape(CurveKind::Power, f.power.unwrap(), (90.0 - l) / f.span_db, f.params.as_ref());
    let held = fit(&p, 90.0, None).unwrap();
    let on = fit(&p, 90.0, Some(50.0)).unwrap();
    assert_eq!(held.span_db, 22.0);
    assert!(on.span_db > 24.0);
    for (l, b) in p {
        assert!((at(&on, l) - b).abs() < 0.3);
    }
    assert!(at(&on, 66.0) > at(&on, 68.0));
    assert!(at(&on, 50.0) <= 7.0 + EAR_BEYOND_DB + 0.1);
    assert_eq!(fit(&p, 90.0, Some(66.0)).unwrap().span_db, 24.0);
    assert_eq!(fit(&p, 90.0, Some(75.0)).unwrap().span_db, 22.0);
    assert!(fit(&[(68.0, 19.0), (80.0, 7.0)], 90.0, Some(50.0)).unwrap().gain_db <= 20.0);
}

#[test]
fn ear_fit_same_level_twice_and_other_kinds() {
    let f = fit(&[(54.0, 8.0), (62.0, 3.0), (62.0, 5.0)], 67.0, None).unwrap();
    assert!(f.exact);
    close(f.gain_db, 8.0, 0.05);
    let n = ear_fit(&pts(&[(54.0, 8.0), (62.0, 6.0)]), 67.0, CurveKind::Natural, None).unwrap();
    assert_eq!((n.kind, n.exact, n.power), (CurveKind::Natural, true, None));
    assert!(n.params.unwrap().decay.unwrap() > 0.0);
}

#[test]
fn ear_fit_power_start_moves_only_for_a_boost_at_flat() {
    let f = fit(&[(54.0, 8.0), (60.0, 4.0), (64.0, 2.0)], 67.0, None).unwrap();
    assert_eq!(f.params.unwrap().out_offset, Some(0.0));
    let f = fit(&[(54.0, 8.0), (60.0, 4.0), (67.0, 2.0)], 67.0, None).unwrap();
    close(f.params.unwrap().out_offset.unwrap(), 0.25, 0.05);
    assert!(f.exact);
}

#[test]
fn ear_fit_round_trip_through_compute_level() {
    for (bq, bl) in [(9.7, 4.0), (6.0, 4.0), (-4.0, -1.0), (8.0, 0.8)] {
        let mut s = clone();
        let flat = s.gear.flat_at_db;
        let (quiet, loud) = (flat - 18.0, flat - 7.0);
        let f = fit(&[(quiet, bq), (loud, bl)], flat, None).unwrap();
        assert!(f.exact);
        s.groups = vec![VolumeGroup {
            power: f.power.unwrap(),
            full_at_db: flat - quiet,
            filters: vec![filter(100.0, 1.0, f.gain_db)],
            ..default_groups().remove(0)
        }];
        let base = level(&s, 0.0, tagged()).level_db;
        let at = |lvl: f64| level(&s, lvl - base, tagged()).groups[0].boost_db;
        assert!((at(quiet) - bq).abs() < 0.3);
        assert!((at(loud) - bl).abs() < 0.3);
    }
}

#[test]
fn peaking_response_peaks_at_the_centre() {
    let f = filter(1000.0, 1.0, 6.0);
    close(filter_response_db(&f, 1000.0, 48000.0), 6.0, 1e-6);
    assert!(filter_response_db(&f, 20.0, 48000.0).abs() < 0.1);
}

#[test]
fn curve_shapes_and_helpers() {
    close(curve_shape(CurveKind::Fast, 1.0, 1.0, None), 1.0, 1e-9);
    close(curve_shape(CurveKind::Steady, 1.0, 0.3, None), 0.3, 1e-9);
    assert_eq!(curve_shape(CurveKind::Power, 2.0, f64::NAN, None), 0.0);
    assert_eq!(curves::all().len(), 9);
    close(log_freqs(5, 10.0, 1000.0)[2], 100.0, 1e-6);
    close(interpolate_curve(&[CurvePoint { freq: 10.0, db: 0.0 }, CurvePoint { freq: 1000.0, db: 10.0 }], &[100.0])[0], 5.0, 1e-9);
    let range = LevelRange { min_db: 40.0, max_db: 80.0 };
    assert_eq!([40.0, 60.0, 80.0, 90.0].map(|l| level_percent(l, range)), [0.0, 50.0, 100.0, 125.0]);
}

#[test]
fn spots_a_gain_held_back_by_clipping_protection() {
    assert!(is_gain_capped(Some(6.02), Some(0.5)));
    assert!(!is_gain_capped(Some(4.0), Some(0.5)));
    assert!(is_gain_capped(Some(0.0), Some(1.05)));
    assert!(!is_gain_capped(Some(-7.0), Some(1.05)));
    assert!(!is_gain_capped(Some(3.0), None));
}

#[test]
fn a_measured_loudness_replaces_the_tags() {
    let s = clone();
    let with = level(&s, 0.0, Some(TrackLevel { track_gain_db: Some(4.0), loudness_lufs: Some(-26.0) })).level_db;
    close(with, level(&s, 0.0, gain(4.0)).level_db - 4.0, 1e-6);
}

#[test]
fn the_system_volume_warning_caps_the_volume_not_a_marker() {
    let mut s = clone();
    let cap = volume_cap_db(&s);
    close(cap, s.gear.starting_gain_db + 20.0 * (s.volume_warn_percent / 100.0).log10() - 18.0, 1e-9);
    let mut open = input(&s, 0.0, tagged());
    open.no_cap = true;
    let open = compute_level(&open);
    let r = level(&s, 0.0, tagged());
    close(r.level_db, f64::min(open.level_db, cap), 1e-9);
    close(r.rows.iter().map(|r| r.db).sum(), r.level_db, 1e-9);
    s.markers = vec![Marker { id: "a".into(), name: "A".into(), db: 10.0 }];
    assert_eq!(volume_cap_db(&s), cap);
    assert_eq!(level(&s, -80.0, tagged()).cap_cut_db, 0.0);
    assert_eq!(loudest_db(&s.markers), Some(10.0));
    assert_eq!(loudest_db(&[]), None);
}

#[test]
fn turning_the_volume_down_never_makes_it_louder() {
    let t = |g: f64, l: f64| Some(TrackLevel { track_gain_db: Some(g), loudness_lufs: Some(l) });
    let tracks = [t(-10.0, -8.0), t(0.0, -18.0), t(10.0, -28.0), None];
    let (mut capped, mut cut) = (0, 0);
    let shipped = default_settings(60.0);
    let setups = [(&shipped, unread_system_db(&shipped)), (&shipped, 0.0), (&known_gear(), 0.0)];
    for (base, windows) in setups {
        for volume_eq in [true, false] {
            for preamp in [0.0, 3.0, 6.0] {
                for track in tracks {
                    let mut s = base.clone();
                    s.volume_eq_enabled = volume_eq;
                    s.preamp_db = preamp;
                    let mut above = f64::INFINITY;
                    let mut i = input(&s, windows, track);
                    let mut pv = 0.0;
                    while pv >= PLAYER_MIN_DB {
                        i.settings.player_volume_db = pv;
                        let r = compute_level(&i);
                        let out = r.replay_gain_db + r.player_volume_db + r.clip_cut_db + r.cap_cut_db;
                        assert!(out <= above + 1e-9);
                        assert!(out + r.peak_boost_db <= 1e-9);
                        assert!(r.level_db <= volume_cap_db(&s) + 1e-9);
                        assert!(r.final_level_db <= volume_cap_db(&s) + 1e-9);
                        above = out;
                        capped += u32::from(r.cap_cut_db < 0.0);
                        cut += u32::from(r.clip_cut_db < 0.0);
                        pv -= 1.0;
                    }
                }
            }
        }
    }
    assert!(capped > 0 && cut > 0);
}

#[test]
fn percent_needs_two_markers_at_different_levels() {
    let m = |id: &str, db| Marker { id: id.into(), name: id.into(), db };
    assert!(percent_range(&[]).is_none());
    assert!(percent_range(&[m("a", 50.0)]).is_none());
    assert!(percent_range(&[m("a", 50.0), m("b", 50.0)]).is_none());
    assert_eq!(percent_range(&[m("b", 70.0), m("a", 50.0)]), Some(LevelRange { min_db: 50.0, max_db: 70.0 }));
}

#[test]
fn flat_at_follows_a_marker_or_the_custom_number() {
    let mut s = clone();
    s.markers = vec![Marker { id: "m1".into(), name: "One".into(), db: 70.0 }, Marker { id: "m2".into(), name: "Two".into(), db: 78.0 }];
    let flat = |s: &Settings| flat_at(&s.gear, &s.markers);
    s.gear.flat_at_marker = None;
    assert_eq!(flat(&s), s.gear.flat_at_db);
    for (id, want) in [("m1", 70.0), ("m2", 78.0), ("gone", s.gear.flat_at_db)] {
        s.gear.flat_at_marker = Some(id.into());
        assert_eq!(flat(&s), want);
    }
    s.gear.flat_at_marker = Some("m2".into());
    s.markers.clear();
    assert_eq!(flat(&s), s.gear.flat_at_db);
}

#[test]
fn full_at_a_marker_is_the_distance_below_flat() {
    let mut s = clone();
    s.markers = vec![Marker { id: "lo".into(), name: "Lo".into(), db: 50.0 }, Marker { id: "hi".into(), name: "Hi".into(), db: 70.0 }];
    s.gear.flat_at_marker = Some("hi".into());
    let g = |marker: Option<&str>| VolumeGroup {
        curve: CurveKind::Steady,
        power: 1.0,
        full_at_marker: marker.map(String::from),
        filters: vec![filter(100.0, 1.0, 6.0)],
        ..default_groups().remove(0)
    };
    let full = |m| full_at_db_of(&g(m), &s.gear, &s.markers);
    assert_eq!((full(Some("lo")), full(Some("hi")), full(Some("gone")), full(None)), (20.0, 18.0, 18.0, 18.0));
    s.groups = vec![g(Some("lo"))];
    let at = |lvl: f64| {
        let mut i = input(&s, 0.0, tagged());
        i.no_cap = true;
        let base = compute_level(&i).level_db;
        i.system_volume_db = lvl - base;
        compute_level(&i).groups[0].u
    };
    close(at(50.0), 1.0, 1e-9);
    close(at(60.0), 0.5, 1e-9);
}

#[test]
fn estimated_gear_is_90_db_at_the_warning_which_is_also_the_cap() {
    let mut s = known_gear();
    s.gear.estimated = true;
    s.volume_warn_percent = 40.0;
    s.player_volume_db = 0.0;
    let track = Some(TrackLevel { track_gain_db: Some(0.0), loudness_lufs: Some(-18.0) });
    close(level(&s, 20.0 * 0.4f64.log10(), track).level_db, 90.0, 1e-5);
    close(level(&s, 0.0, track).level_db, 90.0, 1e-5);
}

fn peak_settings() -> Settings {
    let mut s = default_settings(60.0);
    s.player_volume_db = 0.0;
    s.preamp_db = 0.0;
    s.fixed_enabled = true;
    s.fixed_filters = vec![filter(3000.0, 1.0, 6.0)];
    s
}

#[test]
fn the_loudest_sample_stays_at_or_under_full_scale() {
    let s = peak_settings();
    let at = |peak: Option<f64>, g: f64| {
        let mut i = input(&s, -20.0, gain(g));
        i.peak_db = peak;
        compute_level(&i)
    };
    for peak in [-20.0, -6.0, -0.1, 0.0, 1.4] {
        for g in [-9.0, 0.0, 4.0, 12.0] {
            let r = at(Some(peak), g);
            let out = peak + r.peak_boost_db + r.replay_gain_db + r.player_volume_db + r.cap_cut_db + r.clip_cut_db;
            assert!(out <= 1e-9);
            if r.clip_cut_db < 0.0 {
                close(out, 0.0, 1e-9);
            }
        }
    }
    assert!(at(Some(-8.0), 4.0).clip_cut_db > at(None, 4.0).clip_cut_db);
    assert_eq!(at(None, 4.0).clip_cut_db, at(Some(0.0), 4.0).clip_cut_db);
}

#[test]
fn the_peak_does_not_count_where_it_does_not_say_what_comes_out() {
    let none = HeadroomChain::default();
    let multi = HeadroomChain { multichannel: true, ..none };
    assert_eq!(headroom_peak_db(Some(-8.0), none), -8.0);
    assert_eq!(headroom_peak_db(None, none), 0.0);
    assert_eq!(headroom_peak_db(Some(-8.0), HeadroomChain { lab_gain: true, ..none }), 0.0);
    assert_eq!(headroom_peak_db(Some(-8.0), HeadroomChain { convolution: true, ..none }), 0.0);
    close(mix_peak_db(), 7.66, 0.005);
    assert_eq!(headroom_peak_db(None, multi), mix_peak_db());
    assert_eq!(headroom_peak_db(Some(-1.5), multi), -1.5);
    assert_eq!(headroom_peak_db(None, HeadroomChain { convolution: true, ..multi }), mix_peak_db());
    assert_eq!(headroom_peak_db(Some(-1.5), HeadroomChain { lab_gain: true, ..multi }), 0.0);
    assert_eq!(headroom_peak_db(Some(3.0), HeadroomChain { lab_gain: true, ..multi }), 3.0);
}
