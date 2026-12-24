//! The tests of `shared/loudness/*.test.ts`, with their check values.

use std::f64::consts::{PI, SQRT_2};

use crate::types::{LabMode, LabTick, LoudnessLab, LoudnessProfile, ProfileFrames};

use super::config::FILE_DEFAULTS;
use super::plan::{bass_scale_of, plan_gain};
use super::smooth::zero_phase_smooth;
use super::truepeak::TruePeak;
use super::*;

/// The TypeScript tests' random numbers (Park-Miller), -1..1.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = (self.0 * 16807) % 2147483647;
        (self.0 as f64 / 2147483647.0) * 2.0 - 1.0
    }
}

fn interleave(channels: &[Vec<f32>]) -> Vec<f32> {
    (0..channels[0].len()).flat_map(|i| channels.iter().map(move |c| c[i])).collect()
}

fn measure(channels: &[Vec<f32>], sample_rate: u32) -> Option<f64> {
    let mut m = Meter::new(sample_rate, channels.len() as u32);
    m.push_interleaved(&interleave(channels));
    m.finish().lufs
}

fn analyze(channels: &[Vec<f32>], sample_rate: u32) -> LoudnessProfile {
    let mut a = Analyzer::new(sample_rate, channels.len() as u32);
    a.push_interleaved(&interleave(channels));
    a.finish()
}

// ---------- integrated.test.ts ----------

/// `parts` of (seconds, peak): noise with a low tone in it, so both filter stages have something to do.
fn signal(sr: u32, parts: &[(f64, f64)], seed: u64) -> Vec<f32> {
    let mut noise = Rng(seed);
    let mut out = Vec::new();
    for &(sec, a) in parts {
        for _ in 0..(sec * f64::from(sr)).round() as usize {
            let at = out.len() as f64;
            out.push((a * (0.6 * noise.next() + 0.4 * ((2.0 * PI * 90.0 * at) / f64::from(sr)).sin())) as f32);
        }
    }
    out
}

/// BS.1770-4 as the standard writes it, with its own table of 48 kHz coefficients: every block summed on its own.
fn standard(channels: &[Vec<f32>], weights: &[f64]) -> f64 {
    let stages = [
        [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
        [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621],
    ];
    let filtered: Vec<Vec<f64>> = channels
        .iter()
        .map(|x| {
            stages.iter().fold(x.iter().map(|&v| f64::from(v)).collect::<Vec<f64>>(), |v, &[b0, b1, b2, a1, a2]| {
                let mut y = vec![0.0; v.len()];
                for i in 0..v.len() {
                    let back = |s: &[f64], k: usize| if i >= k { s[i - k] } else { 0.0 };
                    y[i] = b0 * v[i] + b1 * back(&v, 1) + b2 * back(&v, 2) - a1 * back(&y, 1) - a2 * back(&y, 2);
                }
                y
            })
        })
        .collect();
    let blocks: Vec<f64> = (0..)
        .map(|b| b * 4800)
        .take_while(|at| at + 19200 <= channels[0].len())
        .map(|at| filtered.iter().zip(weights).map(|(y, w)| w * y[at..at + 19200].iter().map(|v| v * v).sum::<f64>() / 19200.0).sum())
        .collect();
    let lk = |z: f64| -0.691 + 10.0 * z.log10();
    let mean = |b: &[f64]| b.iter().sum::<f64>() / b.len() as f64;
    let loud: Vec<f64> = blocks.into_iter().filter(|&z| lk(z) > -70.0).collect();
    let gate = lk(mean(&loud)) - 10.0;
    lk(mean(&loud.iter().copied().filter(|&z| lk(z) > gate).collect::<Vec<_>>()))
}

#[test]
fn integrated_loudness_is_bs1770() {
    let gated = [(4.0, 0.5), (4.0, 0.02), (3.0, 0.0), (2.0, 0.3)];
    let cases: [(&str, Vec<Vec<f32>>, Vec<f64>); 4] = [
        ("stereo", vec![signal(48000, &[(6.0, 0.4)], 1), signal(48000, &[(6.0, 0.2)], 2)], vec![1.0, 1.0]),
        ("gated: quiet and silent parts", vec![signal(48000, &gated, 1), signal(48000, &gated, 3)], vec![1.0, 1.0]),
        ("very quiet", vec![signal(48000, &[(5.0, 0.001)], 1), signal(48000, &[(5.0, 0.001)], 4)], vec![1.0, 1.0]),
        (
            "5.1: the LFE left out, the surrounds louder",
            (1..=6).map(|s| signal(48000, &[(5.0, if s == 4 { 0.9 } else { 0.05 * s as f64 })], s)).collect(),
            vec![1.0, 1.0, 1.0, 0.0, 1.41, 1.41],
        ),
    ];
    for (name, channels, weights) in cases {
        let (got, want) = (measure(&channels, 48000).unwrap(), standard(&channels, &weights));
        assert!((got - want).abs() < 0.005, "{name}: {got} vs {want}");
    }
}

#[test]
fn pieces_of_any_length_give_what_the_whole_gives_and_the_analysis_agrees() {
    let ch = [signal(44100, &[(5.0, 0.4), (3.0, 0.01), (4.0, 0.2)], 1), signal(44100, &[(12.0, 0.3)], 5)];
    let pcm = interleave(&ch);
    let mut whole = Meter::new(44100, 2);
    whole.push_interleaved(&pcm);
    let whole = whole.finish();
    let mut m = Meter::new(44100, 2);
    for piece in pcm.chunks(7001 * 2) {
        m.push_interleaved(piece);
    }
    let pieces = m.finish();
    assert!((pieces.lufs.unwrap() - whole.lufs.unwrap()).abs() < 5e-10);
    assert!((pieces.peak_db.unwrap() - whole.peak_db.unwrap()).abs() < 1e-9);
    let profile = analyze(&ch, 44100);
    assert!((profile.integrated_lufs - whole.lufs.unwrap()).abs() < 0.06);
    let mut a = Analyzer::new(44100, 2);
    for piece in pcm.chunks(7001 * 2) {
        a.push_interleaved(piece);
    }
    assert_eq!(a.finish(), profile);
}

#[test]
fn silence_and_less_than_a_block_have_no_loudness() {
    assert_eq!(measure(&[vec![0.0; 48000]], 48000), None);
    assert_eq!(measure(&[signal(48000, &[(0.39, 0.5)], 1)], 48000), None);
    let mut m = Meter::new(48000, 2);
    m.push_interleaved(&vec![0.0; 96000]);
    let s = m.finish();
    assert_eq!((s.lufs, s.track_gain_db, s.peak_db), (None, None, None));
    let p = analyze(&[vec![0.0; 48000]], 48000);
    assert_eq!((p.integrated_lufs, p.max_true_peak_db, p.mean_bass_to_mid_db), (-99.0, -99.0, -99.0));
    let none = Analyzer::new(48000, 2).finish();
    assert!(none.frames.sliding.is_empty() && none.duration_sec == 0.0);
}

/// Against ffmpeg's ebur128, on real AAC and ALAC m4a files that it makes and decodes; skipped without ffmpeg.
#[test]
fn integrated_loudness_of_m4a_files() {
    let run = |args: &[&str]| -> Option<Vec<u8>> {
        let out = std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).output().ok()?;
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        Some(out.stdout)
    };
    if std::process::Command::new("ffmpeg").arg("-version").output().is_err() {
        eprintln!("skipped: no ffmpeg");
        return;
    }
    for (codec, sr, channels) in [("aac", 44100u32, 2usize), ("aac", 48000, 2), ("alac", 44100, 2), ("aac", 44100, 1), ("aac", 48000, 6)] {
        let file = std::env::temp_dir().join(format!("dreepy-loudness-{}-{codec}-{sr}-{channels}.m4a", std::process::id()));
        let path = file.to_str().unwrap();
        let layout = match channels {
            6 => "5.1",
            2 => "stereo",
            _ => "mono",
        };
        let pan = (0..channels).map(|c| format!("c{c}={:.2}*c0", 1.0 - c as f64 * 0.12)).collect::<Vec<_>>().join("|");
        let source = format!("anoisesrc=color=pink:r={sr}:a=0.3:d=8:seed=2,volume=enable='between(t,3,5)':volume=0.02,pan={layout}|{pan}");
        run(&["-f", "lavfi", "-i", &source, "-c:a", codec, path]).unwrap();
        let bytes = run(&["-i", path, "-f", "f32le", "-"]).unwrap();
        let pcm: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
        let out = run(&["-i", path, "-af", "ebur128=metadata=1:dualmono=true,ametadata=print:key=lavfi.r128.I:file=-", "-f", "null", "-"]).unwrap();
        let _ = std::fs::remove_file(&file);
        let out = String::from_utf8(out).unwrap();
        let reference: f64 = out.trim().split("lavfi.r128.I=").last().unwrap().trim().parse().unwrap();
        let mut planar: Vec<Vec<f32>> = (0..channels).map(|c| pcm[c..].iter().step_by(channels).copied().collect()).collect();
        if channels == 1 {
            planar.push(planar[0].clone());
        }
        let got = measure(&planar, sr).unwrap();
        assert!((got - reference).abs() < 0.05, "{codec} {sr} {channels}: {got} vs {reference}");
    }
}

// ---------- loudness.test.ts ----------

/// A sine at peak level dBFS, `sec` long.
fn sine(freq: f64, db: f64, sec: f64, sample_rate: u32) -> Vec<f32> {
    let a = 10f64.powf(db / 20.0);
    (0..(sec * f64::from(sample_rate)).round() as usize)
        .map(|i| (a * ((2.0 * PI * freq * i as f64) / f64::from(sample_rate)).sin()) as f32)
        .collect()
}

#[test]
fn a_1k_sine_at_minus_23_on_both_channels_reads_minus_23_lufs() {
    for sr in [44100, 48000, 96000] {
        let s = sine(1000.0, -23.0, 5.0, sr);
        let p = analyze(&[s.clone(), s.clone()], sr);
        assert!((p.integrated_lufs + 23.0).abs() <= 0.1, "{sr}: {}", p.integrated_lufs);
        let mut m = Meter::new(sr, 2);
        m.push_interleaved(&interleave(&[s.clone(), s]));
        let got = m.finish();
        assert!((got.lufs.unwrap() + 23.0).abs() <= 0.1);
        assert!((got.track_gain_db.unwrap() - 5.0).abs() <= 0.1);
        assert!((got.peak_db.unwrap() + 23.0).abs() <= 0.1);
    }
}

#[test]
fn silence_hold_keeps_the_sliding_reading() {
    let sr = 48000;
    let mut pcm = sine(1000.0, -20.0, 5.0, sr);
    pcm.resize(pcm.len() + 15 * sr as usize, 0.0);
    let p = analyze(&[pcm], sr);
    let last = p.frames.sliding.len() - 1;
    let loud_at = (4.5 / p.hop_sec).round() as usize;
    assert_eq!(p.frames.held[last], 1);
    assert!((p.frames.sliding[last] - p.frames.sliding[loud_at]).abs() < 0.5);
    assert!(p.frames.sliding[loud_at] > -30.0);
    assert_eq!(p.frames.momentary[last], -99.0);
}

#[test]
fn zero_phase_smoothing_starts_moving_before_a_step() {
    let step = 100;
    let v: Vec<f64> = (0..200).map(|i| if i < step { -26.0 } else { -8.0 }).collect();
    let s = zero_phase_smooth(&v, 0.1, 1.5);
    assert!(s[step - 5] > -26.0 + 0.5);
    assert!(s.iter().all(|&v| (-26.0..=-8.0).contains(&v))); // no overshoot
}

fn profile(sliding: Vec<f64>, peak: Vec<f64>) -> LoudnessProfile {
    let n = sliding.len();
    LoudnessProfile {
        v: 1,
        hop_sec: 0.1,
        sample_rate: 48000,
        duration_sec: n as f64 / 10.0,
        integrated_lufs: -14.0,
        iso_lufs: -14.0,
        iso_phon: 68.0,
        max_true_peak_db: peak.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        mean_bass_to_mid_db: 0.0,
        frames: ProfileFrames {
            momentary: sliding.clone(),
            bass_to_mid: vec![0.0; n],
            sib_to_mid: vec![0.0; n],
            peak,
            held: vec![0; n],
            sliding,
        },
    }
}

#[test]
fn the_gain_levels_towards_the_average_within_the_swing_and_headroom() {
    let cfg = super::config::Config { lookahead_seconds: 0.5, ..FILE_DEFAULTS };
    let sliding: Vec<f64> = (0..300).map(|i| if i < 150 { -24.0 } else { -14.0 }).collect();
    let quiet = plan_gain(&profile(sliding.clone(), vec![-12.0; 300]), &cfg);
    assert!(quiet.gain_db.iter().all(|&g| g <= cfg.max_dynamic_swing_db + 1e-9));
    assert!((quiet.gain_db[10] - cfg.max_dynamic_swing_db).abs() < 5e-4);
    let hot = plan_gain(&profile(sliding, vec![-2.0; 300]), &cfg); // ceiling -1 dBTP, peaks at -2: 1 dB of room
    assert!(hot.gain_db.iter().all(|&g| g <= 1.0 + 1e-9));
}

#[test]
fn bass_scale_falls_as_the_bass_to_mid_ratio_rises() {
    assert_eq!(bass_scale_of(-6.0, &FILE_DEFAULTS), 1.0);
    assert!((bass_scale_of(12.0, &FILE_DEFAULTS) - FILE_DEFAULTS.min_bass_scale).abs() < 5e-7);
}

#[test]
fn active_lab_off_is_off_and_the_effect_switches_count() {
    let lab = LoudnessLab { mode: LabMode::Hybrid, ..default_lab() };
    assert_eq!(active_lab(Some(LoudnessLab { mode: LabMode::Off, ..lab }), true, true), None);
    assert_eq!(active_lab(Some(lab), false, true), None);
    assert_eq!(active_lab(Some(lab), true, false).map(|l| l.mode), Some(LabMode::Dynamic));
    assert_eq!(active_lab(Some(lab), true, true).map(|l| l.mode), Some(LabMode::Hybrid));
}

/// 60 s of a 500 Hz tone, quiet from 20 s to 40 s, at 8 kHz.
fn quiet_middle() -> Vec<f32> {
    let sr = 8000usize;
    (0..sr * 60)
        .map(|i| (((2.0 * PI * 500.0 * i as f64) / sr as f64).sin() * if i >= 20 * sr && i < 40 * sr { 0.05 } else { 0.3 }) as f32)
        .collect()
}

#[test]
fn the_gain_of_a_quiet_part_stays_inside_it() {
    let g = plan_gain(&analyze(&[quiet_middle()], 8000), &FILE_DEFAULTS).gain_db;
    assert!((g[300] - FILE_DEFAULTS.max_dynamic_swing_db).abs() < 0.05); // 30 s
    assert!(g[150].abs() < 0.5);
    assert!(g[401].abs() < 0.5); // the loud part starts at 40 s
}

// ---------- truepeak.test.ts ----------

/// `run` leaves out the stretches that cannot hold a higher peak; `push` interpolates every sample.
#[test]
fn the_peak_with_quiet_stretches_left_out_is_the_full_one() {
    let mut rng = Rng(3);
    let mut noise = |n: usize, a: &dyn Fn(usize) -> f64| -> Vec<f32> { (0..n).map(|i| (a(i) * rng.next()) as f32).collect() };
    let mut cases = vec![
        ("noise", noise(20000, &|_| 0.5)),
        ("loud then quiet", noise(20000, &|i| if i < 300 { 0.9 } else { 0.05 })),
        ("quiet then loud", noise(20000, &|i| if i > 19000 { 0.9 } else { 0.05 })),
        ("a swell, mostly just under the highest so far", noise(20000, &|i| 0.2 + 0.7 * (i as f64 / 900.0).sin().abs())),
        ("between the samples", (0..4000).map(|i| (SQRT_2 * ((PI / 2.0) * i as f64 + PI / 4.0).sin()) as f32).collect()),
    ];
    // the worst there is: one loud sample early, then a quieter run whose signs line up with the filter's, twice as high between
    let mut x = vec![0.0f32; 3000];
    x[10] = 0.9;
    for at in (500..2900).step_by(137) {
        for k in 0..16 {
            x[at + k] = if (k < 8) == (k % 2 == 1) { 0.6 } else { -0.6 };
        }
    }
    cases.push(("signs that add up", x));
    for (name, x) in cases {
        let mut full = TruePeak::new();
        for &v in &x {
            full.push(f64::from(v));
        }
        for piece in [x.len(), 4096, 1000, 33, 7] {
            let mut quick = TruePeak::new();
            for part in x.chunks(piece) {
                quick.run(part);
            }
            assert!((quick.peak - full.peak).abs() < 5e-13, "{name} by {piece}: {} vs {}", quick.peak, full.peak);
        }
    }
}

// ---------- not in the TypeScript tests ----------

#[test]
fn lab_numbers_are_clamped() {
    let lab = lab_clean(LoudnessLab { strength: 9.0, max_swing_db: -1.0, lookahead_sec: f64::NAN, min_bass_scale: f64::INFINITY, ..default_lab() });
    assert_eq!((lab.strength, lab.max_swing_db, lab.lookahead_sec, lab.min_bass_scale), (1.25, 0.0, 1.5, 0.35));
}

#[test]
fn playback_follows_the_plan() {
    let profile = analyze(&[quiet_middle()], 8000);
    let tick = |mode, flat| LabTick { lab: Some(LoudnessLab { mode, ..default_lab() }), time_sec: 30.0, level_db: 60.0, flat_db: 80.0, sample_rate: 48000.0, flat };
    let mut playback = LabPlayback::new();
    assert_eq!(playback.tick(&tick(LabMode::Dynamic, false)), None);
    playback.set_profile(Some(profile));
    assert_eq!(playback.tick(&tick(LabMode::Off, false)), None);
    assert_eq!(playback.tick(&tick(LabMode::IsoStatic, false)), None);
    let dynamic = playback.tick(&tick(LabMode::Dynamic, false)).unwrap();
    assert!((dynamic.gain_db - 3.5).abs() < 0.05 && dynamic.filters.is_empty());
    let hybrid = playback.tick(&tick(LabMode::Hybrid, false)).unwrap();
    assert_eq!(hybrid.filters.len(), 4); // three bands and the mud dip
    assert!(hybrid.filters[0].gain_db > 0.0 && hybrid.filters[3].gain_db < 0.0);
    let flat = playback.tick(&tick(LabMode::Hybrid, true)).unwrap();
    assert_eq!(flat.gain_db, hybrid.gain_db);
    assert!(flat.filters.is_empty());
    playback.set_profile(None);
    assert_eq!(playback.tick(&tick(LabMode::Hybrid, false)), None);
}
