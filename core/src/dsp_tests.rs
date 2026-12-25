use super::*;
use crate::convolution::tests::wav;
use crate::defaults::{default_settings, filter};
use crate::math::{combined_response_db, compute_level};

const SR: u32 = 48000;

fn result(volume: f64) -> MathResult {
    let mut s = default_settings(60.0);
    s.player_volume_db = volume;
    s.fixed_enabled = true;
    compute_level(&LevelInput {
        settings: s,
        system_volume_db: -4.4,
        track: Some(TrackLevel { track_gain_db: Some(-6.0), loudness_lufs: None }),
        sample_rate: f64::from(SR),
        silent: false,
        peak_db: Some(-1.0),
        no_cap: false,
        dac_db: None,
        boost_override: None,
    })
}

const ALL: ApplyOptions = ApplyOptions { apply_volume: true, apply_replay_gain: true };

fn sine(freq: f64, n: usize) -> Vec<f64> {
    (0..n).map(|i| (2.0 * std::f64::consts::PI * freq * i as f64 / f64::from(SR)).sin()).collect()
}

/// The gain in dB the chain gives a settled sine.
fn heard(p: &Shared, freq: f64) -> f64 {
    let mut a = sine(freq, SR as usize);
    let mut b = a.clone();
    p.process_planar(&mut [&mut a, &mut b]);
    let rms = |x: &[f64]| (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt();
    assert_eq!(a, b);
    20.0 * (rms(&a[SR as usize / 2..]) / rms(&sine(freq, SR as usize / 2))).log10()
}

#[test]
fn a_processor_nothing_was_set_on_leaves_the_sound_alone() {
    let p = Shared::new(SR, 2);
    assert!(p.is_transparent());
    let mut a = sine(440.0, 3000);
    let was = a.clone();
    let mut b = a.clone();
    p.process_planar(&mut [&mut a, &mut b]);
    assert_eq!(a, was);
}

#[test]
fn what_is_heard_is_what_compute_level_says() {
    for volume in [0.0, -20.0, -40.0] {
        let r = result(volume);
        let p = Shared::new(SR, 2);
        p.apply(&r, ALL);
        assert!(!p.is_transparent());
        let filters: Vec<Filter> = r.fixed.iter().chain(r.groups.iter().flat_map(|g| &g.filters)).copied().collect();
        let freqs = [31.0, 100.0, 450.0, 1000.0, 9100.0];
        let want = combined_response_db(&filters, &freqs, f64::from(SR));
        for (f, w) in freqs.iter().zip(want) {
            let w = w + r.replay_gain_db + r.cap_cut_db + r.clip_cut_db + r.player_volume_db;
            let got = heard(&p, *f);
            assert!((got - w).abs() < 0.05, "{volume} dB at {f} Hz: {got} is not {w}");
            p.reset();
            p.apply(&r, ALL);
        }
    }
}

#[test]
fn volume_and_song_gain_can_be_left_to_the_player() {
    let r = result(-20.0);
    let p = Shared::new(SR, 2);
    p.apply(&r, ApplyOptions { apply_volume: false, apply_replay_gain: false });
    let want = combined_response_db(&r.fixed.iter().chain(r.groups.iter().flat_map(|g| &g.filters)).copied().collect::<Vec<_>>(), &[1000.0], 48000.0)[0];
    assert!((heard(&p, 1000.0) - (want + r.cap_cut_db + r.clip_cut_db)).abs() < 0.05);
}

#[test]
fn silent_and_muted_are_silent() {
    let mut r = result(0.0);
    r.silent = true;
    let p = Shared::new(SR, 2);
    p.apply(&r, ALL);
    let mut a = sine(440.0, 100);
    let mut b = a.clone();
    p.process_planar(&mut [&mut a, &mut b]);
    assert!(a.iter().all(|v| *v == 0.0));
    p.apply(&result(-60.0), ALL);
    p.reset();
    let mut a = sine(440.0, 100);
    let mut b = a.clone();
    p.process_planar(&mut [&mut a, &mut b]);
    assert!(a.iter().all(|v| *v == 0.0));
}

/// A flat result with this gain, cut and volume.
fn flat(gain_db: f64, cut_db: f64, volume_db: f64) -> MathResult {
    MathResult {
        rows: vec![],
        level_db: 0.0,
        below_flat_db: 0.0,
        groups: vec![],
        fixed: vec![],
        replay_gain_db: gain_db,
        player_volume_db: volume_db,
        peak_boost_db: 0.0,
        clip_cut_db: cut_db,
        final_level_db: 0.0,
        silent: false,
        cap_cut_db: 0.0,
    }
}

fn run(p: &Shared, n: usize) -> Vec<f64> {
    let (mut a, mut b) = (vec![1.0; n], vec![1.0; n]);
    p.process_planar(&mut [&mut a, &mut b]);
    a
}

#[test]
fn changes_ramp_without_a_step_and_turning_down_does_not_wait() {
    let p = Shared::new(SR, 2);
    p.apply(&flat(0.0, 0.0, 0.0), ALL);
    run(&p, 100);
    p.apply(&flat(0.0, 0.0, -20.0), ALL);
    let out = run(&p, 4000);
    assert!(out[0] < 1.0 && out[0] > 0.99, "{}", out[0]);
    // 30 ms, up to the next block of 64
    assert!((out[1471] - 0.1).abs() < 1e-9, "{}", out[1471]);
    assert!(out.windows(2).all(|w| w[1] <= w[0] && w[0] - w[1] < 0.001));
}

#[test]
fn a_growing_cut_comes_before_the_boost() {
    let p = Shared::new(SR, 2);
    p.apply(&flat(0.0, 0.0, 0.0), ALL);
    run(&p, 100);
    p.apply(&flat(6.0, -6.0, 0.0), ALL);
    let out = run(&p, 4000);
    // never above where it started while the two move
    assert!(out.iter().all(|v| *v <= 1.0 + 1e-9), "{:?}", out.iter().copied().fold(0.0, f64::max));
    assert!((out[1471] - lin(-6.0)).abs() < 0.02, "{}", out[1471]);
    assert!((out[3999] - 1.0).abs() < 1e-9);
}

#[test]
fn filters_move_smoothly_and_fade_out_when_gone() {
    let p = Shared::new(SR, 1);
    let mut r = flat(0.0, 0.0, 0.0);
    r.fixed = vec![filter(100.0, 1.0, 12.0)];
    p.apply(&r, ALL);
    let mut x = sine(100.0, 9600);
    p.process_planar(&mut [&mut x]);
    // gone, and another of another type
    r.fixed = vec![Filter { kind: Some(FilterType::Hsq), ..filter(5000.0, 0.7, 6.0) }];
    p.apply(&r, ALL);
    let mut y = sine(100.0, 19200)[9600..].to_vec();
    p.process_planar(&mut [&mut y]);
    let joined: Vec<f64> = x[9000..].iter().chain(&y).copied().collect();
    let jump = joined.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f64::max);
    assert!(jump < 0.07, "{jump}");
    let last = y[y.len() - 960..].iter().fold(0.0f64, |m, v| m.max(v.abs()));
    assert!((last - 1.0).abs() < 0.01, "{last}");
    assert_eq!(lock(&p.audio).chain.slots.len(), 1);
}

#[test]
fn interleaved_is_the_same_as_planar_and_more_than_two_channels_work() {
    let r = result(-10.0);
    let (a, b) = (Shared::new(SR, 6), Shared::new(SR, 6));
    a.apply(&r, ALL);
    b.apply(&r, ALL);
    let n = 3000;
    let mut planes: Vec<Vec<f64>> = (0..6).map(|c| sine(100.0 * (c + 1) as f64, n)).collect();
    let mut inter: Vec<f64> = (0..n * 6).map(|i| planes[i % 6][i / 6]).collect();
    {
        let mut refs: Vec<&mut [f64]> = planes.iter_mut().map(|p| p.as_mut_slice()).collect();
        a.process_planar(&mut refs);
    }
    let was = inter.clone();
    b.process_frames(n, |i| was[i], |i, v| inter[i] = v);
    for i in 0..n * 6 {
        assert!((inter[i] - planes[i % 6][i / 6]).abs() < 1e-12);
    }
}

#[test]
fn convolution_is_in_the_chain_and_can_be_switched_off() {
    let p = Shared::new(SR, 2);
    // left to right and right to left, half as loud
    p.set_impulse_response(Some(&wav(&[vec![0.0], vec![0.5], vec![0.5], vec![0.0]], SR))).unwrap();
    assert!(!p.is_transparent());
    let (mut l, mut r) = (vec![1.0; 64], vec![0.0; 64]);
    p.process_planar(&mut [&mut l, &mut r]);
    assert!(l.iter().all(|v| v.abs() < 1e-12) && r.iter().all(|v| (v - 0.5).abs() < 1e-9), "{r:?}");
    p.set_convolution_enabled(false);
    assert!(p.is_transparent());
    let (mut l, mut r) = (vec![1.0; 64], vec![0.0; 64]);
    p.process_planar(&mut [&mut l, &mut r]);
    assert_eq!((l[63], r[63]), (1.0, 0.0));
    assert!(p.set_impulse_response(Some(b"no")).is_err());
    p.set_impulse_response(None).unwrap();
}

#[test]
fn the_lab_adds_its_gain() {
    let p = Shared::new(SR, 2);
    p.set_lab(Some(LabStage { gain_db: -6.0, filters: vec![filter(1000.0, 1.0, 0.0)] }), 0.0);
    assert!((heard(&p, 1000.0) + 6.0).abs() < 0.01);
    p.set_lab(None, 0.1);
    run(&p, 9600);
    assert!(heard(&p, 1000.0).abs() < 0.01);
    assert!(p.is_transparent());
}

#[test]
fn apply_now_is_whole_from_the_next_sample() {
    let loud = result(0.0);
    // the same filters, so only the gains differ
    let mut quiet = loud.clone();
    quiet.replay_gain_db -= 12.0;
    quiet.player_volume_db -= 8.0;
    let p = Shared::new(SR, 2);
    p.apply(&loud, ALL);
    let block = sine(1000.0, 4800);
    let run = |p: &Shared| {
        let (mut a, mut b) = (block.clone(), block.clone());
        p.process_planar(&mut [&mut a, &mut b]);
        a
    };
    run(&p);
    let was = run(&p);
    // a second, plain apply before the audio side looks does not bring the ramp back
    p.apply_now(&quiet, ALL);
    p.apply(&quiet, ALL);
    let now = run(&p);
    let factor = 10f64.powf(-20.0 / 20.0);
    for (i, (n, w)) in now.iter().zip(&was).enumerate() {
        assert!((n - w * factor).abs() < 1e-6, "sample {i}: {n} against {}", w * factor);
    }
}

#[test]
fn apply_now_between_other_filters_never_comes_near_the_louder_level() {
    let p = Shared::new(SR, 2);
    p.apply(&result(0.0), ALL);
    let block = sine(1000.0, 4800);
    let run = |p: &Shared| {
        let (mut a, mut b) = (block.clone(), block.clone());
        p.process_planar(&mut [&mut a, &mut b]);
        a.iter().fold(0.0f64, |m, v| m.max(v.abs()))
    };
    run(&p);
    let loud = run(&p);
    p.apply_now(&result(-20.0), ALL);
    assert!(run(&p) < loud / 4.0);
}
