//! What the Spatial audio view knows about a song: five band levels per speaker every 16 ms, and where OpenJOC says each
//! object is. Filled from the song's access units (Atmos) or its samples (stereo), on any thread, while the view draws.

use std::sync::Arc;

use realfft::{RealFftPlanner, RealToComplex};

use super::eye::{NB, NCH};

/// Samples between two frames, at 48 kHz.
pub const HOP: usize = 768;
const N: usize = 2048;
pub const SLOTS: usize = 16;
const BAND_EDGES: [f32; 4] = [60.0, 250.0, 2000.0, 6000.0];

/// Mean squares per speaker and band.
pub type Frame = [f32; NCH * NB];

#[derive(Clone, Copy, Debug)]
pub struct Move {
    pub at: u64,
    pub ramp: u32,
    pub p: [f32; 3],
    pub active: bool,
}

/// Cuts samples into overlapping windows and measures each.
pub struct Meter {
    fft: Arc<dyn RealToComplex<f32>>,
    window: Vec<f32>,
    power: f32,
    band: Vec<usize>,
    /// Samples of the channels not yet measured; the first window is centred on sample 0.
    held: Vec<Vec<f32>>,
}

impl Meter {
    pub fn new(sample_rate: u32) -> Meter {
        let window: Vec<f32> = (0..N)
            .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
            .collect();
        let power = window.iter().map(|w| w * w).sum();
        let hz = sample_rate as f32 / N as f32;
        let band = (0..N / 2)
            .map(|k| {
                BAND_EDGES
                    .iter()
                    .position(|e| k as f32 * hz < *e)
                    .unwrap_or(NB - 1)
            })
            .collect();
        Meter {
            fft: RealFftPlanner::new().plan_fft_forward(N),
            window,
            power,
            band,
            held: vec![vec![0.0; N / 2]; NCH],
        }
    }

    /// Interleaved samples of `channels` channels.
    pub fn push(&mut self, pcm: &[f32], channels: usize, out: &mut Vec<Frame>) {
        if channels == 0 {
            return;
        }
        for (c, held) in self.held.iter_mut().enumerate() {
            let have = c < channels;
            held.extend(
                pcm.chunks_exact(channels)
                    .map(|f| if have { f[c] } else { 0.0 }),
            );
        }
        let mut at = 0;
        let mut input = self.fft.make_input_vec();
        let mut spectrum = self.fft.make_output_vec();
        while self.held[0].len() >= at + N {
            let mut frame = [0.0; NCH * NB];
            for c in 0..channels.min(NCH) {
                for (i, x) in input.iter_mut().enumerate() {
                    *x = self.held[c][at + i] * self.window[i];
                }
                if self.fft.process(&mut input, &mut spectrum).is_err() {
                    continue;
                }
                let scale = 2.0 / (N as f32 * self.power);
                for k in 1..N / 2 {
                    frame[c * NB + self.band[k]] += spectrum[k].norm_sqr() * scale;
                }
            }
            out.push(frame);
            at += HOP;
        }
        for held in &mut self.held {
            held.drain(..at);
        }
    }
}

#[derive(Default)]
pub struct Timeline {
    pub frames: Vec<Frame>,
    pub moves: Vec<Vec<Move>>,
    /// The loudest second of a speaker so far (mean square).
    pub loudest: f32,
    pub sample_rate: u32,
    /// A stereo song: two speakers that stand closer.
    pub stereo: bool,
    second: Vec<[f32; NCH]>,
    sum: [f32; NCH],
    /// The sample the decoder's first one is, after a restart.
    start: u64,
}

impl Timeline {
    pub fn add_frames(&mut self, frames: &[Frame]) {
        let per_second = (self.sample_rate as usize / HOP).max(1);
        for f in frames {
            let mut power = [0.0f32; NCH];
            for c in 0..NCH {
                power[c] = f[c * NB..(c + 1) * NB].iter().sum();
                self.sum[c] += power[c];
            }
            self.second.push(power);
            if self.second.len() > per_second {
                let old = self.second.remove(0);
                for c in 0..NCH {
                    self.sum[c] -= old[c];
                }
            }
            if self.second.len() == per_second {
                for c in 0..NCH {
                    self.loudest = self.loudest.max(self.sum[c] / per_second as f32);
                }
            }
            self.frames.push(*f);
        }
    }

    /// Empties the timeline up to `at_sample`. The loudest second stays, so that the lamps keep their scale.
    pub fn restart(&mut self, at_sample: u64, sample_rate: u32) {
        self.sample_rate = sample_rate;
        self.start = at_sample;
        self.frames.clear();
        self.frames
            .resize((at_sample / HOP as u64) as usize, [0.0; NCH * NB]);
        self.moves.clear();
        self.second.clear();
        self.sum = [0.0; NCH];
    }

    /// `m.at` counts from the decoder's first sample.
    pub fn add_move(&mut self, object: usize, mut m: Move) {
        m.at += self.start;
        if object >= SLOTS {
            return;
        }
        if self.moves.len() <= object {
            self.moves.resize_with(object + 1, Vec::new);
        }
        self.moves[object].push(m);
    }

    /// Where `object` is at sample `t`, and whether it is on its way; None when there is none.
    pub fn place(&self, object: usize, t: u64) -> Option<([f32; 3], bool)> {
        let moves = self.moves.get(object)?;
        let i = moves.partition_point(|m| m.at <= t).checked_sub(1)?;
        let m = moves[i];
        if !m.active {
            return None;
        }
        let from = if i > 0 && moves[i - 1].active {
            moves[i - 1].p
        } else {
            m.p
        };
        let part = if m.ramp == 0 {
            1.0
        } else {
            ((t - m.at) as f32 / m.ramp as f32).min(1.0)
        };
        let p = [0, 1, 2].map(|k| from[k] + (m.p[k] - from[k]) * part);
        // moving: it goes somewhere now, or did in the last quarter of a second
        let recent = moves[..=i]
            .windows(2)
            .rev()
            .take_while(|w| t.saturating_sub(w[1].at) < u64::from(self.sample_rate / 4))
            .any(|w| {
                w[0].p
                    .iter()
                    .zip(w[1].p)
                    .any(|(a, b)| (a - b).abs() > 0.002)
            });
        Some((p, recent))
    }

    /// The levels at `seconds`; silence outside what is known.
    pub fn frame(&self, seconds: f64) -> Frame {
        let i = (seconds * f64::from(self.sample_rate) / HOP as f64).round();
        if i < 0.0 {
            return [0.0; NCH * NB];
        }
        self.frames
            .get(i as usize)
            .copied()
            .unwrap_or([0.0; NCH * NB])
    }
}

/// Decodes an Atmos song's access units to 7.1.4 for the view alone: the player's own render is not touched.
#[cfg(feature = "atmos")]
pub struct Speakers {
    session: openjoc_api::OpenJocSession,
    meter: Option<Meter>,
    /// Samples still to drop: the decoder's delay.
    skip: usize,
}

#[cfg(feature = "atmos")]
impl Speakers {
    pub fn new() -> Result<Speakers, String> {
        use openjoc_api::{
            DialnormMode, DrcPolicy, OpenJocConfig, OpenJocSession, RenderMode, ValidationProfile,
        };
        let config = OpenJocConfig {
            render_mode: RenderMode::Speaker,
            speaker_layout: "7.1.4".into(),
            drc: DrcPolicy::Line,
            dialnorm: DialnormMode::Default,
            validation_profile: ValidationProfile::Auto,
            ..OpenJocConfig::default()
        };
        let mut session = OpenJocSession::new(config).map_err(|e| e.to_string())?;
        session.enable_object_positions();
        let skip = session.latency_samples() as usize;
        Ok(Speakers {
            session,
            meter: None,
            skip,
        })
    }

    /// One access unit, or None at the end. Gives the new frames and object moves.
    pub fn decode(
        &mut self,
        access_unit: Option<&[u8]>,
    ) -> Result<(Vec<Frame>, Vec<(usize, Move)>, u32), String> {
        use openjoc_api::OpenJocPacket;
        match access_unit {
            Some(data) => {
                let packet = OpenJocPacket {
                    data,
                    pts_samples: None,
                    discontinuity: false,
                    preroll: false,
                };
                self.session
                    .push_packet(packet)
                    .map_err(|e| e.to_string())?;
            }
            None => {
                self.session.drain().map_err(|e| e.to_string())?;
            }
        }
        let mut frames = Vec::new();
        let mut rate = 0;
        while let Some(pcm) = self.session.receive_frame() {
            rate = pcm.sample_rate;
            let channels = pcm.channel_count;
            let drop = self.skip.min(pcm.sample_count);
            self.skip -= drop;
            let meter = self.meter.get_or_insert_with(|| Meter::new(rate));
            meter.push(
                &pcm.interleaved_f32[drop * channels..],
                channels,
                &mut frames,
            );
        }
        let moves = self
            .session
            .take_object_positions()
            .into_iter()
            .map(|o| {
                let p = [o.x as f32, o.y as f32, o.z as f32];
                (
                    usize::from(o.object_index),
                    Move {
                        at: o.start_sample,
                        ramp: u32::from(o.ramp_samples),
                        p,
                        active: o.active,
                    },
                )
            })
            .collect();
        Ok((frames, moves, rate))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tone_lands_in_its_band_and_time() {
        let mut meter = Meter::new(48_000);
        let pcm: Vec<f32> = (0..48_000)
            .flat_map(|i| {
                [
                    (std::f32::consts::TAU * 1000.0 * i as f32 / 48_000.0).sin() * 0.5,
                    0.0,
                ]
            })
            .collect();
        let mut frames = Vec::new();
        meter.push(&pcm, 2, &mut frames);
        assert!(frames.len() >= 60);
        let f = frames[30];
        assert!(f[2] > 0.1 && f[2] < 0.14, "{}", f[2]); // a sine of 0.5: mean square 0.125
        assert!(f[0] < 1e-6 && f[NB + 2] == 0.0);
    }
}
