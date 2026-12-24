//! Gated loudness after BS.1770 / EBU R128 from block energies (the weighted mean square of a 400 ms block).
//! Integrated: all blocks, absolute and relative gate. Sliding: the same gates over the last window, with Silence Hold.

use crate::util::{jround, round_to};

/// Stands for "no reading" (silence) in profiles and frames.
pub(super) const NO_READING: f64 = -99.0;

/// BS.1770: loudness of a weighted mean square.
pub(super) fn energy_to_lufs(ms: f64) -> f64 {
    if ms > 0.0 { -0.691 + 10.0 * ms.log10() } else { f64::NEG_INFINITY }
}

fn lufs_to_energy(lufs: f64) -> f64 {
    10f64.powf((lufs + 0.691) / 10.0)
}

/// A reading for output: NO_READING for silence, else rounded to 0.1 dB.
pub(super) fn tenth(db: f64) -> f64 {
    if db > NO_READING { round_to(db, 10.0) } else { NO_READING }
}

pub(super) struct Gated {
    /// -inf when nothing survives.
    pub lufs: f64,
    /// The energy a block must exceed.
    pub threshold: f64,
}

/// The two gates over block energies: drop blocks below abs_lufs, then those more than rel_lu (negative) below the
/// mean of what is left.
pub(super) fn gate(energies: &[f64], abs_lufs: f64, rel_lu: f64) -> Gated {
    let abs = lufs_to_energy(abs_lufs);
    let over = |threshold: f64| {
        energies.iter().filter(|&&e| e > threshold).fold((0.0, 0u64), |(sum, n), &e| (sum + e, n + 1))
    };
    let (sum, n) = over(abs);
    if n == 0 {
        return Gated { lufs: f64::NEG_INFINITY, threshold: f64::INFINITY };
    }
    let threshold = abs.max((sum / n as f64) * 10f64.powf(rel_lu / 10.0));
    let (sum, n) = over(threshold);
    Gated { lufs: if n > 0 { energy_to_lufs(sum / n as f64) } else { f64::NEG_INFINITY }, threshold }
}

/// Sliding gated loudness over the last `window_blocks` blocks (one block per 100 ms hop).
/// Silence Hold: while the newest block is below the absolute gate, or no block in the window passes the gates, the last
/// valid reading is kept. Before the first valid reading it gives -inf.
pub(super) struct SlidingGate {
    ring: Vec<f64>,
    pos: usize,
    count: usize,
    value: f64,
    /// True while the reading is frozen by Silence Hold.
    pub held: bool,
    abs_lufs: f64,
    rel_lu: f64,
    hold: bool,
}

impl SlidingGate {
    pub fn new(window_blocks: f64, abs_lufs: f64, rel_lu: f64, hold: bool) -> Self {
        let len = jround(window_blocks).max(1.0) as usize;
        Self { ring: vec![0.0; len], pos: 0, count: 0, value: f64::NEG_INFINITY, held: false, abs_lufs, rel_lu, hold }
    }

    pub fn push(&mut self, energy: f64) -> f64 {
        self.ring[self.pos] = energy;
        self.pos = (self.pos + 1) % self.ring.len();
        self.count = (self.count + 1).min(self.ring.len());
        let lufs = gate(&self.ring[..self.count], self.abs_lufs, self.rel_lu).lufs;
        let silent = lufs == f64::NEG_INFINITY || !(energy_to_lufs(energy) > self.abs_lufs);
        self.held = silent && self.hold && self.value > f64::NEG_INFINITY;
        if !self.held {
            self.value = lufs;
        }
        self.value
    }
}
