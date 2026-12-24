//! Integrated loudness (BS.1770-4) and true peak of a song: what its gain needs and nothing more (the lab's profile is
//! `analyze`). PCM is pushed in pieces of any size; only whole 100 ms hops count, as only whole 400 ms blocks do.

use crate::defaults::REFERENCE_LUFS;
use crate::types::Measured;
use crate::util::{jround, round_to};

use super::biquad::{Coefs, flush};
use super::kweight::{channel_weights, k_weighting};
use super::meter::gate;
use super::truepeak::TruePeak;
use super::{channel_count, planar_pieces};

const HOPS: usize = 4; // hops in a block

/// One channel's filter state and the running hop's sum of squares.
#[derive(Clone, Copy, Default)]
struct State {
    z: [f64; 4],
    sum: f64,
}

pub struct Meter {
    hop: usize,
    stages: [Coefs; 2],
    weights: Vec<f64>,
    state: Vec<State>,
    /// Weighted sum of squares of each whole hop, all channels.
    power: Vec<f64>,
    /// Samples in the running hop.
    n: usize,
    peaks: Vec<TruePeak>,
    planar: Vec<Vec<f32>>,
}

fn k_weigh(x: &[f32], pre: Coefs, rlb: Coefs, state: &mut State) {
    let [mut z1, mut z2, mut w1, mut w2] = state.z;
    let mut sum = state.sum;
    for &v in x {
        let v = f64::from(v);
        let y = pre.b0 * v + z1;
        z1 = pre.b1 * v - pre.a1 * y + z2;
        z2 = pre.b2 * v - pre.a2 * y;
        let u = rlb.b0 * y + w1;
        w1 = rlb.b1 * y - rlb.a1 * u + w2;
        w2 = rlb.b2 * y - rlb.a2 * u;
        sum += u * u;
    }
    *state = State { z: [flush(z1), flush(z2), flush(w1), flush(w2)], sum };
}

impl Meter {
    /// Channels in the order L R C LFE Ls Rs ...; a count outside 1..=32 is clamped.
    pub fn new(sample_rate: u32, channels: u32) -> Meter {
        let channels = channel_count(channels);
        let sample_rate = f64::from(sample_rate.max(1));
        Meter {
            hop: (jround(sample_rate * 0.1) as usize).max(1),
            stages: k_weighting(sample_rate),
            weights: channel_weights(channels),
            state: vec![State::default(); channels],
            power: Vec::new(),
            n: 0,
            peaks: (0..channels).map(|_| TruePeak::new()).collect(),
            planar: vec![Vec::new(); channels],
        }
    }

    /// Whole frames, in pieces of any size.
    pub fn push_interleaved(&mut self, pcm: &[f32]) {
        let mut planar = std::mem::take(&mut self.planar);
        let piece = self.hop;
        planar_pieces(pcm, &mut planar, piece, |data, frames| self.push_planar(data, frames));
        self.planar = planar;
    }

    fn push_planar(&mut self, data: &[Vec<f32>], len: usize) {
        let [pre, rlb] = self.stages;
        for (x, peak) in data.iter().zip(&mut self.peaks) {
            peak.run(x);
        }
        let mut at = 0;
        while at < len {
            let end = at + (len - at).min(self.hop - self.n);
            for ((x, &weight), state) in data.iter().zip(&self.weights).zip(&mut self.state) {
                if weight != 0.0 {
                    k_weigh(&x[at..end], pre, rlb, state); // (the LFE is left out)
                }
            }
            self.n += end - at;
            at = end;
            if self.n == self.hop {
                self.end_hop();
            }
        }
    }

    fn end_hop(&mut self) {
        let mut p = 0.0;
        for (state, &weight) in self.state.iter_mut().zip(&self.weights) {
            p += weight * state.sum;
            state.sum = 0.0;
        }
        self.power.push(p);
        self.n = 0;
    }

    /// LUFS so far, or None for silence and for less than one block of audio.
    pub(super) fn lufs(&self) -> Option<f64> {
        let size = (self.hop * HOPS) as f64;
        let blocks: Vec<f64> = self.power.windows(HOPS).map(|h| (h[0] + h[1] + h[2] + h[3]) / size).collect();
        let lufs = gate(&blocks, -70.0, -10.0).lufs;
        (lufs != f64::NEG_INFINITY).then_some(lufs)
    }

    pub fn finish(&mut self) -> Measured {
        let lufs = self.lufs();
        let peak = self.peaks.iter().fold(0.0, |m, p| f64::max(m, p.peak));
        Measured {
            lufs,
            track_gain_db: lufs.map(|l| round_to(REFERENCE_LUFS - l, 100.0)),
            peak_db: (peak > 0.0).then(|| 20.0 * peak.log10()),
        }
    }
}
