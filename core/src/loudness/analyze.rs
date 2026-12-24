//! Scan-ahead analysis of a song (pass 1 of the scan-ahead spec): PCM in, a compact `LoudnessProfile` out.
//! Streaming: push PCM in chunks of any size, then finish(). Per 100 ms hop it keeps a few sums; everything else
//! (blocks, gates, timeline) is worked out at the end from those.

use crate::types::{LoudnessProfile, ProfileFrames};
use crate::util::{jround, round_to};

use super::biquad::{Cascade, Coefs, Pass, pass};
use super::config::{Config, FILE_DEFAULTS};
use super::isoweight::iso_weighting;
use super::kweight::{channel_weights, k_weighting};
use super::meter::{NO_READING, SlidingGate, energy_to_lufs, gate, tenth};
use super::truepeak::TruePeak;
use super::{channel_count, planar_pieces};

/// Bump when the analysis changes, so cached profiles are measured again.
pub const PROFILE_VERSION: u32 = 1;
/// One frame per hop; a block is BLOCK_HOPS hops (400 ms, 75% overlap).
const HOP_SEC: f64 = 0.1;
const BLOCK_HOPS: usize = 4;
/// Band ratios beyond this are clamped (one band all but silent).
const RATIO_LIMIT_DB: f64 = 60.0;

// the places of a hop's sums
const K: usize = 0;
const ISO: usize = 1;
const LOW: usize = 2;
const MID: usize = 3;
const SIB: usize = 4;

/// What is kept of one hop: its length, its sums of squares and its true peak.
struct Hop {
    n: usize,
    sums: [f64; 5],
    peak: f64,
}

struct Channel {
    weight: f64,
    k: Cascade,
    iso: Cascade,
    peak: TruePeak,
}

pub struct Analyzer {
    cfg: Config,
    sample_rate: u32,
    iso_phon: f64,
    iso_gain: f64,
    channels: Vec<Channel>,
    /// Low, mid and sibilance band, on the channels' mean.
    bands: [Cascade; 3],
    hop_len: usize,
    /// One hop of up to three signals, filtered in place.
    work: [Vec<f64>; 3],
    /// The channels' mean, for the bands.
    mono: Vec<f64>,
    // the running hop
    n: usize,
    sums: [f64; 5],
    hops: Vec<Hop>,
    total: u64,
    planar: Vec<Vec<f32>>,
}

/// A band detector: 2nd order high pass and low pass in a row.
fn detector(lo: f64, hi: f64, sample_rate: f64) -> Cascade {
    let coefs: [Coefs; 2] = [pass(Pass::High, lo, sample_rate), pass(Pass::Low, hi, sample_rate)];
    Cascade::new(&coefs)
}

fn squares(samples: &[f64], weight: f64, sum: f64) -> f64 {
    samples.iter().fold(sum, |s, &y| s + weight * y * y)
}

impl Analyzer {
    /// Channels in the order L R C LFE Ls Rs ...; a count outside 1..=32 is clamped.
    pub fn new(sample_rate: u32, channels: u32) -> Analyzer {
        let cfg = FILE_DEFAULTS;
        let channels = channel_count(channels);
        let sample_rate = sample_rate.max(1);
        let sr = f64::from(sample_rate);
        let iso_phon = cfg.reference_phon + cfg.listening_offset_db;
        let weighting = iso_weighting(iso_phon, sr);
        let k = k_weighting(sr);
        let hop_len = (jround(sr * HOP_SEC) as usize).max(1);
        Analyzer {
            cfg,
            sample_rate,
            iso_phon,
            iso_gain: weighting.energy_gain,
            channels: channel_weights(channels)
                .into_iter()
                .map(|weight| Channel { weight, k: Cascade::new(&k), iso: Cascade::new(&weighting.coefs), peak: TruePeak::new() })
                .collect(),
            // the specs' bands: low 30-120 Hz, mid 300 Hz-3 kHz, sibilance 4.5-8 kHz
            bands: [detector(30.0, 120.0, sr), detector(300.0, 3000.0, sr), detector(4500.0, 8000.0, sr)],
            hop_len,
            work: std::array::from_fn(|_| vec![0.0; hop_len]),
            mono: vec![0.0; hop_len],
            n: 0,
            sums: [0.0; 5],
            hops: Vec::new(),
            total: 0,
            planar: vec![Vec::new(); channels],
        }
    }

    /// Whole frames, in pieces of any size.
    pub fn push_interleaved(&mut self, pcm: &[f32]) {
        let mut planar = std::mem::take(&mut self.planar);
        let piece = self.hop_len;
        planar_pieces(pcm, &mut planar, piece, |data, frames| self.push_planar(data, frames));
        self.planar = planar;
    }

    fn push_planar(&mut self, data: &[Vec<f32>], len: usize) {
        let mut at = 0;
        while at < len {
            let n = (len - at).min(self.hop_len - self.n);
            self.block(data, at, n);
            at += n;
            if self.n == self.hop_len {
                self.end_hop();
            }
        }
    }

    /// Adds n samples from `at`, all of the running hop. Each filter runs over them in one loop, two channels at a time.
    fn block(&mut self, data: &[Vec<f32>], at: usize, n: usize) {
        let mono = &mut self.mono[..n];
        mono.fill(0.0);
        let [a, b, c] = &mut self.work;
        let (a, b, c) = (&mut a[..n], &mut b[..n], &mut c[..n]);
        for (data, channels) in data.chunks(2).zip(self.channels.chunks_mut(2)) {
            let load = |work: &mut [f64], x: &[f32]| {
                for (w, &v) in work.iter_mut().zip(&x[at..at + n]) {
                    *w = f64::from(v);
                }
            };
            for (x, channel) in data.iter().zip(channels.iter_mut()) {
                for (m, &v) in mono.iter_mut().zip(&x[at..at + n]) {
                    *m += f64::from(v);
                }
                channel.peak.run(&x[at..at + n]);
            }
            match channels {
                [one, two] => {
                    load(a, &data[0]);
                    load(b, &data[1]);
                    Cascade::run_together([&mut one.k, &mut two.k], [&mut *a, &mut *b]);
                    self.sums[K] = squares(b, two.weight, squares(a, one.weight, self.sums[K]));
                    load(a, &data[0]);
                    load(b, &data[1]);
                    Cascade::run_together([&mut one.iso, &mut two.iso], [&mut *a, &mut *b]);
                    self.sums[ISO] = squares(b, two.weight, squares(a, one.weight, self.sums[ISO]));
                }
                [one] => {
                    load(a, &data[0]);
                    Cascade::run_together([&mut one.k], [&mut *a]);
                    self.sums[K] = squares(a, one.weight, self.sums[K]);
                    load(a, &data[0]);
                    Cascade::run_together([&mut one.iso], [&mut *a]);
                    self.sums[ISO] = squares(a, one.weight, self.sums[ISO]);
                }
                _ => unreachable!("chunks of two"),
            }
        }
        let count = self.channels.len() as f64;
        for m in mono.iter_mut() {
            *m /= count;
        }
        a.copy_from_slice(mono);
        b.copy_from_slice(mono);
        c.copy_from_slice(mono);
        let [low, mid, sib] = &mut self.bands;
        Cascade::run_together([low, mid, sib], [&mut *a, &mut *b, &mut *c]);
        self.sums[LOW] = squares(a, 1.0, self.sums[LOW]);
        self.sums[MID] = squares(b, 1.0, self.sums[MID]);
        self.sums[SIB] = squares(c, 1.0, self.sums[SIB]);
        self.n += n;
    }

    fn end_hop(&mut self) {
        if self.n == 0 {
            return;
        }
        let peak = self.channels.iter_mut().fold(0.0, |m, c| f64::max(m, c.peak.take()));
        self.hops.push(Hop { n: self.n, sums: self.sums, peak });
        self.total += self.n as u64;
        self.n = 0;
        self.sums = [0.0; 5];
    }

    /// The mean squares of the 400 ms block ending with each hop (the first three are shorter).
    fn blocks(&self, sum: usize) -> Vec<f64> {
        (0..self.hops.len())
            .map(|i| {
                let (s, n) = self.hops[i.saturating_sub(BLOCK_HOPS - 1)..=i].iter().fold((0.0, 0), |(s, n), h| (s + h.sums[sum], n + h.n));
                if n > 0 { s / n as f64 } else { 0.0 }
            })
            .collect()
    }

    /// Ends the stream (a last, shorter hop counts too) and builds the profile.
    pub fn finish(&mut self) -> LoudnessProfile {
        self.end_hop();
        let cfg = self.cfg;
        let h = self.hops.len();
        let k = self.blocks(K);
        let iso: Vec<f64> = self.blocks(ISO).into_iter().map(|e| e * self.iso_gain).collect();
        let (low, mid, sib) = (self.blocks(LOW), self.blocks(MID), self.blocks(SIB));

        // integrated: only full blocks (all of them for audio shorter than one block)
        let from = (BLOCK_HOPS - 1).min(h.saturating_sub(1));
        let integrated = gate(&k[from..], cfg.abs_gate_lufs, cfg.rel_gate_offset_lu);
        let iso_lufs = gate(&iso[from..], cfg.abs_gate_lufs, cfg.rel_gate_offset_lu).lufs;
        let (mut low_sum, mut mid_sum) = (0.0, 0.0);
        for i in from..h {
            if k[i] > integrated.threshold {
                low_sum += low[i];
                mid_sum += mid[i];
            }
        }

        // sliding timeline with Silence Hold
        let mut slide = SlidingGate::new(cfg.window_seconds / HOP_SEC, cfg.abs_gate_lufs, cfg.rel_gate_offset_lu, cfg.silence_hold_enabled);
        let mut sliding = Vec::with_capacity(h);
        let mut held = Vec::with_capacity(h);
        for &e in &k {
            sliding.push(tenth(slide.push(e)));
            held.push(u8::from(slide.held));
        }
        // a file is known ahead: a silent intro takes the first reading (held), rather than no reading
        if let Some(first) = sliding.iter().position(|&v| v > NO_READING)
            && cfg.silence_hold_enabled
        {
            let reading = sliding[first];
            sliding[..first].fill(reading);
            held[..first].fill(1);
        }

        let audible = |i: usize| energy_to_lufs(k[i]) > cfg.abs_gate_lufs;
        let ratio = |a: f64, b: f64| tenth((10.0 * ((a + 1e-20) / (b + 1e-20)).log10()).max(-RATIO_LIMIT_DB).min(RATIO_LIMIT_DB));
        let peak_db = |p: f64| tenth(20.0 * p.log10());
        let to_mid = |band: &[f64]| (0..h).map(|i| if audible(i) { ratio(band[i], mid[i]) } else { NO_READING }).collect();
        LoudnessProfile {
            v: PROFILE_VERSION,
            hop_sec: HOP_SEC,
            sample_rate: self.sample_rate,
            duration_sec: round_to(self.total as f64 / f64::from(self.sample_rate), 1000.0),
            integrated_lufs: tenth(integrated.lufs),
            iso_lufs: tenth(iso_lufs),
            iso_phon: tenth(self.iso_phon),
            max_true_peak_db: peak_db(self.hops.iter().fold(0.0, |m, h| f64::max(m, h.peak))),
            mean_bass_to_mid_db: if mid_sum > 0.0 { ratio(low_sum, mid_sum) } else { NO_READING },
            frames: ProfileFrames {
                momentary: k.iter().map(|&e| tenth(energy_to_lufs(e))).collect(),
                sliding,
                bass_to_mid: to_mid(&low),
                sib_to_mid: to_mid(&sib),
                peak: self.hops.iter().map(|h| peak_db(h.peak)).collect(),
                held,
            },
        }
    }
}
