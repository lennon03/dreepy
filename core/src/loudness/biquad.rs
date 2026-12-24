//! Biquad filters for the loudness core: design at any sample rate, magnitude response, and a runner.

use std::f64::consts::{FRAC_1_SQRT_2, PI};

use crate::math;
use crate::types::Filter;

/// Biquad coefficients, normalized so a0 = 1.
#[derive(Debug, Clone, Copy)]
pub(super) struct Coefs {
    pub b0: f64,
    pub b1: f64,
    pub b2: f64,
    pub a1: f64,
    pub a2: f64,
}

fn clamp_freq(f: f64, sample_rate: f64) -> f64 {
    f.max(1.0).min(sample_rate * 0.45)
}

/// RBJ peaking or shelf with Q, the formulas of `math::rbj` (so fitted bands play as fitted).
pub(super) fn rbj(filter: &Filter, sample_rate: f64) -> Coefs {
    let [b0, b1, b2, a0, a1, a2] = math::rbj(filter.kind, clamp_freq(filter.freq, sample_rate), filter.q.max(1e-3), filter.gain_db, sample_rate);
    Coefs { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
}

#[derive(Clone, Copy)]
pub(super) enum Pass {
    High,
    Low,
}

/// 2nd order Butterworth high or low pass (RBJ).
pub(super) fn pass(kind: Pass, freq: f64, sample_rate: f64) -> Coefs {
    let w0 = (2.0 * PI * clamp_freq(freq, sample_rate)) / sample_rate;
    let alpha = w0.sin() / (2.0 * FRAC_1_SQRT_2);
    let cw = w0.cos();
    let a0 = 1.0 + alpha;
    let b1 = match kind {
        Pass::High => -(1.0 + cw),
        Pass::Low => 1.0 - cw,
    };
    let b0 = b1.abs() / 2.0;
    Coefs { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2.0 * cw) / a0, a2: (1.0 - alpha) / a0 }
}

/// Magnitude of a biquad at freq, in dB.
pub(super) fn coefs_db(c: &Coefs, freq: f64, sample_rate: f64) -> f64 {
    let w = (2.0 * PI * freq) / sample_rate;
    let (s1, c1) = w.sin_cos();
    let (s2, c2) = (2.0 * w).sin_cos();
    let nr = c.b0 + c.b1 * c1 + c.b2 * c2;
    let ni = -(c.b1 * s1 + c.b2 * s2);
    let dr = 1.0 + c.a1 * c1 + c.a2 * c2;
    let di = -(c.a1 * s1 + c.a2 * s2);
    10.0 * ((nr * nr + ni * ni) / (dr * dr + di * di)).log10()
}

/// Magnitude of a cascade at freq, in dB.
pub(super) fn cascade_db(cs: &[Coefs], freq: f64, sample_rate: f64) -> f64 {
    cs.iter().map(|c| coefs_db(c, freq, sample_rate)).sum()
}

const TINY: f64 = 1e-30;

/// In silence a filter's state decays into denormal numbers, which the CPU handles many times slower: end it at -600 dB.
/// Done once per run (at most a hop), not per sample: the same to -600 dB, and much faster.
#[inline(always)]
pub(super) fn flush(z: f64) -> f64 {
    if z < TINY && z > -TINY { 0.0 } else { z }
}

/// A cascade of biquads (transposed direct form II, double precision state).
pub(super) struct Cascade {
    stages: Vec<(Coefs, [f64; 2])>,
}

/// N stages of L cascades in one loop. The processor overlaps their work (and pairs up the lanes' arithmetic), which
/// is much faster than a loop per filter; each lane's numbers are those of running it alone.
fn run_stages<const L: usize, const N: usize>(cascades: &mut [&mut Cascade; L], first: usize, bufs: &mut [&mut [f64]; L]) {
    // coefficients and states by stage, then lane: side by side in memory, so the lanes run as one
    let coefs = |get: fn(&Coefs) -> f64| -> [[f64; L]; N] { std::array::from_fn(|k| std::array::from_fn(|l| get(&cascades[l].stages[first + k].0))) };
    let (b0, b1, b2, a1, a2) = (coefs(|c| c.b0), coefs(|c| c.b1), coefs(|c| c.b2), coefs(|c| c.a1), coefs(|c| c.a2));
    let mut z1: [[f64; L]; N] = std::array::from_fn(|k| std::array::from_fn(|l| cascades[l].stages[first + k].1[0]));
    let mut z2: [[f64; L]; N] = std::array::from_fn(|k| std::array::from_fn(|l| cascades[l].stages[first + k].1[1]));
    let len = bufs[0].len();
    let lanes = bufs.each_mut().map(|b| &mut b[..len]);
    for i in 0..len {
        let mut x: [f64; L] = std::array::from_fn(|l| lanes[l][i]);
        for k in 0..N {
            let y: [f64; L] = std::array::from_fn(|l| b0[k][l] * x[l] + z1[k][l]);
            z1[k] = std::array::from_fn(|l| b1[k][l] * x[l] - a1[k][l] * y[l] + z2[k][l]);
            z2[k] = std::array::from_fn(|l| b2[k][l] * x[l] - a2[k][l] * y[l]);
            x = y;
        }
        for l in 0..L {
            lanes[l][i] = x[l];
        }
    }
    for k in 0..N {
        for l in 0..L {
            cascades[l].stages[first + k].1 = [flush(z1[k][l]), flush(z2[k][l])];
        }
    }
}

impl Cascade {
    pub fn new(cs: &[Coefs]) -> Self {
        Self { stages: cs.iter().map(|&c| (c, [0.0; 2])).collect() }
    }

    /// Filters each buf in place with its cascade. The cascades have as many stages, the bufs as many samples.
    pub fn run_together<const L: usize>(mut cascades: [&mut Cascade; L], mut bufs: [&mut [f64]; L]) {
        let stages = cascades[0].stages.len();
        let mut first = 0;
        while first < stages {
            match stages - first {
                1 => {
                    run_stages::<L, 1>(&mut cascades, first, &mut bufs);
                    first += 1;
                }
                4.. => {
                    run_stages::<L, 4>(&mut cascades, first, &mut bufs);
                    first += 4;
                }
                _ => {
                    run_stages::<L, 2>(&mut cascades, first, &mut bufs);
                    first += 2;
                }
            }
        }
    }
}
