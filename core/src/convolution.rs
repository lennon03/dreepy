//! A room file (BRIR) on stereo sound: reading the WAV, and convolution without added latency (`web/core/engine.ts` setBrir,
//! `shared/convolution.ts`). outL = L*LL + R*RL, outR = L*LR + R*RR.
//!
//! The first block of the response runs in the time domain; the rest is partitioned FFT convolution (overlap-save), which
//! only needs whole blocks that are already in the past. So a sample comes out in the call it went in.

use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};

use crate::types::{CoreError, IrInfo};
use crate::util::jround;

/// A longer file is cut.
pub const IR_MAX_SEC: f64 = 3.0;

/// The channels of a WAV file and its rate.
pub struct Wav {
    pub channels: Vec<Vec<f64>>,
    pub rate: u32,
}

fn invalid(what: &str) -> CoreError {
    CoreError::Invalid(what.into())
}

/// PCM 16, 24 or 32 bit and float 32 or 64 bit, plain or extensible. At most `max_sec` seconds are read.
pub fn read_wav(b: &[u8], max_sec: f64) -> Result<Wav, CoreError> {
    let u16_at = |o: usize| b.get(o..o + 2).map(|s| u16::from_le_bytes([s[0], s[1]]));
    let u32_at = |o: usize| b.get(o..o + 4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]));
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return Err(invalid("The room file is not a WAV file."));
    }
    let (mut format, mut data) = (None, None);
    let mut o = 12;
    while o + 8 <= b.len() {
        let size = u32_at(o + 4).unwrap_or(0) as usize;
        let body = o + 8;
        match &b[o..o + 4] {
            b"fmt " => {
                let mut tag = u16_at(body).unwrap_or(0);
                if tag == 0xfffe {
                    tag = u16_at(body + 24).unwrap_or(0); // WAVE_FORMAT_EXTENSIBLE: the real tag starts the GUID
                }
                format = Some((tag, u16_at(body + 2).unwrap_or(0), u32_at(body + 4).unwrap_or(0), u16_at(body + 14).unwrap_or(0)));
            }
            b"data" => data = Some(&b[body..b.len().min(body.saturating_add(size))]),
            _ => {}
        }
        o = body.saturating_add(size).saturating_add(size & 1);
    }
    let (Some((tag, channels, rate, bits)), Some(data)) = (format, data) else {
        return Err(invalid("The room file is damaged."));
    };
    if ![1, 2, 4].contains(&channels) {
        return Err(CoreError::Invalid(format!("The file has {channels} channels. Use 4 (LL, LR, RL, RR), 2 or 1.")));
    }
    if !(8000..=768_000).contains(&rate) {
        return Err(invalid("The room file has no usable sample rate."));
    }
    let width = usize::from(bits / 8);
    let sample: fn(&[u8]) -> f64 = match (tag, bits) {
        (1, 16) => |s| f64::from(i16::from_le_bytes([s[0], s[1]])) / 32768.0,
        (1, 24) => |s| f64::from(i32::from_le_bytes([0, s[0], s[1], s[2]])) / 2147483648.0,
        (1, 32) => |s| f64::from(i32::from_le_bytes([s[0], s[1], s[2], s[3]])) / 2147483648.0,
        (3, 32) => |s| f64::from(f32::from_le_bytes([s[0], s[1], s[2], s[3]])),
        (3, 64) => |s| f64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]]),
        _ => return Err(invalid("The room file must be 16, 24 or 32 bit PCM or 32 or 64 bit float.")),
    };
    let n = usize::from(channels);
    let frames = (data.len() / (width * n)).min((max_sec * f64::from(rate)) as usize);
    if frames == 0 {
        return Err(invalid("The room file is empty."));
    }
    let channels = (0..n)
        .map(|c| {
            (0..frames)
                .map(|i| {
                    let v = sample(&data[(i * n + c) * width..]);
                    if v.is_finite() { v } else { 0.0 }
                })
                .collect()
        })
        .collect();
    Ok(Wav { channels, rate })
}

/// Windowed sinc resampling (for the response, once).
fn resample(x: &[f64], from: f64, to: f64) -> Vec<f64> {
    use std::f64::consts::PI;
    const HALF: f64 = 32.0;
    let step = from / to;
    let cutoff = f64::min(1.0, to / from);
    let width = HALF / cutoff;
    let n = (x.len() as f64 / step).ceil() as usize;
    (0..n)
        .map(|i| {
            let t = i as f64 * step;
            let lo = (t - width).ceil().max(0.0) as usize;
            let hi = ((t + width).floor() as usize).min(x.len().saturating_sub(1));
            let mut sum = 0.0;
            for (k, v) in x.iter().enumerate().take(hi + 1).skip(lo) {
                let d = t - k as f64;
                let a = PI * cutoff * d;
                let sinc = if a.abs() < 1e-9 { 1.0 } else { a.sin() / a };
                sum += v * cutoff * sinc * 0.5 * (1.0 + (PI * d / width).cos());
            }
            sum
        })
        .collect()
}

/// A response ready to use at `rate`: 4 paths (LL, LR, RL, RR), the same level at every rate, without its silent end.
pub struct Response {
    /// LL, LR, RL, RR; an empty one is silent.
    paths: [Vec<f64>; 4],
}

/// `ch` as the file had it (1, 2 or 4 channels, at `rate`, from a file of `file_rate`).
fn trim(ch: &[Vec<f64>], rate: f64, file_rate: f64) -> Vec<Vec<f64>> {
    let k = file_rate / rate; // more samples a second: each counts for less
    let top = ch.iter().flatten().fold(0.0f64, |t, x| t.max(x.abs()));
    let floor = top * 10f64.powf(-90.0 / 20.0);
    let end = ch.iter().filter_map(|c| c.iter().rposition(|x| x.abs() > floor)).map(|i| i + 1).max().unwrap_or(1);
    let n = end.min((IR_MAX_SEC * rate) as usize);
    let fade = if n < end { jround(0.02 * rate) as usize } else { 0 };
    ch.iter()
        .map(|c| {
            (0..n)
                .map(|i| {
                    let v = c.get(i).copied().unwrap_or(0.0);
                    v * k * if fade > 0 && i + fade >= n { (n - i) as f64 / fade as f64 } else { 1.0 }
                })
                .collect()
        })
        .collect()
}

/// How much louder music gets through it, in dB, 0..24: the energy that reaches the louder ear.
fn peak_db(ch: &[Vec<f64>]) -> f64 {
    let e: Vec<f64> = ch.iter().map(|c| c.iter().map(|x| x * x).sum()).collect();
    let ear = if e.len() == 4 { f64::max(e[0] + e[2], e[1] + e[3]) } else { e.iter().copied().fold(0.0, f64::max) };
    let db = jround(100.0 * if ear > 0.0 { ear.log10() } else { 0.0 }) / 10.0;
    db.clamp(0.0, 24.0)
}

pub fn info(wav: &[u8]) -> Result<IrInfo, CoreError> {
    let w = read_wav(wav, 60.0)?;
    let trimmed = trim(&w.channels, f64::from(w.rate), f64::from(w.rate));
    Ok(IrInfo {
        channels: w.channels.len() as u32,
        sample_rate: w.rate,
        seconds: trimmed[0].len() as f64 / f64::from(w.rate),
        peak_db: peak_db(&trimmed),
    })
}

/// The response of a WAV file at the processor's rate.
pub fn response(wav: &[u8], rate: u32) -> Result<Response, CoreError> {
    let w = read_wav(wav, IR_MAX_SEC)?;
    let channels: Vec<Vec<f64>> = if w.rate == rate {
        w.channels
    } else {
        w.channels.iter().map(|c| resample(c, f64::from(w.rate), f64::from(rate))).collect()
    };
    let mut t = trim(&channels, f64::from(rate), f64::from(w.rate)).into_iter();
    let mut next = || t.next().unwrap_or_default();
    let paths = match channels.len() {
        4 => [next(), next(), next(), next()],
        2 => {
            let (l, r) = (next(), next());
            [l, Vec::new(), Vec::new(), r]
        }
        _ => {
            let m = next();
            [m.clone(), Vec::new(), Vec::new(), m]
        }
    };
    Ok(Response { paths })
}

/// The running convolution. Its buffers are made once; processing allocates nothing.
pub struct Convolver {
    block: usize,
    /// The first block of each path, time reversed, for the direct part.
    head: [Vec<f64>; 4],
    /// The spectra of the later blocks of each path.
    tail: [Vec<Vec<Complex<f64>>>; 4],
    /// Per input: the last block and the one being filled (2 blocks).
    input: [Vec<f64>; 2],
    /// Per input: the spectra of past blocks, a ring.
    past: [Vec<Vec<Complex<f64>>>; 2],
    past_at: usize,
    /// Per output: what the later blocks of the response give for the block being filled.
    later: [Vec<f64>; 2],
    at: usize,
    forward: Arc<dyn RealToComplex<f64>>,
    inverse: Arc<dyn ComplexToReal<f64>>,
    time: Vec<f64>,
    spectrum: Vec<Complex<f64>>,
    scratch_f: Vec<Complex<f64>>,
    scratch_i: Vec<Complex<f64>>,
}

impl Convolver {
    pub fn new(ir: &Response, rate: u32) -> Self {
        let block: usize = if rate > 100_000 { 1024 } else { 512 };
        let mut planner = RealFftPlanner::<f64>::new();
        let forward = planner.plan_fft_forward(2 * block);
        let inverse = planner.plan_fft_inverse(2 * block);
        let head = std::array::from_fn(|p| {
            let path = &ir.paths[p];
            if path.is_empty() {
                Vec::new()
            } else {
                (0..block).rev().map(|i| path.get(i).copied().unwrap_or(0.0)).collect()
            }
        });
        let tail: [Vec<Vec<Complex<f64>>>; 4] = std::array::from_fn(|p| {
            ir.paths[p]
                .get(block..)
                .unwrap_or(&[])
                .chunks(block)
                .map(|part| {
                    let mut time = vec![0.0; 2 * block];
                    time[..part.len()].copy_from_slice(part);
                    let mut spectrum = forward.make_output_vec();
                    // the lengths are the planner's own
                    forward.process(&mut time, &mut spectrum).expect("fft lengths");
                    spectrum
                })
                .collect()
        });
        let parts = tail.iter().map(Vec::len).max().unwrap_or(0);
        let bins = block + 1;
        Self {
            block,
            head,
            tail,
            input: std::array::from_fn(|_| vec![0.0; 2 * block]),
            past: std::array::from_fn(|_| vec![vec![Complex::default(); bins]; parts]),
            past_at: 0,
            later: std::array::from_fn(|_| vec![0.0; block]),
            at: 0,
            scratch_f: forward.make_scratch_vec(),
            scratch_i: inverse.make_scratch_vec(),
            time: vec![0.0; 2 * block],
            spectrum: vec![Complex::default(); bins],
            forward,
            inverse,
        }
    }

    pub fn reset(&mut self) {
        for v in self.input.iter_mut().chain(&mut self.later) {
            v.fill(0.0);
        }
        for ring in &mut self.past {
            for s in ring {
                s.fill(Complex::default());
            }
        }
        self.at = 0;
    }

    /// One stereo frame.
    #[inline]
    pub fn process(&mut self, l: f64, r: f64) -> (f64, f64) {
        let (block, at) = (self.block, self.at);
        self.input[0][block + at] = l;
        self.input[1][block + at] = r;
        let mut out = [self.later[0][at], self.later[1][at]];
        // [input, output, path]
        for (from, to, p) in [(0, 0, 0), (0, 1, 1), (1, 0, 2), (1, 1, 3)] {
            let head = &self.head[p];
            if head.is_empty() {
                continue;
            }
            let x = &self.input[from][at + 1..at + 1 + block];
            out[to] += dot(head, x);
        }
        self.at += 1;
        if self.at == block {
            self.next_block();
        }
        (out[0], out[1])
    }

    /// A block is full: its spectrum joins the past ones, and the later parts of the next block are worked out.
    fn next_block(&mut self) {
        let block = self.block;
        self.at = 0;
        let parts = self.past[0].len();
        if parts > 0 {
            self.past_at = (self.past_at + parts - 1) % parts; // newest first from here
            for c in 0..2 {
                self.time.copy_from_slice(&self.input[c]);
                self.forward
                    .process_with_scratch(&mut self.time, &mut self.past[c][self.past_at], &mut self.scratch_f)
                    .expect("fft lengths");
            }
            for to in 0..2 {
                self.spectrum.fill(Complex::default());
                for from in 0..2 {
                    for (k, h) in self.tail[from * 2 + to].iter().enumerate() {
                        let x = &self.past[from][(self.past_at + k) % parts];
                        for ((sum, x), h) in self.spectrum.iter_mut().zip(x).zip(h) {
                            *sum += x * h;
                        }
                    }
                }
                // the inverse wants real values at both ends; rounding can leave a trace
                self.spectrum[0].im = 0.0;
                self.spectrum[block].im = 0.0;
                self.inverse
                    .process_with_scratch(&mut self.spectrum, &mut self.time, &mut self.scratch_i)
                    .expect("fft lengths");
                let scale = 1.0 / (2 * block) as f64;
                for (o, t) in self.later[to].iter_mut().zip(&self.time[block..]) {
                    *o = t * scale;
                }
            }
        }
        for c in 0..2 {
            self.input[c].copy_within(block.., 0);
        }
    }
}

/// Written so the compiler can vectorise it.
#[inline]
fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut sum = [0.0; 8];
    let (ac, bc) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ac.remainder().iter().zip(bc.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ac.zip(bc) {
        for i in 0..8 {
            sum[i] += x[i] * y[i];
        }
    }
    sum.iter().sum::<f64>() + tail
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A float32 WAV, as `irWav` of the web version writes it.
    pub(crate) fn wav(channels: &[Vec<f64>], rate: u32) -> Vec<u8> {
        let (n, k) = (channels[0].len(), channels.len());
        let size = (n * k * 4) as u32;
        let mut b = Vec::new();
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&(36 + size).to_le_bytes());
        b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&3u16.to_le_bytes());
        b.extend_from_slice(&(k as u16).to_le_bytes());
        b.extend_from_slice(&rate.to_le_bytes());
        b.extend_from_slice(&(rate * k as u32 * 4).to_le_bytes());
        b.extend_from_slice(&((k * 4) as u16).to_le_bytes());
        b.extend_from_slice(&32u16.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&size.to_le_bytes());
        for i in 0..n {
            for c in channels {
                b.extend_from_slice(&(c[i] as f32).to_le_bytes());
            }
        }
        b
    }

    fn noise(n: usize, seed: u64) -> Vec<f64> {
        let mut s = seed;
        (0..n)
            .map(|_| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (s >> 40) as f64 / (1u64 << 23) as f64 - 1.0
            })
            .collect()
    }

    #[test]
    fn the_same_as_direct_convolution_with_no_delay() {
        let paths: Vec<Vec<f64>> = (0..4).map(|p| noise(1800, 7 + p).iter().map(|v| v * 0.05).collect()).collect();
        let ir = response(&wav(&paths, 48000), 48000).unwrap();
        let mut c = Convolver::new(&ir, 48000);
        let (l, r) = (noise(3000, 1), noise(3000, 2));
        let direct = |x: &[f64], h: &[f64], i: usize| (0..h.len().min(i + 1)).map(|k| h[k] * x[i - k]).sum::<f64>();
        for i in 0..3000 {
            let (a, b) = c.process(l[i], r[i]);
            if i % 7 == 0 {
                let want_l = direct(&l, &ir.paths[0], i) + direct(&r, &ir.paths[2], i);
                let want_r = direct(&l, &ir.paths[1], i) + direct(&r, &ir.paths[3], i);
                assert!((a - want_l).abs() < 1e-9 && (b - want_r).abs() < 1e-9, "at {i}: {a} {want_l}");
            }
        }
    }

    #[test]
    fn a_response_is_trimmed_and_keeps_its_level_at_every_rate() {
        let mut ir = vec![0.0; 48000];
        (ir[0], ir[99], ir[20000]) = (0.5, 0.25, 1e-7);
        let t = trim(&[ir.clone(), ir], 48000.0, 96000.0);
        assert_eq!((t.len(), t[0].len(), t[0][0], t[0][99]), (2, 100, 1.0, 0.5));
        assert_eq!(trim(&[vec![0.1; 48000 * 5]], 48000.0, 48000.0)[0].len(), 48000 * 3);
        assert_eq!(peak_db(&[vec![2.0], vec![0.0], vec![0.0], vec![1.0]]), 6.0);
        assert_eq!(peak_db(&[vec![0.1], vec![0.1]]), 0.0);
    }

    #[test]
    fn bad_files_are_refused() {
        assert!(read_wav(b"nonsense", 3.0).is_err());
        assert!(read_wav(&wav(&[vec![1.0], vec![1.0], vec![1.0]], 48000), 3.0).is_err());
        let i = info(&wav(&[vec![1.0, 0.0], vec![0.5, 0.0]], 44100)).unwrap();
        assert_eq!((i.channels, i.sample_rate), (2, 44100));
        // another rate: resampled, the same level
        let r = response(&wav(&[vec![1.0; 100]], 24000), 48000).unwrap();
        let sum: f64 = r.paths[0].iter().sum();
        assert!((sum - 100.0).abs() < 2.0, "{sum}");
    }
}
