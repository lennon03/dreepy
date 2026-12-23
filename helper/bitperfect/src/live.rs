//! Direct to DAC: the finished sound of the page, live. Stereo floats arrive in uneven chunks on the browser's clock and leave on
//! the device's clock. A buffer takes up the unevenness, a slow loop on its fill level follows the difference of the two clocks,
//! and a windowed-sinc resampler makes the small change of rate. It never clicks: every start, stop, gap and jump is a short fade.
//! No device and no clock in here, so all of it is tested on its own.

use std::f64::consts::PI;

/// How much sound is held against uneven delivery, seconds.
pub const TARGET: f64 = 0.08;
/// More than this above the target is thrown away (a burst after a stall), seconds.
const EXCESS: f64 = 0.25;
/// Length of every fade, seconds.
pub const FADE: f64 = 0.005;

const TAPS: usize = 128;
const HALF: usize = TAPS / 2;
const PHASES: usize = 512;
/// Kaiser window of the filter; 10 gives about 100 dB stop band.
const BETA: f64 = 10.0;
/// Cut-off, as a part of the lower of the two sample rates.
const CUTOFF: f64 = 0.475;

fn bessel0(x: f64) -> f64 {
    let (mut sum, mut term) = (1.0, 1.0);
    for k in 1..64 {
        term *= (x / (2.0 * f64::from(k))).powi(2);
        sum += term;
        if term < sum * 1e-18 {
            break;
        }
    }
    sum
}

/// The filter at `PHASES` places between two samples; a place in between is read from its two neighbours.
struct Sinc(Vec<f64>);

impl Sinc {
    fn new(cutoff: f64) -> Self {
        let mut table = Vec::with_capacity((PHASES + 1) * TAPS);
        for p in 0..=PHASES {
            let frac = p as f64 / PHASES as f64;
            let row = table.len();
            for k in 0..TAPS {
                let t = k as f64 - (HALF - 1) as f64 - frac;
                let x = 2.0 * PI * cutoff * t;
                let sinc = if x.abs() < 1e-12 { 1.0 } else { x.sin() / x };
                let edge = 1.0 - (t / HALF as f64).powi(2);
                let window = if edge > 0.0 { bessel0(BETA * edge.sqrt()) / bessel0(BETA) } else { 0.0 };
                table.push(2.0 * cutoff * sinc * window);
            }
            let sum: f64 = table[row..].iter().sum();
            for h in &mut table[row..] {
                *h /= sum;
            }
        }
        Self(table)
    }
}

/// Holds the fill of the buffer at its target by changing the rate of reading very slowly.
pub struct Drift {
    target: f64,
    smooth: f64,
    integral: f64,
    pub correction: f64,
}

/// The largest change of rate: 0.2 % is 3.5 cents.
pub const MAX_CORRECTION: f64 = 0.002;
const SMOOTHING: f64 = 1.0; // seconds
const KP: f64 = 0.1; // per second of error
const KI: f64 = 0.0025;
const SLEW: f64 = 0.0005; // of correction per second

impl Drift {
    pub fn new(target: f64) -> Self {
        Self { target, smooth: target, integral: 0.0, correction: 0.0 }
    }

    /// `fill` seconds are waiting now; `dt` seconds passed. The integral (the clocks' difference) survives a restart.
    pub fn update(&mut self, fill: f64, dt: f64) -> f64 {
        self.smooth += (fill - self.smooth) * (dt / SMOOTHING).min(1.0);
        let error = self.smooth - self.target;
        self.integral = (self.integral + KI * error * dt).clamp(-MAX_CORRECTION, MAX_CORRECTION);
        let wanted = (KP * error + self.integral).clamp(-MAX_CORRECTION, MAX_CORRECTION);
        self.correction += (wanted - self.correction).clamp(-SLEW * dt, SLEW * dt);
        self.correction
    }

    fn restart(&mut self, fill: f64) {
        self.smooth = fill;
    }
}

/// Triangular dither of one step each way, then room kept so that rounding can never wrap or pass full scale.
pub struct Dither {
    state: u64,
    /// The size of one step of the device's sample, when it is dithered (16 bits or fewer).
    step: Option<f64>,
}

impl Dither {
    pub fn new(bits: u32) -> Self {
        Self { state: 0x9E37_79B9_7F4A_7C15, step: (bits <= 16).then(|| 1.0 / f64::from(1u32 << (bits - 1))) }
    }

    fn uniform(&mut self) -> f64 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 7;
        self.state ^= self.state << 17;
        (self.state >> 11) as f64 / (1u64 << 53) as f64
    }

    pub fn apply(&mut self, x: f64) -> f64 {
        let x = if x.is_finite() { x } else { 0.0 };
        let y = match self.step {
            // digital silence stays silent
            Some(step) if x != 0.0 => x + (self.uniform() - self.uniform()) * step,
            _ => x,
        };
        y.clamp(-1.0, 1.0 - self.step.unwrap_or(1.0 / 8_388_608.0))
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Phase {
    /// Waiting until the buffer holds its target; silence goes out.
    Priming,
    Running,
}

#[derive(Clone, Copy)]
struct Jump {
    to: u64,
    /// Fill the buffer again after it (a flush); not after throwing away a burst.
    prime: bool,
}

pub struct Live {
    rate_in: f64,
    rate_out: f64,
    ring: Vec<[f32; 2]>,
    /// Frames ever written.
    written: u64,
    /// The next place to read: a frame and a part of one.
    at: u64,
    part: f64,
    sinc: Sinc,
    pub drift: Drift,
    phase: Phase,
    gain: f64,
    jump: Option<Jump>,
    /// The page stopped sending on purpose: running dry is no underrun.
    draining: bool,
    pub underruns: u64,
    pub dropped: u64,
}

impl Live {
    pub fn new(rate_in: u32, rate_out: u32) -> Self {
        let (rate_in, rate_out) = (f64::from(rate_in), f64::from(rate_out));
        let size = ((rate_in * 2.0) as usize).next_power_of_two();
        let mut live = Self {
            rate_in,
            rate_out,
            ring: vec![[0.0; 2]; size],
            written: 0,
            at: 0,
            part: 0.0,
            sinc: Sinc::new(CUTOFF * (rate_out / rate_in).min(1.0)),
            drift: Drift::new(TARGET),
            phase: Phase::Priming,
            gain: 0.0,
            jump: None,
            draining: false,
            underruns: 0,
            dropped: 0,
        };
        // silence before the first sample, for the filter to read
        live.written = HALF as u64;
        live.at = HALF as u64;
        live
    }

    fn mask(&self) -> u64 {
        self.ring.len() as u64 - 1
    }

    /// Interleaved stereo.
    pub fn push(&mut self, samples: &[f32]) {
        self.draining = false;
        let mask = self.mask();
        for frame in samples.chunks_exact(2) {
            let clean = |x: f32| if x.is_finite() { x } else { 0.0 };
            self.ring[(self.written & mask) as usize] = [clean(frame[0]), clean(frame[1])];
            self.written += 1;
        }
        // lapped: nothing read for longer than the ring holds
        let room = self.ring.len() as u64 - TAPS as u64;
        if self.written.saturating_sub(self.at) > room {
            let to = self.written - (TARGET * self.rate_in) as u64;
            self.dropped += to - self.at;
            self.at = to;
            self.part = 0.0;
            self.gain = 0.0;
        }
    }

    /// Forget what was sent but not heard (pause, seek): it fades out and the buffer fills again from what comes next.
    pub fn flush(&mut self) {
        self.jump = Some(Jump { to: self.written, prime: true });
    }

    /// No more is coming for now: what is here still plays out.
    pub fn drain(&mut self) {
        self.draining = true;
    }

    /// Nothing is being sent out any more.
    pub fn is_silent(&self) -> bool {
        self.gain == 0.0 && self.jump.is_none() && self.phase == Phase::Priming
    }

    /// Frames waiting to be read.
    fn waiting(&self) -> u64 {
        self.written.saturating_sub(self.at)
    }

    /// Seconds of sound waiting here (with the filter's own delay).
    pub fn delay(&self) -> f64 {
        self.waiting() as f64 / self.rate_in
    }

    fn read(&self) -> [f64; 2] {
        let place = self.part * PHASES as f64;
        let (p, f) = (place as usize, place.fract());
        let (a, b) = (&self.sinc.0[p * TAPS..(p + 1) * TAPS], &self.sinc.0[(p + 1) * TAPS..(p + 2) * TAPS]);
        let mask = self.mask();
        let first = self.at.wrapping_sub(HALF as u64 - 1);
        let mut out = [0.0; 2];
        for k in 0..TAPS {
            let h = a[k] + (b[k] - a[k]) * f;
            let x = self.ring[(first.wrapping_add(k as u64) & mask) as usize];
            out[0] += h * f64::from(x[0]);
            out[1] += h * f64::from(x[1]);
        }
        out
    }

    /// `frames` frames at the device's rate, added to the two planes. Silence while there is nothing to play.
    pub fn render(&mut self, frames: usize, out: &mut [Vec<f64>]) {
        let base = self.rate_in / self.rate_out;
        if self.phase == Phase::Running && self.jump.is_none() && !self.draining {
            let fill = self.delay();
            self.drift.update(fill, frames as f64 / self.rate_out);
        }
        let ratio = base * (1.0 + self.drift.correction);
        let step = 1.0 / (FADE * self.rate_out);
        // what a whole fade-out reads, so that the sound is down before the data ends
        let guard = HALF as u64 + (FADE * self.rate_out * ratio) as u64 + 2;
        let target = (TARGET * self.rate_in) as u64;
        if self.phase == Phase::Running && self.jump.is_none() && self.waiting() > target + (EXCESS * self.rate_in) as u64 {
            self.jump = Some(Jump { to: self.written - target, prime: false });
            self.dropped += self.waiting() - target;
        }
        for _ in 0..frames {
            let up = self.phase == Phase::Running && self.jump.is_none() && self.waiting() > guard;
            self.gain = if up { (self.gain + step).min(1.0) } else { (self.gain - step).max(0.0) };
            if self.waiting() <= HALF as u64 {
                self.gain = 0.0;
            }
            if self.gain == 0.0 {
                if let Some(jump) = self.jump.take() {
                    self.at = jump.to.max(self.at);
                    self.part = 0.0;
                    if jump.prime {
                        self.phase = Phase::Priming;
                    }
                } else if self.phase == Phase::Running && !up {
                    self.phase = Phase::Priming;
                    if !self.draining {
                        self.underruns += 1;
                    }
                }
                if self.phase == Phase::Priming && self.waiting() >= target + HALF as u64 {
                    self.phase = Phase::Running;
                    let fill = self.delay();
                    self.drift.restart(fill.min(TARGET + HALF as f64 / self.rate_in));
                }
            }
            if self.phase == Phase::Priming {
                out[0].push(0.0);
                out[1].push(0.0);
                continue;
            }
            let y = if self.gain > 0.0 { self.read() } else { [0.0; 2] };
            out[0].push(y[0] * self.gain);
            out[1].push(y[1] * self.gain);
            self.part += ratio;
            let whole = self.part.floor();
            self.at += whole as u64;
            self.part -= whole;
        }
    }
}

/// How long the gain takes from silence to full, seconds.
const GAIN_RAMP: f64 = 0.02;

/// The system volume, where the device does not apply it itself: a factor on the live sound, never above 1. It is in force from the
/// first sample and then moves without steps.
pub struct Gain {
    now: f64,
    to: f64,
    step: f64,
}

impl Gain {
    fn factor(db: f64, mute: bool) -> f64 {
        if mute || db.is_nan() { 0.0 } else { 10f64.powf(db.min(0.0) / 20.0) }
    }

    pub fn new(db: f64, mute: bool, rate: u32) -> Self {
        let to = Self::factor(db, mute);
        Self { now: to, to, step: 1.0 / (GAIN_RAMP * f64::from(rate)) }
    }

    pub fn set(&mut self, db: f64, mute: bool) {
        self.to = Self::factor(db, mute);
    }

    pub fn apply(&mut self, planes: &mut [Vec<f64>]) {
        for i in 0..planes.first().map_or(0, Vec::len) {
            self.now += (self.to - self.now).clamp(-self.step, self.step);
            for plane in planes.iter_mut() {
                plane[i] *= self.now;
            }
        }
    }
}

/// Standard base64, as the helper sends the samples on. None when it is not that.
pub fn decode_pcm(text: &str) -> Option<Vec<f32>> {
    let mut bytes = Vec::with_capacity(text.len() / 4 * 3);
    let (mut held, mut bits) = (0u32, 0u32);
    for c in text.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            _ => return None,
        };
        held = (held << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            bytes.push((held >> bits) as u8);
        }
    }
    (bytes.len() % 8 == 0).then(|| bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
}
