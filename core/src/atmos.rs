//! E-AC-3 JOC (Atmos) to stereo with OpenJOC (https://github.com/chyinan/OpenJOC), one access unit at a time. The web
//! version runs the same decoder as WebAssembly (`shared/openjoc.ts`).

use openjoc_api::{
    BinauralConfig, BinauralLfePolicy, BuiltinHrtf, DialnormMode, DownmixPolicy, DrcPolicy, ListenerOrientation,
    ListenerOrientationPreparer, OpenJocConfig, OpenJocPacket, OpenJocSession, OpenJocStatus, RenderMode, SofaLoadLimits,
    ValidationProfile,
};

use crate::head::Quat;
use crate::spatial;
use crate::types::CoreError;

fn decode_error(e: impl std::fmt::Display) -> CoreError {
    CoreError::Decode(e.to_string().chars().take(256).collect())
}

pub struct Decoder {
    session: OpenJocSession,
    sample_rate: u32,
    /// Head tracking: the listener can be turned.
    head: Option<Head>,
}

struct Head {
    preparer: ListenerOrientationPreparer,
    /// Where the head is, and what the renderer was last told.
    wanted: Quat,
    applied: Quat,
    sequence: u64,
    epoch: u64,
    /// Pieces pulled since the filters were last changed.
    since: u32,
}

/// A tracked render comes out in pieces of this many frames (5 ms), each with the head's latest orientation. A change is
/// crossfaded over as many by OpenJOC, so a turning head does not click.
pub const PULL_FRAMES: usize = 256;

/// A turn smaller than this (0.7 degrees) is not worth new filters.
const STEP_RAD: f64 = 0.012;
/// New filters at most every second piece (10.7 ms): the phone sends 100 readings a second, and each change costs a
/// search of the head model per speaker.
const EVERY: u32 = 2;

impl Decoder {
    /// `mode`: a spatial mode ("stereo", "binaural-ku100", ...). `hrtf`: the head model's bytes; None for stereo and for the
    /// heads inside the library.
    pub fn new(mode: &str, hrtf: Option<&[u8]>) -> Result<Self, CoreError> {
        Self::make(mode, hrtf, false)
    }

    /// Like [`Decoder::new`], for a binaural `mode`, with a listener that can be turned ([`Decoder::set_orientation`]):
    /// OpenJOC's own listener orientation. The KU100 and KEMAR heads need the feature "head-tracking-builtin".
    pub fn new_tracked(mode: &str, hrtf: Option<&[u8]>) -> Result<Self, CoreError> {
        if spatial::hrtf_of(mode).is_none() {
            return Err(CoreError::Invalid("Head tracking is for headphone renders.".into()));
        }
        Self::make(mode, hrtf, true)
    }

    fn make(mode: &str, hrtf: Option<&[u8]>, tracked: bool) -> Result<Self, CoreError> {
        if !spatial::is_render(mode) {
            return Err(CoreError::Invalid(format!("Unknown spatial mode \"{mode}\".")));
        }
        let layout = if spatial::is_wide(mode) { "9.1.6" } else { "7.1.4" };
        let mut config = OpenJocConfig {
            render_mode: RenderMode::Stereo,
            speaker_layout: "2.0".into(),
            downmix: DownmixPolicy::Auto,
            drc: DrcPolicy::Line,
            dialnorm: DialnormMode::Default,
            validation_profile: ValidationProfile::Auto,
            ..OpenJocConfig::default()
        };
        let Some(id) = spatial::hrtf_of(mode) else {
            return Ok(Self::of(OpenJocSession::new(config).map_err(decode_error)?));
        };
        let bundled = spatial::bundled(id);
        let Some(bytes) = hrtf.or(bundled.as_deref()) else {
            return Err(CoreError::Invalid("The head model is not downloaded.".into()));
        };
        if !spatial::hrtf_valid(id, bytes) {
            return Err(CoreError::Invalid("The head model file is not the expected one.".into()));
        }
        config.render_mode = RenderMode::Binaural;
        config.speaker_layout = layout.into();
        let builtin = match id {
            "ku100" => Some(BuiltinHrtf::SadieD1Ku100),
            "kemar" => Some(BuiltinHrtf::SadieD2Kemar),
            _ => None,
        };
        let session = match builtin {
            Some(head) if tracked => {
                config.binaural = Some(BinauralConfig::builtin(head, layout));
                OpenJocSession::new_with_listener_orientation_pull(config, PULL_FRAMES)
            }
            Some(head) => {
                config.binaural = Some(BinauralConfig::builtin(head, layout));
                OpenJocSession::new_with_hrtf_asset(config, bytes)
            }
            None => {
                config.binaural = Some(BinauralConfig::from_sofa_bytes(bytes.to_vec(), layout, BinauralLfePolicy::Exclude));
                if tracked {
                    OpenJocSession::new_with_listener_orientation_pull(config, PULL_FRAMES)
                } else {
                    OpenJocSession::new_with_sofa_load_limits(config, SofaLoadLimits::default())
                }
            }
        };
        Ok(Self::of(session.map_err(decode_error)?))
    }

    fn of(session: OpenJocSession) -> Self {
        let head = session.listener_orientation_preparer().map(|preparer| Head {
            preparer,
            wanted: Quat::IDENTITY,
            applied: Quat::IDENTITY,
            sequence: 0,
            epoch: session.listener_orientation_stream_epoch().unwrap_or(0),
            since: EVERY,
        });
        Decoder { session, sample_rate: 0, head }
    }

    pub fn tracked(&self) -> bool {
        self.head.is_some()
    }

    /// Where the head is ([`crate::head::HeadTracker::pose`]); heard from the next piece that is pulled.
    pub fn set_orientation(&mut self, head: Quat) {
        if let Some(h) = &mut self.head {
            h.wanted = head;
        }
    }

    /// Gives the renderer the head's orientation when it moved. A direction the head model cannot give keeps the last one.
    fn turn(&mut self) -> Result<(), CoreError> {
        let Some(h) = &mut self.head else {
            return Ok(());
        };
        let epoch = self.session.listener_orientation_stream_epoch().unwrap_or(0);
        if epoch != h.epoch {
            // a reset put the listener straight ahead again
            h.epoch = epoch;
            h.applied = Quat::IDENTITY;
        }
        let q = h.wanted;
        h.since += 1;
        if h.since < EVERY {
            return Ok(());
        }
        let settled = q == Quat::IDENTITY && h.applied != q;
        if !settled && h.applied.angle_to(q) < STEP_RAD {
            return Ok(());
        }
        h.applied = q;
        h.since = 0;
        // OpenJOC's rotation takes listener axes to the scene's, with the same x right, y front, z up
        let orientation = ListenerOrientation::new(q.x, q.y, q.z, q.w).map_err(decode_error)?;
        h.sequence += 1;
        if let Ok(update) = h.preparer.prepare(orientation, epoch, h.sequence) {
            self.session.apply_prepared_listener_orientation(update).map_err(|e| decode_error(e.error))?;
        }
        Ok(())
    }

    fn take(&mut self, frame: openjoc_api::OpenJocPcmFrame, out: &mut Vec<f32>) -> Result<(), CoreError> {
        if frame.channel_count != 2 {
            return Err(decode_error(format!("{} channels instead of 2", frame.channel_count)));
        }
        self.sample_rate = frame.sample_rate;
        out.extend_from_slice(&frame.interleaved_f32);
        Ok(())
    }

    fn collect(&mut self, out: &mut Vec<f32>) -> Result<(), CoreError> {
        if self.tracked() {
            loop {
                let piece = self.pull()?;
                if piece.is_empty() {
                    return Ok(());
                }
                out.extend(piece);
            }
        }
        while let Some(frame) = self.session.receive_frame() {
            self.take(frame, out)?;
        }
        Ok(())
    }

    /// A tracked decoder, piece by piece: at most [`PULL_FRAMES`] of interleaved stereo at the head's orientation now.
    /// Empty when the next access unit is wanted ([`Decoder::push`]).
    pub fn pull(&mut self) -> Result<Vec<f32>, CoreError> {
        let mut out = Vec::new();
        if self.tracked() {
            self.turn()?;
            if let Some(frame) = self.session.receive_binaural_frame().map_err(decode_error)? {
                self.take(frame, &mut out)?;
            }
        }
        Ok(out)
    }

    /// The next access unit of a tracked decoder, once [`Decoder::pull`] gave an empty piece.
    pub fn push(&mut self, access_unit: &[u8]) -> Result<(), CoreError> {
        let packet = OpenJocPacket { data: access_unit, pts_samples: None, discontinuity: false, preroll: false };
        let status = self.session.push_packet(packet).map_err(decode_error)?;
        if status == OpenJocStatus::OutputPending {
            return Err(decode_error("output was not taken"));
        }
        Ok(())
    }

    /// The end of a tracked decoder's stream: [`Decoder::pull`] then gives the tail.
    pub fn finish(&mut self) -> Result<(), CoreError> {
        self.session.drain().map_err(decode_error)?;
        Ok(())
    }

    /// One access unit (an MP4 sample of an "ec-3" track). Gives interleaved stereo, which may be nothing yet.
    pub fn decode(&mut self, access_unit: &[u8]) -> Result<Vec<f32>, CoreError> {
        let mut out = Vec::new();
        self.collect(&mut out)?;
        self.push(access_unit)?;
        self.collect(&mut out)?;
        Ok(out)
    }

    /// The tail after the last access unit.
    pub fn drain(&mut self) -> Result<Vec<f32>, CoreError> {
        let mut out = Vec::new();
        self.collect(&mut out)?;
        self.session.drain().map_err(decode_error)?;
        self.collect(&mut out)?;
        Ok(out)
    }

    /// Before feeding from another position.
    pub fn reset(&mut self) {
        self.session.reset();
    }

    /// 0 before the first output.
    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn latency_frames(&self) -> u32 {
        self.session.latency_samples() as u32
    }
}

/// The access units of a raw E-AC-3 stream (frames back to back), as byte ranges. For players that read an elementary stream
/// rather than MP4 samples.
pub fn access_units(stream: &[u8]) -> Result<Vec<std::ops::Range<usize>>, CoreError> {
    let traces = openjoc_api::trace_access_units(stream, None).map_err(decode_error)?;
    let mut at = 0;
    Ok(traces
        .iter()
        .map(|t| {
            let range = at..at + t.byte_length;
            at = range.end;
            range
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode_all(mode: &str, stream: &[u8]) -> (Vec<f32>, u32) {
        let mut d = Decoder::new(mode, None).unwrap();
        let mut out = Vec::new();
        for u in access_units(stream).unwrap() {
            out.extend(d.decode(&stream[u]).unwrap());
        }
        out.extend(d.drain().unwrap());
        (out, d.sample_rate())
    }

    const SHORT: &[u8] = include_bytes!("../../shared/fixtures/openjoc/joc.ec3");
    const LONG: &[u8] = include_bytes!("../../shared/fixtures/openjoc/joc.lifecycle.ec3");

    /// The RMS of the left channel.
    fn rms(out: &[f32]) -> f64 {
        (out.iter().step_by(2).map(|v| f64::from(*v).powi(2)).sum::<f64>() / (out.len() / 2) as f64).sqrt()
    }

    /// The check values are what the web version's decoder (vendor/openjoc/openjoc.wasm) gives for the same files.
    #[test]
    fn stereo_is_what_the_web_version_decodes() {
        for (stream, frames, level) in [(SHORT, 1568, 0.3272905450389095), (LONG, 196640, 0.0002165562521439384)] {
            let (out, rate) = decode_all("stereo", stream);
            assert_eq!((rate, out.len() / 2), (48000, frames));
            assert!((rms(&out) / level - 1.0).abs() < 1e-3, "{}", rms(&out));
        }
    }

    #[test]
    fn the_dreepy_head_decodes_the_fixture() {
        for mode in ["binaural-dreepy", "binaural-dreepy+916"] {
            let (out, rate) = decode_all(mode, LONG);
            assert_eq!(rate, 48000, "{mode}");
            assert!(out.len() / 2 >= 196640, "{mode}: {}", out.len() / 2);
            assert!(out.iter().all(|v| v.is_finite()) && out.iter().any(|v| *v != 0.0), "{mode}");
        }
    }

    #[test]
    fn reset_gives_the_same_again() {
        let mut d = Decoder::new("stereo", None).unwrap();
        let units = access_units(SHORT).unwrap();
        let run = |d: &mut Decoder| units.iter().flat_map(|u| d.decode(&SHORT[u.clone()]).unwrap()).collect::<Vec<_>>();
        let first = run(&mut d);
        d.drain().unwrap();
        d.reset();
        assert_eq!(run(&mut d), first);
    }

    /// What OpenJOC does with the head's orientation, with the real Dreepy head: the filters of the front centre speaker.
    fn front_centre(head: Quat) -> (f64, f64) {
        let config = BinauralConfig::from_sofa_bytes(spatial::bundled("dreepy").unwrap(), "7.1.4", BinauralLfePolicy::Exclude);
        let preparer = ListenerOrientationPreparer::new(&config).unwrap();
        let orientation = ListenerOrientation::new(head.x, head.y, head.z, head.w).unwrap();
        let update = preparer.prepare(orientation, 0, 1).unwrap();
        // FL, FR, FC: sources are numbered by channel from 1
        let kernel = update.kernels().iter().find(|k| k.source_id().get() == 3).unwrap();
        let energy = |taps: &[f64]| taps.iter().map(|v| v * v).sum::<f64>();
        (energy(kernel.pair().left_taps()), energy(kernel.pair().right_taps()))
    }

    #[test]
    fn what_is_ahead_stays_ahead_when_the_head_turns() {
        let db = |(l, r): (f64, f64)| 10.0 * (l / r).log10();
        let ahead = db(front_centre(Quat::IDENTITY));
        assert!(ahead.abs() < 1.0, "{ahead}");
        // turned left, what was ahead is at the right ear
        assert!(db(front_centre(turned_left(90.0))) < -6.0);
        assert!(db(front_centre(turned_left(-90.0))) > 6.0);
        // looking up or down does not move it to a side
        for tilt in [-40.0f64, 40.0] {
            let up = db(front_centre(Quat::about([1.0, 0.0, 0.0], tilt.to_radians())));
            assert!(up.abs() < 3.0, "{tilt}: {up}");
        }
        // leaning the head to one side leaves what is ahead ahead
        let lean = db(front_centre(Quat::about([0.0, 1.0, 0.0], 40f64.to_radians())));
        assert!(lean.abs() < 3.0, "{lean}");
    }

    /// The head models cover every way a head can be held.
    #[test]
    fn every_orientation_can_be_prepared() {
        for layout in ["7.1.4", "9.1.6"] {
            let config = BinauralConfig::from_sofa_bytes(spatial::bundled("dreepy").unwrap(), layout, BinauralLfePolicy::Exclude);
            let preparer = ListenerOrientationPreparer::new(&config).unwrap();
            let mut n = 0;
            for yaw in (-180..180).step_by(45) {
                for pitch in (-90..=90).step_by(30) {
                    for roll in (-60..=60).step_by(30) {
                        let q = turned_left(f64::from(yaw))
                            .mul(Quat::about([1.0, 0.0, 0.0], f64::from(pitch).to_radians()))
                            .mul(Quat::about([0.0, 1.0, 0.0], f64::from(roll).to_radians()));
                        let o = ListenerOrientation::new(q.x, q.y, q.z, q.w).unwrap();
                        n += 1;
                        preparer.prepare(o, 0, n).unwrap_or_else(|e| panic!("{layout} {yaw} {pitch} {roll}: {e}"));
                    }
                }
            }
        }
    }

    /// Left and right energy of the whole fixture with the head held at `head`.
    fn ears(head: Quat) -> (f64, f64) {
        let mut d = Decoder::new_tracked("binaural-dreepy", None).unwrap();
        d.set_orientation(head);
        let mut out = Vec::new();
        for u in access_units(LONG).unwrap() {
            out.extend(d.decode(&LONG[u]).unwrap());
        }
        out.extend(d.drain().unwrap());
        assert!(out.iter().all(|v| v.is_finite()));
        let energy = |c: usize| out.iter().skip(c).step_by(2).map(|v| f64::from(*v).powi(2)).sum::<f64>();
        (energy(0), energy(1))
    }

    fn turned_left(degrees: f64) -> Quat {
        Quat::about([0.0, 0.0, 1.0], degrees.to_radians())
    }

    #[test]
    fn a_tracked_render_is_as_long_as_the_plain_one() {
        let plain = decode_all("binaural-dreepy", LONG).0.len();
        let mut d = Decoder::new_tracked("binaural-dreepy", None).unwrap();
        let mut out = Vec::new();
        for u in access_units(LONG).unwrap() {
            d.push(&LONG[u]).unwrap();
            loop {
                let piece = d.pull().unwrap();
                if piece.is_empty() {
                    break;
                }
                assert!(piece.len() <= PULL_FRAMES * 2);
                out.extend(piece);
            }
        }
        d.finish().unwrap();
        loop {
            let piece = d.pull().unwrap();
            if piece.is_empty() {
                break;
            }
            out.extend(piece);
        }
        assert_eq!(out.len(), plain);
        assert!(d.tracked() && !Decoder::new("binaural-dreepy", None).unwrap().tracked());
        assert!(Decoder::new_tracked("stereo", None).is_err());
    }

    /// The whole chain with a real stream: turning changes what the ears get. The fixture is nearly all LFE (which is left
    /// out of a binaural render) with a little in the height speakers, so which side it is on says little here; the direction
    /// is checked above, on the filters.
    #[test]
    fn turning_the_head_moves_the_sound() {
        let ahead = ears(Quat::IDENTITY);
        let (left, right) = (ears(turned_left(90.0)), ears(turned_left(-90.0)));
        let back = ears(turned_left(180.0));
        let balance = |(l, r): (f64, f64)| 10.0 * (l / r).log10();
        println!(
            "balance dB: ahead {:.2}, left {:.2}, right {:.2}, back {:.2}",
            balance(ahead),
            balance(left),
            balance(right),
            balance(back)
        );
        assert!((balance(left) - balance(right)).abs() > 1.0);
        // facing backwards swaps the sides, near enough
        assert!((balance(back) + balance(ahead)).abs() < 1.5);
    }

    /// Rotating all the time, over every direction, keeps decoding and never jumps by more than the sound itself does.
    #[test]
    fn a_moving_head_does_not_click() {
        let run = |turn: bool| {
            let mut d = Decoder::new_tracked("binaural-dreepy", None).unwrap();
            let (mut out, mut n) = (Vec::new(), 0u32);
            for u in access_units(LONG).unwrap() {
                d.push(&LONG[u]).unwrap();
                loop {
                    if turn {
                        let t = f64::from(n) * 0.05;
                        d.set_orientation(turned_left(t * 90.0).mul(Quat::about([1.0, 0.0, 0.0], (t * 0.7).sin())));
                    }
                    let piece = d.pull().unwrap();
                    if piece.is_empty() {
                        break;
                    }
                    n += 1;
                    out.extend(piece);
                }
            }
            out
        };
        let step = |x: &[f32]| {
            (0..2)
                .flat_map(|c| x[c..].iter().step_by(2).collect::<Vec<_>>().windows(2).map(|w| (w[1] - w[0]).abs()).collect::<Vec<_>>())
                .fold(0.0f32, f32::max)
        };
        let (still, moving) = (run(false), run(true));
        println!("largest step: still {}, moving {}", step(&still), step(&moving));
        assert!(step(&moving) < 3.0 * step(&still));
    }

    /// `cargo test --release -- --ignored --nocapture cpu` prints what head tracking costs.
    #[test]
    #[ignore = "a measurement"]
    fn cpu() {
        for mode in ["binaural-dreepy", "binaural-dreepy+916"] {
            for (name, tracked, speed) in [("off", false, 0.0), ("on, head still", true, 0.0), ("on, head turning", true, 180.0)] {
                let mut d = if tracked { Decoder::new_tracked(mode, None) } else { Decoder::new(mode, None) }.unwrap();
                let units = access_units(LONG).unwrap();
                let (mut frames, mut n) = (0usize, 0u32);
                let start = std::time::Instant::now();
                for u in &units {
                    if tracked {
                        d.push(&LONG[u.clone()]).unwrap();
                        loop {
                            // degrees a second, a new pose every 5 ms
                            d.set_orientation(turned_left(speed * f64::from(n) * PULL_FRAMES as f64 / 48_000.0));
                            let piece = d.pull().unwrap();
                            if piece.is_empty() {
                                break;
                            }
                            n += 1;
                            frames += piece.len() / 2;
                        }
                    } else {
                        frames += d.decode(&LONG[u.clone()]).unwrap().len() / 2;
                    }
                }
                let audio = frames as f64 / 48_000.0;
                println!("{mode}, head tracking {name}: {:.1} % of real time", 100.0 * start.elapsed().as_secs_f64() / audio);
            }
        }
    }

    #[test]
    fn what_cannot_be_is_refused() {
        assert!(Decoder::new("surround", None).is_err());
        assert!(Decoder::new("binaural-ku100", None).is_err());
        assert!(Decoder::new("binaural-ku100", Some(b"no")).is_err());
        let mut d = Decoder::new("stereo", None).unwrap();
        assert!(d.decode(&[0u8; 100]).is_err());
    }
}
