//! A true peak estimate: 4x oversampling by windowed-sinc interpolation (16 taps per phase), so peaks between samples
//! are seen. Close to the BS.1770 meter without its exact filter; e.g. an fs/4 sine sampled at 45 degrees, whose samples
//! sit at 0 dBFS, reads about +3 dBTP.

use std::f64::consts::PI;
use std::sync::LazyLock;

const TAPS: usize = 16;
const PHASES: usize = 4;
const STRIDE: usize = 32;

struct Kernels {
    /// The interpolation filters for phases 1..3 (phase 0 is the sample itself), each normalized to unity gain, stored by
    /// tap with a fourth, empty phase: four lanes run side by side.
    by_tap: [[f64; PHASES]; TAPS],
    /// No interpolated point is higher than this times the highest sample around it.
    reach: f64,
}

static KERNELS: LazyLock<Kernels> = LazyLock::new(|| {
    let h: [[f64; TAPS]; PHASES - 1] = std::array::from_fn(|p| {
        let mut h = [0.0; TAPS];
        let mut sum = 0.0;
        for (k, v) in h.iter_mut().enumerate() {
            // distance from the point being interpolated, in samples
            let t = k as f64 - (TAPS / 2) as f64 + (p + 1) as f64 / PHASES as f64;
            let sinc = if t.abs() < 1e-9 { 1.0 } else { (PI * t).sin() / (PI * t) };
            *v = sinc * 0.5 * (1.0 + ((PI * t) / (TAPS / 2) as f64).cos()); // Hann window
            sum += *v;
        }
        h.map(|v| v / sum)
    });
    let reach = h.iter().map(|h| h.iter().fold(0.0, |s, v| s + v.abs())).fold(0.0, f64::max);
    let by_tap = std::array::from_fn(|t| std::array::from_fn(|p| h.get(p).map_or(0.0, |h| h[t])));
    Kernels { by_tap, reach }
});

/// Tracks the true peak of one channel.
pub(super) struct TruePeak {
    buf: [f64; TAPS],
    pos: usize,
    line: Vec<f64>,
    highest: Vec<f64>,
    /// The largest absolute value since the last take().
    pub peak: f64,
}

impl TruePeak {
    pub fn new() -> Self {
        Self { buf: [0.0; TAPS], pos: 0, line: Vec::new(), highest: Vec::new(), peak: 0.0 }
    }

    /// Every sample interpolated: what `run` is checked against.
    #[cfg(test)]
    pub fn push(&mut self, x: f64) {
        self.buf[self.pos] = x;
        self.pos = (self.pos + 1) % TAPS;
        let mut m = x.abs();
        for p in 0..PHASES - 1 {
            let mut y = 0.0;
            // buf[pos - 1 - k] is the sample k steps back
            for k in 0..TAPS {
                y += KERNELS.by_tap[k][p] * self.buf[(self.pos + 2 * TAPS - 1 - k) % TAPS];
            }
            if y.abs() > m {
                m = y.abs();
            }
        }
        if m > self.peak {
            self.peak = m;
        }
    }

    /// Takes the samples in one loop, leaving out the stretches that cannot hold a higher peak.
    pub fn run(&mut self, x: &[f32]) {
        let n = x.len();
        // the 15 samples before, oldest first, then the new ones, so each window lies in a row
        if self.line.len() < n + TAPS - 1 {
            self.line.resize(n + TAPS - 1, 0.0);
        }
        let w = &mut self.line;
        for k in 1..TAPS {
            w[TAPS - 1 - k] = self.buf[(self.pos + TAPS - k) % TAPS];
        }
        let mut peak = self.peak;
        let mut before = w[..TAPS - 1].iter().fold(0.0, |m: f64, v| if v.abs() > m { v.abs() } else { m });
        // one pass copies them in and finds each stride's highest sample: what follows is measured against the highest of all
        self.highest.clear();
        for (part, out) in x.chunks(STRIDE).zip(w[TAPS - 1..].chunks_mut(STRIDE)) {
            let mut max = 0.0;
            for (&s, out) in part.iter().zip(out) {
                let s = f64::from(s);
                *out = s;
                if s.abs() > max {
                    max = s.abs();
                }
            }
            self.highest.push(max);
            if max > peak {
                peak = max;
            }
        }
        let k = &*KERNELS;
        let end = n + TAPS - 1;
        let mut at = TAPS - 1;
        for &highest in &self.highest {
            // (the stride before holds the other samples these windows reach back to)
            let max = f64::max(before, highest);
            before = highest;
            let to = end.min(at + STRIDE);
            if !(max * k.reach <= peak) {
                for i in at..to {
                    let window: &[f64; TAPS] = w[i + 1 - TAPS..=i].try_into().expect("a window of TAPS samples");
                    let mut y = [0.0; PHASES];
                    for (t, taps) in k.by_tap.iter().enumerate() {
                        let v = window[TAPS - 1 - t];
                        for (y, h) in y.iter_mut().zip(taps) {
                            *y += h * v;
                        }
                    }
                    for y in y {
                        if y.abs() > peak {
                            peak = y.abs();
                        }
                    }
                }
            }
            at += STRIDE;
        }
        self.peak = peak;
        for &s in &x[n.saturating_sub(TAPS)..] {
            self.buf[self.pos] = f64::from(s);
            self.pos = (self.pos + 1) % TAPS;
        }
    }

    /// The peak since the last take(), then starts over.
    pub fn take(&mut self) -> f64 {
        std::mem::take(&mut self.peak)
    }
}
