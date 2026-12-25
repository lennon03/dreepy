//! The processing chain (`web/core/engine.ts`): song gain, loudness lab, fixed EQ, volume groups, cut, convolution, volume.
//! Everything is linear and runs in f64. Changes ramp over 30 ms; when the cut grows it comes first and the boosts after, else
//! the boosts first and the cut after. Turning the volume down never waits.
//!
//! `Chain` is the audio side (one thread). `Processor` wraps it for use from two threads: settings are left in a mailbox the
//! audio side picks up without ever waiting.

use std::sync::{Arc, Mutex};

use crate::convolution::{self, Convolver};
use crate::defaults::PLAYER_MIN_DB;
use crate::math::rbj;
use crate::types::*;
use crate::util::{clamp, num};

/// Seconds a change takes.
const RAMP: f64 = 0.03;
/// Filters are recomputed this often while they move.
const SUB_BLOCK: usize = 64;
const MAX_SLOTS: usize = 128;
const DENORMAL: f64 = 1e-30;
/// What a filter at 0 dB may still differ from its input by before it is left out (-160 dB).
const SETTLED: f64 = 1e-8;
pub const MAX_CHANNELS: usize = 32;

fn lin(db: f64) -> f64 {
    10f64.powf(num(db, 0.0) / 20.0)
}

/// What a `MathResult` asks of the chain.
#[derive(Debug, Clone, PartialEq)]
pub struct Targets {
    /// Song gain, linear.
    pub gain: f64,
    pub cut_db: f64,
    /// Player volume (0 when silent), linear.
    pub volume: f64,
    pub filters: Vec<Filter>,
}

impl Targets {
    pub fn of(r: &MathResult, options: ApplyOptions) -> Self {
        let pv = num(r.player_volume_db, PLAYER_MIN_DB);
        let volume = if r.silent || (options.apply_volume && pv <= PLAYER_MIN_DB) {
            0.0
        } else if options.apply_volume {
            f64::min(1.0, lin(pv))
        } else {
            1.0
        };
        Targets {
            gain: if options.apply_replay_gain { f64::min(lin(r.replay_gain_db), 100.0) } else { 1.0 },
            cut_db: f64::min(0.0, num(r.clip_cut_db, 0.0)) + f64::min(0.0, num(r.cap_cut_db, 0.0)),
            volume,
            filters: r.fixed.iter().chain(r.groups.iter().flat_map(|g| &g.filters)).copied().take(MAX_SLOTS).collect(),
        }
    }
}

/// A value on a straight line to its target.
#[derive(Debug, Clone, Copy)]
struct Ramp {
    value: f64,
    target: f64,
    step: f64,
    /// frames before it starts to move
    delay: usize,
}

impl Ramp {
    fn at(value: f64) -> Self {
        Ramp { value, target: value, step: 0.0, delay: 0 }
    }
    fn set(&mut self, value: f64) {
        *self = Ramp::at(value);
    }
    fn to(&mut self, target: f64, frames: usize, delay: usize) {
        if frames == 0 {
            return self.set(target);
        }
        self.target = target;
        self.step = (target - self.value) / frames as f64;
        self.delay = if target == self.value { 0 } else { delay };
    }
    fn moving(&self) -> bool {
        self.value != self.target
    }
    /// `n` frames on.
    fn advance(&mut self, n: usize) {
        if !self.moving() {
            return;
        }
        let waited = self.delay.min(n);
        self.delay -= waited;
        let left = (n - waited) as f64;
        let next = self.value + self.step * left;
        self.value = if (self.step >= 0.0 && next >= self.target) || (self.step <= 0.0 && next <= self.target) {
            self.target
        } else {
            next
        };
    }
}

/// One filter in the chain.
struct Slot {
    /// Its place in the wanted list; None while it fades out.
    index: Option<usize>,
    kind: Option<FilterType>,
    freq: Ramp,
    q: Ramp,
    gain_db: Ramp,
    coefs: [f64; 5],
    /// Direct form I (x1, x2, y1, y2): the state is the signal itself, so coefficients can move without a step in the output.
    state: Vec<[f64; 4]>,
}

impl Slot {
    fn new(index: usize, f: &Filter, channels: usize, rate: f64) -> Self {
        let mut s = Slot {
            index: Some(index),
            kind: f.kind,
            freq: Ramp::at(f.freq),
            q: Ramp::at(f.q),
            gain_db: Ramp::at(0.0),
            coefs: [1.0, 0.0, 0.0, 0.0, 0.0],
            state: vec![[0.0; 4]; channels],
        };
        s.compute(rate);
        s
    }
    fn compute(&mut self, rate: f64) {
        let [b0, b1, b2, a0, a1, a2] = rbj(self.kind, self.freq.value, self.q.value, self.gain_db.value, rate);
        self.coefs = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    }
    /// At 0 dB and staying there.
    fn off(&self) -> bool {
        self.gain_db.value == 0.0 && !self.gain_db.moving()
    }
    /// Off, and what it did before has died away: leaving it out changes nothing.
    fn idle(&self) -> bool {
        self.off() && self.state.iter().all(|[x1, x2, y1, y2]| (y1 - x1).abs() < SETTLED && (y2 - x2).abs() < SETTLED)
    }
    fn follow(&mut self, channel: usize, x: &[f64]) {
        let [x1, x2, ..] = self.state[channel];
        let (last, before) = match x {
            [.., before, last] => (*last, *before),
            [last] => (*last, x1),
            [] => (x1, x2),
        };
        self.state[channel] = [last, before, last, before];
    }
    fn run(&mut self, channel: usize, x: &mut [f64]) {
        let [b0, b1, b2, a1, a2] = self.coefs;
        let [mut x1, mut x2, mut y1, mut y2] = self.state[channel];
        for v in x {
            let input = *v;
            let y = b0 * input + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            (x2, x1) = (x1, input);
            (y2, y1) = (y1, y);
            *v = y;
        }
        // silence decays into denormal numbers, which the processor handles many times slower
        for s in [&mut x1, &mut x2, &mut y1, &mut y2] {
            if s.abs() < DENORMAL {
                *s = 0.0;
            }
        }
        self.state[channel] = [x1, x2, y1, y2];
    }
}

fn safe(f: &Filter, rate: f64) -> Filter {
    Filter {
        freq: clamp(num(f.freq, 1000.0), 10.0, rate / 2.0 * 0.99),
        q: clamp(num(f.q, 1.0), 0.01, 1000.0),
        gain_db: if f.enabled { clamp(num(f.gain_db, 0.0), -60.0, 60.0) } else { 0.0 },
        kind: f.kind,
        enabled: true,
    }
}

/// The audio side of the chain. Planar f64; `process` works through any number of frames.
pub struct Chain {
    rate: f64,
    channels: usize,
    gain: Ramp,
    cut: Ramp,
    volume: Ramp,
    cut_db: f64,
    slots: Vec<Slot>,
    lab_gain: Ramp,
    lab_slots: Vec<Slot>,
    convolver: Option<Box<Convolver>>,
    convolution_on: bool,
    /// Nothing has been processed since creation or a reset: the next targets are taken at once.
    fresh: bool,
    jumping: bool,
}

impl Chain {
    pub fn new(sample_rate: u32, channels: usize) -> Self {
        Chain {
            rate: f64::from(sample_rate.max(1)),
            channels: channels.clamp(1, MAX_CHANNELS),
            gain: Ramp::at(1.0),
            cut: Ramp::at(1.0),
            volume: Ramp::at(1.0),
            cut_db: 0.0,
            slots: Vec::new(),
            lab_gain: Ramp::at(1.0),
            lab_slots: Vec::new(),
            convolver: None,
            convolution_on: true,
            fresh: true,
            jumping: false,
        }
    }

    pub fn channels(&self) -> usize {
        self.channels
    }

    fn frames(&self, seconds: f64) -> usize {
        (seconds * self.rate).round() as usize
    }

    /// Moves `slots` to the wanted filters. A filter whose type changes fades out while its successor fades in.
    fn retarget(slots: &mut Vec<Slot>, wanted: &[Filter], channels: usize, rate: f64, frames: usize, delay: usize) {
        for s in slots.iter_mut() {
            let keep = s.index.is_some_and(|i| wanted.get(i).is_some_and(|w| w.kind == s.kind));
            if !keep {
                s.index = None;
                s.gain_db.to(0.0, frames, delay);
                if frames == 0 {
                    s.compute(rate);
                }
            }
        }
        for (i, w) in wanted.iter().enumerate() {
            let w = safe(w, rate);
            let found = slots.iter().position(|s| s.index == Some(i));
            let at = match found {
                Some(at) => at,
                None => {
                    if slots.len() >= 2 * MAX_SLOTS {
                        continue;
                    }
                    slots.push(Slot::new(i, &w, channels, rate));
                    slots.len() - 1
                }
            };
            let s = &mut slots[at];
            // a filter that does nothing yet moves to its place before its gain rises
            if s.off() {
                s.freq.set(w.freq);
                s.q.set(w.q);
            } else {
                s.freq.to(w.freq, frames, delay);
                s.q.to(w.q, frames, delay);
            }
            s.gain_db.to(w.gain_db, frames, delay);
            if frames == 0 {
                s.compute(rate);
            }
        }
    }

    /// The next targets are taken at once, from the next sample on, and the filters keep what they heard: for a song that
    /// follows the one before without a gap.
    pub fn jump(&mut self) {
        self.jumping = true;
    }

    pub fn set_targets(&mut self, t: &Targets) {
        let at_once = self.fresh || std::mem::take(&mut self.jumping);
        let frames = if at_once { 0 } else { self.frames(RAMP) };
        let cut_first = t.cut_db < self.cut_db; // more cut: cut now, boosts after
        let (boost_delay, cut_delay) = if cut_first { (frames, 0) } else { (0, frames) };
        Self::retarget(&mut self.slots, &t.filters, self.channels, self.rate, frames, boost_delay);
        self.gain.to(t.gain, frames, boost_delay);
        self.cut.to(f64::min(1.0, lin(t.cut_db)), frames, cut_delay);
        // turning down never waits: repeated updates while dragging would keep postponing it
        let delay = if t.volume < self.volume.value { 0 } else { boost_delay };
        self.volume.to(t.volume, frames, delay);
        self.cut_db = t.cut_db;
    }

    /// The loudness lab's gain and filters, reached over `ramp_sec` (at once while nothing has played).
    pub fn set_lab(&mut self, stage: Option<&LabStage>, ramp_sec: f64) {
        let frames = if self.fresh { 0 } else { self.frames(num(ramp_sec, 0.0).max(0.0)) };
        let gain = lin(clamp(stage.map_or(0.0, |s| num(s.gain_db, 0.0)), -60.0, 24.0));
        let filters: Vec<Filter> = stage.map_or_else(Vec::new, |s| {
            s.filters.iter().take(MAX_SLOTS).map(|f| Filter { gain_db: clamp(num(f.gain_db, 0.0), -30.0, 30.0), ..*f }).collect()
        });
        Self::retarget(&mut self.lab_slots, &filters, self.channels, self.rate, frames, 0);
        self.lab_gain.to(gain, frames, 0);
    }

    pub fn set_convolver(&mut self, c: Option<Box<Convolver>>) -> Option<Box<Convolver>> {
        std::mem::replace(&mut self.convolver, c)
    }

    pub fn set_convolution_enabled(&mut self, on: bool) {
        if on && !self.convolution_on
            && let Some(c) = &mut self.convolver {
                c.reset(); // what it holds is from before
            }
        self.convolution_on = on;
    }

    /// Clears filter and convolution state and takes the next targets at once.
    pub fn reset(&mut self) {
        for r in [&mut self.gain, &mut self.cut, &mut self.volume, &mut self.lab_gain] {
            r.set(r.target);
        }
        let rate = self.rate;
        for slots in [&mut self.slots, &mut self.lab_slots] {
            slots.retain(|s| s.index.is_some());
            for s in slots {
                for r in [&mut s.freq, &mut s.q, &mut s.gain_db] {
                    r.set(r.target);
                }
                s.compute(rate);
                s.state.fill([0.0; 4]);
            }
        }
        if let Some(c) = &mut self.convolver {
            c.reset();
        }
        self.fresh = true;
    }

    /// One plane per channel, all the same length; planes past the channel count are left alone.
    pub fn process(&mut self, planes: &mut [&mut [f64]]) {
        let n = planes.iter().map(|p| p.len()).min().unwrap_or(0);
        if n == 0 {
            return;
        }
        self.fresh = false;
        let channels = self.channels.min(planes.len());
        let mut at = 0;
        while at < n {
            let len = SUB_BLOCK.min(n - at);
            let rate = self.rate;
            for slots in [&mut self.lab_slots, &mut self.slots] {
                for s in slots.iter_mut() {
                    if s.freq.moving() || s.q.moving() || s.gain_db.moving() {
                        s.freq.advance(len);
                        s.q.advance(len);
                        s.gain_db.advance(len);
                        s.compute(rate);
                    }
                    if s.idle() {
                        // passes the signal on, and remembers it for when it starts to work
                        for (c, plane) in planes.iter_mut().take(channels).enumerate() {
                            s.follow(c, &plane[at..at + len]);
                        }
                        continue;
                    }
                    for (c, plane) in planes.iter_mut().take(channels).enumerate() {
                        s.run(c, &mut plane[at..at + len]);
                    }
                }
                slots.retain(|s| s.index.is_some() || !s.idle());
            }

            // the gains before the convolution (they are linear, so their place only matters while they move)
            let start = [self.gain.value, self.lab_gain.value, self.cut.value];
            self.gain.advance(len);
            self.lab_gain.advance(len);
            self.cut.advance(len);
            let from = start[0] * start[1] * start[2];
            let to = self.gain.value * self.lab_gain.value * self.cut.value;
            if from != 1.0 || to != 1.0 {
                let step = (to - from) / len as f64;
                for plane in planes.iter_mut().take(channels) {
                    for (i, v) in plane[at..at + len].iter_mut().enumerate() {
                        *v *= from + step * (i + 1) as f64;
                    }
                }
            }

            if self.convolution_on && channels == 2 && planes.len() >= 2
                && let Some(c) = &mut self.convolver {
                    let (l, r) = planes.split_at_mut(1);
                    for (l, r) in l[0][at..at + len].iter_mut().zip(&mut r[0][at..at + len]) {
                        (*l, *r) = c.process(*l, *r);
                    }
                }

            let from = self.volume.value;
            self.volume.advance(len);
            let to = self.volume.value;
            if from != 1.0 || to != 1.0 {
                let step = (to - from) / len as f64;
                for plane in planes.iter_mut().take(channels) {
                    for (i, v) in plane[at..at + len].iter_mut().enumerate() {
                        *v *= from + step * (i + 1) as f64;
                    }
                }
            }
            at += len;
        }
    }
}

/// What the control side wants; the audio side takes it over when it can.
#[derive(Default)]
struct Mail {
    targets: Option<Targets>,
    lab: Option<(Option<LabStage>, f64)>,
    convolver: Option<Option<Box<Convolver>>>,
    convolution_enabled: Option<bool>,
    reset: bool,
    /// The targets waiting are to be taken without a ramp.
    jump: bool,
    /// A convolver the audio side gave back, to be freed here.
    old: Option<Box<Convolver>>,
}

/// What `is_transparent` is worked out from, on the control side.
#[derive(Default, Clone)]
struct Wanted {
    targets: Option<Targets>,
    lab: Option<LabStage>,
    convolver: bool,
    convolution_off: bool,
}

struct Audio {
    chain: Chain,
    /// Deinterleaving space, made once.
    planes: Vec<Vec<f64>>,
}

/// Frames worked at a time for interleaved PCM.
const CHUNK: usize = 1024;

/// The chain as two threads use it: one sets, one processes.
pub struct Shared {
    rate: u32,
    channels: usize,
    mail: Mutex<Mail>,
    wanted: Mutex<Wanted>,
    audio: Mutex<Audio>,
}

/// A lock whose data stays usable after a panic elsewhere.
fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Shared {
    pub fn new(sample_rate: u32, channels: u32) -> Arc<Self> {
        let channels = (channels as usize).clamp(1, MAX_CHANNELS);
        Arc::new(Shared {
            rate: sample_rate.max(1),
            channels,
            mail: Mutex::default(),
            wanted: Mutex::default(),
            audio: Mutex::new(Audio { chain: Chain::new(sample_rate, channels), planes: vec![vec![0.0; CHUNK]; channels] }),
        })
    }

    pub fn channels(&self) -> usize {
        self.channels
    }

    pub fn apply(&self, result: &MathResult, options: ApplyOptions) {
        let t = Targets::of(result, options);
        lock(&self.wanted).targets = Some(t.clone());
        lock(&self.mail).targets = Some(t);
    }

    /// `apply`, taken whole with the next sample. It stays so even when another `apply` replaces it before it is picked up.
    pub fn apply_now(&self, result: &MathResult, options: ApplyOptions) {
        let t = Targets::of(result, options);
        lock(&self.wanted).targets = Some(t.clone());
        let mut mail = lock(&self.mail);
        mail.targets = Some(t);
        mail.jump = true;
    }

    pub fn set_lab(&self, stage: Option<LabStage>, ramp_sec: f64) {
        lock(&self.wanted).lab = stage.clone();
        lock(&self.mail).lab = Some((stage, ramp_sec));
    }

    pub fn set_impulse_response(&self, wav: Option<&[u8]>) -> Result<(), CoreError> {
        // the slow part happens here, outside every lock
        let c = match wav {
            Some(wav) => Some(Box::new(Convolver::new(&convolution::response(wav, self.rate)?, self.rate))),
            None => None,
        };
        lock(&self.wanted).convolver = c.is_some();
        let mut mail = lock(&self.mail);
        let _drop_later = (mail.old.take(), mail.convolver.replace(c));
        drop(mail);
        Ok(())
    }

    pub fn set_convolution_enabled(&self, on: bool) {
        lock(&self.wanted).convolution_off = !on;
        lock(&self.mail).convolution_enabled = Some(on);
    }

    pub fn reset(&self) {
        lock(&self.mail).reset = true;
    }

    pub fn is_transparent(&self) -> bool {
        let w = lock(&self.wanted).clone();
        let flat = |filters: &[Filter]| filters.iter().all(|f| !f.enabled || f.gain_db == 0.0);
        w.targets.is_none_or(|t| t.gain == 1.0 && t.cut_db == 0.0 && t.volume == 1.0 && flat(&t.filters))
            && w.lab.is_none_or(|l| l.gain_db == 0.0 && flat(&l.filters))
            && (!w.convolver || w.convolution_off || self.channels != 2)
    }

    /// Takes over what is in the mailbox. Never waits: a busy mailbox is read next time.
    fn collect(&self, chain: &mut Chain) {
        let Ok(mut mail) = self.mail.try_lock() else { return };
        if mail.reset {
            mail.reset = false;
            chain.reset();
        }
        if let Some(c) = mail.convolver.take() {
            mail.old = chain.set_convolver(c);
        }
        if let Some(on) = mail.convolution_enabled.take() {
            chain.set_convolution_enabled(on);
        }
        if std::mem::take(&mut mail.jump) {
            chain.jump();
        }
        let targets = mail.targets.take();
        let lab = mail.lab.take();
        drop(mail);
        if let Some(t) = targets {
            chain.set_targets(&t);
        }
        if let Some((stage, ramp)) = lab {
            chain.set_lab(stage.as_ref(), ramp);
        }
    }

    /// Planar f64 (the desktop player's blocks), in place.
    pub fn process_planar(&self, planes: &mut [&mut [f64]]) {
        let mut audio = lock(&self.audio);
        self.collect(&mut audio.chain);
        audio.chain.process(planes);
    }

    /// Interleaved frames read and written through `get` and `set` (index = frame * channels + channel).
    pub fn process_frames(&self, frames: usize, mut get: impl FnMut(usize) -> f64, mut set: impl FnMut(usize, f64)) {
        let mut guard = lock(&self.audio);
        let Audio { chain, planes } = &mut *guard;
        self.collect(chain);
        let ch = self.channels;
        let mut at = 0;
        while at < frames {
            let n = CHUNK.min(frames - at);
            for (c, plane) in planes.iter_mut().enumerate() {
                for (i, v) in plane[..n].iter_mut().enumerate() {
                    *v = get((at + i) * ch + c);
                }
            }
            process_vecs(chain, planes, n);
            for (c, plane) in planes.iter().enumerate() {
                for (i, v) in plane[..n].iter().enumerate() {
                    set((at + i) * ch + c, *v);
                }
            }
            at += n;
        }
    }
}

/// `chain.process` on the first `n` of each plane, without allocating.
fn process_vecs(chain: &mut Chain, planes: &mut [Vec<f64>], n: usize) {
    let mut refs: [&mut [f64]; MAX_CHANNELS] = std::array::from_fn(|_| <&mut [f64]>::default());
    let count = planes.len().min(MAX_CHANNELS);
    for (r, p) in refs.iter_mut().zip(planes) {
        *r = &mut p[..n];
    }
    chain.process(&mut refs[..count]);
}

#[cfg(test)]
#[path = "dsp_tests.rs"]
mod tests;
