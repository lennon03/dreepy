//! The live path on its own: two clocks that differ, uneven delivery, gaps, jumps, the resampler's error and the dither.
//! `cargo test live -- --nocapture` prints the figures.

use std::{collections::VecDeque, f64::consts::PI};

use crate::live::{Dither, Gain, Live, MAX_CORRECTION, TARGET, decode_pcm};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn tone(n: u64, freq: f64, rate: f64) -> f32 {
    (0.5 * (2.0 * PI * freq * n as f64 / rate).sin()) as f32
}

/// The page's clock is `ppm` fast against the device's. 10 ms chunks arrive in order, late by up to `jitter` seconds, now and then
/// by `stall`. The device takes 5 ms at a time. Returns what was found.
struct Run {
    underruns: u64,
    dropped: u64,
    min_fill: f64,
    max_fill: f64,
    mean_correction: f64,
    correction_spread: f64,
    max_step: f64,
    settled_in: f64,
}

fn run(ppm: f64, jitter: f64, stall: f64, rate_in: u32, rate_out: u32, seconds: f64) -> Run {
    let mut live = Live::new(rate_in, rate_out);
    let mut rng = Rng(42 + ppm.to_bits() % 1000);
    let chunk = (rate_in / 100) as u64;
    let period = chunk as f64 / (f64::from(rate_in) * (1.0 + ppm * 1e-6));
    let (mut sent, mut made) = (0u64, 0u64);
    let mut queue: VecDeque<(f64, Vec<f32>)> = VecDeque::new();
    let mut arrival: f64 = 0.0;
    let tick = 0.005;
    let mut owed = 0.0; // the device's frames, a whole number at a time
    let mut average = 0.0; // of the correction, over about 10 s
    let mut out = [Vec::new(), Vec::new()];
    let mut r = Run { underruns: 0, dropped: 0, min_fill: f64::MAX, max_fill: 0.0, mean_correction: 0.0, correction_spread: 0.0, max_step: 0.0, settled_in: 0.0 };
    let (mut last, mut t) = (0.0f64, 0.0);
    let mut late_corrections = Vec::new();
    while t < seconds {
        while (made as f64) * period <= t {
            let samples: Vec<f32> = (sent..sent + chunk).flat_map(|n| [tone(n, 1000.0, f64::from(rate_in)); 2]).collect();
            sent += chunk;
            let late = if rng.next() < 0.001 { stall } else { rng.next() * jitter };
            arrival = arrival.max(made as f64 * period + late);
            queue.push_back((arrival, samples));
            made += 1;
        }
        while queue.front().is_some_and(|(at, _)| *at <= t) {
            live.push(&queue.pop_front().unwrap().1);
        }
        out[0].clear();
        out[1].clear();
        owed += f64::from(rate_out) * tick;
        let frames = owed as usize;
        owed -= frames as f64;
        live.render(frames, &mut out);
        for &y in &out[0] {
            r.max_step = r.max_step.max((y - last).abs());
            last = y;
        }
        if t > 1.0 {
            r.min_fill = r.min_fill.min(live.delay());
            r.max_fill = r.max_fill.max(live.delay());
        }
        average += (live.drift.correction - average) * tick / 10.0;
        if (average - ppm * 1e-6).abs() > 50e-6 {
            r.settled_in = t;
        }
        if t > seconds / 2.0 {
            late_corrections.push(live.drift.correction);
        }
        t += tick;
    }
    let n = late_corrections.len() as f64;
    r.mean_correction = late_corrections.iter().sum::<f64>() / n;
    r.correction_spread = (late_corrections.iter().map(|c| (c - r.mean_correction).powi(2)).sum::<f64>() / n).sqrt();
    r.underruns = live.underruns;
    r.dropped = live.dropped;
    r
}

/// The steepest a 1 kHz tone at half scale goes, per sample.
fn slope(rate: f64) -> f64 {
    0.5 * 2.0 * PI * 1000.0 / rate
}

#[test]
fn live_follows_a_clock_off_by_up_to_300_ppm_for_a_long_run() {
    for (ppm, rate_in, rate_out, seconds) in
        [(300.0, 48_000, 48_000, 900.0), (-300.0, 48_000, 48_000, 900.0), (0.0, 48_000, 48_000, 300.0), (150.0, 44_100, 44_100, 300.0), (-300.0, 48_000, 44_100, 300.0), (300.0, 44_100, 48_000, 300.0)]
    {
        let r = run(ppm, 0.025, 0.05, rate_in, rate_out, seconds);
        println!(
            "clock {ppm:+} ppm {rate_in}->{rate_out} {seconds} s: underruns {}, dropped {}, fill {:.1}..{:.1} ms, correction {:+.1} ppm (spread {:.1}), 10 s average within 50 ppm from {:.0} s",
            r.underruns, r.dropped, r.min_fill * 1e3, r.max_fill * 1e3, r.mean_correction * 1e6, r.correction_spread * 1e6, r.settled_in
        );
        assert_eq!((r.underruns, r.dropped), (0, 0));
        assert!(r.min_fill > 0.01 && r.max_fill < TARGET + 0.06, "fill {}..{}", r.min_fill, r.max_fill);
        assert!((r.mean_correction - ppm * 1e-6).abs() < 30e-6);
        assert!(r.correction_spread < 150e-6 && MAX_CORRECTION >= 0.002);
        // no click: nothing steeper than the tone itself (and the fade of the start)
        assert!(r.max_step < slope(f64::from(rate_out)) * 1.05 + 0.5 / (0.005 * f64::from(rate_out)), "step {}", r.max_step);
    }
}

#[test]
fn live_gaps_jumps_and_bursts_fade_and_never_click() {
    let rate = 48_000.0;
    let mut live = Live::new(48_000, 48_000);
    let mut n = 0u64;
    let mut out = [Vec::new(), Vec::new()];
    let mut feed = |live: &mut Live, chunks: usize| {
        for _ in 0..chunks {
            let samples: Vec<f32> = (n..n + 480).flat_map(|i| [tone(i, 1000.0, rate); 2]).collect();
            n += 480;
            live.push(&samples);
        }
    };
    let play = |live: &mut Live, feed: &mut dyn FnMut(&mut Live, usize), ticks: usize, fed: bool, out: &mut [Vec<f64>; 2]| {
        for _ in 0..ticks {
            if fed {
                feed(live, 1);
            }
            live.render(480, out);
        }
    };
    feed(&mut live, 8);
    play(&mut live, &mut feed, 50, true, &mut out);
    assert_eq!(live.underruns, 0);
    play(&mut live, &mut feed, 30, false, &mut out); // the connection stops delivering
    assert_eq!(live.underruns, 1);
    assert!(out[0][out[0].len() - 4800..].iter().all(|&y| y == 0.0), "a gap is silent");
    feed(&mut live, 8);
    play(&mut live, &mut feed, 30, true, &mut out);
    live.flush(); // a seek
    play(&mut live, &mut feed, 30, true, &mut out);
    feed(&mut live, 100); // a burst of a second
    play(&mut live, &mut feed, 30, true, &mut out);
    assert!(live.dropped > 30_000 && live.delay() < TARGET + 0.05, "the burst is not added to the delay: {}", live.delay());
    live.drain(); // the page stops on purpose
    play(&mut live, &mut feed, 30, false, &mut out);
    assert_eq!(live.underruns, 1, "running dry after a stop is no underrun");
    assert!(live.is_silent());
    let step = out[0].windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f64::max);
    let most = slope(rate) * 1.05 + 0.5 / (0.005 * rate);
    println!("largest step between two samples through gap, seek and burst: {step:.5} (the tone alone: {:.5})", slope(rate));
    assert!(step <= most, "{step} > {most}");
    assert_eq!(out[0], out[1]);
}

/// Signal to error, dB, of a tone read at a changed rate against the same tone computed exactly.
fn snr(freq: f64, rate_in: u32, rate_out: u32) -> (f64, f64) {
    let mut live = Live::new(rate_in, rate_out);
    let amp = 0.5;
    let samples: Vec<f32> = (0..u64::from(rate_in)).flat_map(|n| [tone(n, freq, f64::from(rate_in)); 2]).collect();
    live.push(&samples);
    let mut out = [Vec::new(), Vec::new()];
    live.render(rate_out as usize / 2, &mut out);
    // after the fade: fit a sine of this frequency and see what is left
    let y = &out[0][2000..];
    let w = 2.0 * PI * freq / f64::from(rate_out);
    let (mut ss, mut cc, mut sc, mut ys, mut yc) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for (i, &v) in y.iter().enumerate() {
        let (s, c) = (w * i as f64).sin_cos();
        ss += s * s;
        cc += c * c;
        sc += s * c;
        ys += v * s;
        yc += v * c;
    }
    let det = ss * cc - sc * sc;
    let (a, b) = ((ys * cc - yc * sc) / det, (yc * ss - ys * sc) / det);
    let error: f64 = y.iter().enumerate().map(|(i, &v)| (v - a * (w * i as f64).sin() - b * (w * i as f64).cos()).powi(2)).sum::<f64>() / y.len() as f64;
    let gain = 20.0 * ((a * a + b * b).sqrt() / amp).log10();
    (10.0 * (amp * amp / 2.0 / error).log10(), gain)
}

#[test]
fn live_resampler_error() {
    for (rate_in, rate_out) in [(48_000, 48_000), (44_100, 48_000), (48_000, 44_100), (48_000, 96_000)] {
        for freq in [50.0, 1_000.0, 10_000.0, 18_000.0, 19_500.0] {
            let (db, gain) = snr(freq, rate_in, rate_out);
            println!("{rate_in}->{rate_out} {freq} Hz: error {:.1} dB below the tone, gain {gain:+.4} dB", db);
            assert!(db > 90.0, "{freq}: {db}");
            assert!(gain.abs() < 0.05, "{freq}: {gain}");
        }
    }
}

#[test]
fn live_dither_and_full_scale() {
    let step = 1.0 / 32_768.0;
    let mut d = Dither::new(16);
    // a level between two steps: the average of the rounded results is the level itself, and the noise does not depend on it
    for level in [0.25 * step, 0.5 * step, 100.3 * step] {
        let n = 200_000;
        let (mut mean, mut var) = (0.0, 0.0);
        for _ in 0..n {
            let q = (d.apply(level) * 32_768.0).round() / 32_768.0;
            mean += q;
            var += (q - level).powi(2);
        }
        let (mean, var) = (mean / f64::from(n), var / f64::from(n));
        println!("dither at {:.2} steps: mean error {:+.4} steps, noise {:.3} steps rms", level / step, (mean - level) / step, var.sqrt() / step);
        assert!((mean - level).abs() < 0.01 * step);
        assert!((var.sqrt() / step - 0.5).abs() < 0.01); // 1/sqrt(4)
    }
    assert_eq!(d.apply(0.0), 0.0);
    for x in [2.0, -2.0, f64::NAN, f64::INFINITY, 1.0] {
        let y = d.apply(x);
        assert!((-1.0..=1.0 - step).contains(&y), "{x} -> {y}");
    }
    // 24 bits and more: not dithered
    assert_eq!(Dither::new(24).apply(0.25), 0.25);
}

#[test]
fn live_reads_the_samples_the_helper_sends() {
    let bytes: Vec<u8> = [0.5f32, -0.25].iter().flat_map(|x| x.to_le_bytes()).collect();
    assert_eq!(bytes, [0, 0, 0, 63, 0, 0, 128, 190]);
    assert_eq!(decode_pcm("AAAAPwAAgL4="), Some(vec![0.5, -0.25]));
    assert_eq!(decode_pcm("AAAA"), None); // not a whole frame
    assert_eq!(decode_pcm("!!!!"), None);
}

/// A second of full-scale samples through the gain.
fn through(gain: &mut Gain, frames: usize) -> Vec<f64> {
    let mut planes = vec![vec![1.0; frames]; 2];
    gain.apply(&mut planes);
    assert_eq!(planes[0], planes[1]);
    planes.swap_remove(0)
}

#[test]
fn live_gain_is_in_force_from_the_first_sample_and_moves_without_steps() {
    let step = 1.0 / (0.02 * 48_000.0) + 1e-12;
    let mut gain = Gain::new(-20.0, false, 48_000);
    assert_eq!(through(&mut gain, 100), vec![0.1; 100]);
    let mut last = 0.1;
    for (db, mute, want) in [(0.0, false, 1.0), (-40.0, false, 0.01), (-6.0, true, 0.0), (20.0, false, 1.0), (f64::NAN, false, 0.0)] {
        gain.set(db, mute);
        for x in through(&mut gain, 2000) {
            assert!((x - last).abs() <= step, "{last} -> {x}");
            assert!((0.0..=1.0).contains(&x), "{x}");
            last = x;
        }
        assert!((last - want).abs() < 1e-9, "{db} {mute}: {last}");
    }
    assert_eq!(through(&mut Gain::new(12.0, false, 48_000), 1), vec![1.0]);
    assert_eq!(through(&mut Gain::new(0.0, true, 48_000), 1), vec![0.0]);
}
