//! Plays one song at a time into Hummingbird's output code. The device is opened in the song's own format, the way upstream's
//! device controller does it (src/playback/thread/device_controller.rs), with volume and ReplayGain at 1.

use std::{
    path::Path,
    time::{Duration, Instant},
};

use hummingbird_output::{
    devices::{
        builtin::dummy::DummyDeviceProvider,
        errors::{ExclusiveAccessError, FindError, OpenError, StateError},
        format::{ChannelSpec, FormatInfo, SampleFormat, choose_sample_format},
        traits::{Device, DeviceProvider, OutputStream},
    },
    media::pipeline::{ChannelBuffers, ChannelConsumers, ChannelProducers, DEFAULT_BUFFER_FRAMES},
    toasts,
};
use serde::Serialize;

use crate::{decode::Song, status};

#[derive(Serialize, Clone, PartialEq)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
}

fn failure(code: &'static str, message: impl Into<String>) -> Failure {
    Failure { code, message: message.into() }
}

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Idle,
    Playing,
    Paused,
    Ended,
    Failed,
}

#[derive(Serialize)]
pub struct SourceInfo {
    rate: u32,
    bits: Option<u32>,
    channels: usize,
    codec: &'static str,
}

#[derive(Serialize)]
pub struct OutputInfo {
    rate: u32,
    bits: u32,
    float: bool,
    channels: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub r#type: &'static str,
    pub load: Option<String>,
    pub state: State,
    pub position: f64,
    pub duration: f64,
    pub device: Option<String>,
    pub source: Option<SourceInfo>,
    pub output: Option<OutputInfo>,
    /// null: not known yet
    pub bit_perfect: Option<bool>,
    pub reason: Option<&'static str>,
    pub error: Option<Failure>,
}

#[derive(Serialize)]
pub struct DeviceName {
    pub id: String,
    pub name: String,
}

struct Output {
    stream: Box<dyn OutputStream>,
    format: FormatInfo,
    name: String,
    /// What it was opened for: the chosen device, rate, channels and source format. The same again keeps the stream.
    opened_for: (Option<String>, u32, usize, Option<SampleFormat>),
}

struct Track {
    song: Song,
    producers: ChannelProducers<f64>,
    consumers: ChannelConsumers<f64>,
    /// Decoded, not yet in the ring: one vector per device channel, from `offset` on.
    pending: Vec<Vec<f64>>,
    offset: usize,
    scratch: Vec<Vec<f64>>,
    eof: bool,
    /// Where in the song `sent` counts from, in seconds.
    base: f64,
    /// Frames the stream has taken since `base`.
    sent: u64,
    /// A mono song on a stereo device.
    mixed: bool,
}

pub struct Player {
    provider: Box<dyn DeviceProvider>,
    exclusive_provider: Option<&'static str>,
    output: Option<Output>,
    track: Option<Track>,
    load: Option<String>,
    state: State,
    error: Option<Failure>,
    /// A song ran out: the stream is paused then, not at once, so the end of the song is not cut off (upstream's `finish`).
    idle_at: Option<Instant>,
}

/// The platform's exclusive provider; DREEPY_OUTPUT_DUMMY uses upstream's silent one (tests).
fn provider() -> (Box<dyn DeviceProvider>, Option<&'static str>) {
    if std::env::var_os("DREEPY_OUTPUT_DUMMY").is_some() {
        return (Box::new(DummyDeviceProvider::new()), None);
    }
    #[cfg(target_os = "windows")]
    {
        use hummingbird_output::devices::builtin::wasapi::{PROVIDER_NAME, WasapiProvider};
        (Box::new(WasapiProvider::default()), Some(PROVIDER_NAME))
    }
    #[cfg(target_os = "linux")]
    {
        use hummingbird_output::devices::builtin::alsa::{AlsaProvider, PROVIDER_NAME};
        (Box::new(AlsaProvider::default()), Some(PROVIDER_NAME))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        (Box::new(DummyDeviceProvider::new()), None)
    }
}

fn state_failure(e: StateError) -> Failure {
    let said = toasts::take_last();
    match e {
        StateError::ExclusiveUnavailable(ExclusiveAccessError::DeviceInUse) => {
            failure("device-busy", "The device is in use by another app")
        }
        StateError::ExclusiveUnavailable(ExclusiveAccessError::NotAllowed) => {
            failure("device-not-allowed", "The system does not allow exclusive control of this device")
        }
        StateError::ExclusiveUnavailable(ExclusiveAccessError::Sandboxed) => {
            failure("sandboxed", "No permission to open the device")
        }
        StateError::Unknown(m) => failure("device", said.unwrap_or(m)),
    }
}

impl Player {
    pub fn new() -> Result<Self, String> {
        let (mut provider, exclusive_provider) = provider();
        provider.initialize().map_err(|e| e.to_string())?;
        Ok(Self { provider, exclusive_provider, output: None, track: None, load: None, state: State::Idle, error: None, idle_at: None })
    }

    pub fn devices(&mut self) -> Vec<DeviceName> {
        let mut list: Vec<DeviceName> = Vec::new();
        for device in self.provider.get_devices().unwrap_or_default() {
            let (Ok(id), Ok(name)) = (device.get_uid(), device.get_name()) else { continue };
            if !list.iter().any(|d| d.id == id) {
                list.push(DeviceName { id, name });
            }
        }
        list
    }

    pub fn load(&mut self, load: String, path: &Path, start: f64, play: bool, device: Option<String>) {
        // after a song that ran out, what the device still holds of it must play; anything else is dropped
        let follows = self.state == State::Ended;
        self.load = Some(load);
        self.error = None;
        self.track = None;
        self.state = State::Idle;
        if let Err(e) = self.try_load(path, start, device, follows) {
            self.fail(e);
            return;
        }
        self.state = State::Paused;
        if play {
            self.play();
        }
    }

    fn try_load(&mut self, path: &Path, start: f64, device: Option<String>, follows: bool) -> Result<(), Failure> {
        let mut song = Song::open(path).map_err(|m| failure("unsupported-song", m))?;
        let channels = self.open(&song, device, follows)?;
        let base = if start > 0.0 { song.seek(start).map_err(|m| failure("unsupported-song", m))? } else { 0.0 };
        let (producers, consumers) = ChannelBuffers::<f64>::new(channels, DEFAULT_BUFFER_FRAMES).split();
        let mixed = channels != song.info.channels;
        let scratch = vec![Vec::new(); song.info.channels];
        self.track = Some(Track { song, producers, consumers, pending: vec![Vec::new(); channels], offset: 0, scratch, eof: false, base, sent: 0, mixed });
        Ok(())
    }

    /// Opens the device for the song, or keeps the open stream when it already fits. Returns the channel count of the stream.
    fn open(&mut self, song: &Song, wanted: Option<String>, follows: bool) -> Result<usize, Failure> {
        let key = (wanted.clone(), song.info.rate, song.info.channels, song.info.format);
        if let Some(out) = &mut self.output {
            if out.opened_for == key && (follows || out.stream.reset().is_ok()) {
                return Ok(usize::from(out.format.channels.count()));
            }
        }
        self.close();

        let mut device: Box<dyn Device> = match &wanted {
            // never another device than the chosen one: full-scale sound on the wrong speakers can hurt
            Some(id) => self.provider.get_device_by_uid(id).map_err(|_: FindError| failure("device-missing", "The chosen device is not connected"))?,
            None => self.provider.get_default_device().map_err(|_| failure("device-missing", "No output device was found"))?,
        };
        let default = device.get_default_format().map_err(|e| failure("device", e.to_string()))?;
        let supported = device.get_supported_formats().unwrap_or_default();
        let rate = song.info.rate;
        let types = |channels: usize| -> Vec<SampleFormat> {
            supported
                .iter()
                .filter(|f| (f.sample_rates.0..=f.sample_rates.1).contains(&rate) && usize::from(f.channels.count()) == channels)
                .map(|f| f.sample_type)
                .collect()
        };
        let mut channels = song.info.channels;
        if !supported.is_empty() && types(channels).is_empty() {
            if channels == 1 && !types(2).is_empty() {
                channels = 2;
            } else {
                let what = format!("The device cannot play {} Hz with {} channel(s)", rate, song.info.channels);
                return Err(failure("unsupported-format", what));
            }
        }
        let count = u16::try_from(channels).map_err(|_| failure("unsupported-format", "Too many channels"))?;
        let format = FormatInfo {
            originating_provider: default.originating_provider,
            // an unprobed (busy) device keeps its default format; play() then says why it is refused
            sample_type: choose_sample_format(song.info.format, &types(channels)).unwrap_or(default.sample_type),
            sample_rate: rate,
            buffer_size: default.buffer_size,
            channels: if default.channels.count() == count { default.channels.clone() } else { ChannelSpec::Count(count) },
        };
        let mut stream = device.open_device(format.clone()).map_err(|e| match e {
            OpenError::PersistentError => failure("device", toasts::take_last().unwrap_or_else(|| "The device could not be opened".into())),
            e => failure("unsupported-format", format!("The device cannot play this format: {e}")),
        })?;
        stream.set_volume(1.0).map_err(state_failure)?;
        stream.set_replaygain(1.0).map_err(state_failure)?;
        stream.set_conversion_check(true);
        let name = device.get_name().unwrap_or_else(|_| "Output device".into());
        self.output = Some(Output { stream, format, name, opened_for: key });
        Ok(channels)
    }

    pub fn play(&mut self) {
        if self.track.is_none() || self.output.is_none() {
            return;
        }
        if self.state == State::Ended {
            self.seek(0.0);
        }
        self.idle_at = None;
        if let Some(out) = &mut self.output {
            match out.stream.play() {
                Ok(()) => self.state = State::Playing,
                Err(e) => self.fail(state_failure(e)),
            }
        }
    }

    pub fn pause(&mut self) {
        if self.state != State::Playing {
            return;
        }
        self.idle_at = None;
        if let Some(out) = &mut self.output {
            match out.stream.pause() {
                Ok(()) => self.state = State::Paused,
                Err(e) => self.fail(state_failure(e)),
            }
        }
    }

    pub fn seek(&mut self, to: f64) {
        let (Some(track), Some(out)) = (&mut self.track, &mut self.output) else { return };
        let base = match track.song.seek(to) {
            Ok(base) => base,
            Err(m) => {
                self.error = Some(failure("seek", m));
                return;
            }
        };
        if let Err(e) = out.stream.reset() {
            let m = e.to_string();
            self.fail(failure("device", m));
            return;
        }
        self.idle_at = None;
        track.consumers.drain();
        for plane in &mut track.pending {
            plane.clear();
        }
        track.offset = 0;
        track.eof = false;
        track.sent = 0;
        track.base = base;
        if self.state == State::Ended {
            self.state = State::Paused;
        }
    }

    /// Gives the device back.
    pub fn stop(&mut self) {
        self.track = None;
        self.load = None;
        self.error = None;
        self.state = State::Idle;
        self.close();
    }

    fn close(&mut self) {
        self.idle_at = None;
        if let Some(mut out) = self.output.take() {
            let _ = out.stream.close_stream();
        }
    }

    fn fail(&mut self, error: Failure) {
        self.error = Some(error);
        self.state = State::Failed;
        self.track = None;
        self.close();
    }

    /// Call often: moves audio from the file to the device and follows the device.
    pub fn step(&mut self) {
        let Some(out) = &mut self.output else { return };
        if let Err(e) = out.stream.poll() {
            let e = state_failure(e);
            self.fail(e);
            return;
        }
        if self.state != State::Playing {
            if self.idle_at.is_some_and(|at| Instant::now() >= at) {
                self.idle_at = None;
                let _ = out.stream.pause();
            }
            return;
        }
        let Some(track) = &mut self.track else { return };
        if let Err(m) = fill(track) {
            self.fail(failure("unsupported-song", m));
            return;
        }
        match out.stream.consume_from(&mut track.consumers) {
            Ok(n) => track.sent += n as u64,
            Err(e) => {
                let m = e.to_string();
                self.fail(failure("device-lost", m));
                return;
            }
        }
        let drained = track.eof && track.pending[0].is_empty() && track.consumers.potentially_available() == 0;
        if drained && out.stream.queued_frames() == 0 {
            self.idle_at = Some(Instant::now() + out.stream.idle_pause_delay());
            self.state = State::Ended;
        }
    }

    /// How long nothing needs doing.
    pub fn wait(&self) -> Duration {
        let device = self.output.as_ref().and_then(|o| o.stream.next_poll_delay());
        let own = if self.state == State::Playing { Duration::from_millis(10) } else { Duration::from_millis(500) };
        let own = self.idle_at.map_or(own, |at| at.saturating_duration_since(Instant::now()).clamp(Duration::from_millis(1), own));
        device.map_or(own, |d| d.max(Duration::from_millis(2)).min(own))
    }

    pub fn status(&self) -> Status {
        let out = self.output.as_ref();
        let track = self.track.as_ref();
        let position = match (track, out) {
            (Some(t), Some(o)) => {
                let played = t.sent.saturating_sub(o.stream.queued_frames() as u64);
                t.base + played as f64 / f64::from(t.song.info.rate)
            }
            _ => 0.0,
        };
        let check = match (track, out) {
            (Some(t), Some(o)) => status::check(&status::Path {
                exclusive: Some(o.format.originating_provider) == self.exclusive_provider,
                mixed: t.mixed,
                source: t.song.info.format,
                lossy: t.song.info.lossy,
                device: o.format.sample_type,
                valid_bits: o.stream.valid_bits(),
                exact: o.stream.conversion_exact(),
            }),
            _ => None,
        };
        Status {
            r#type: "status",
            load: self.load.clone(),
            state: self.state,
            position,
            duration: track.map_or(0.0, |t| t.song.info.duration),
            device: out.map(|o| o.name.clone()),
            source: track.map(|t| SourceInfo {
                rate: t.song.info.rate,
                bits: t.song.info.format.map(SampleFormat::bits),
                channels: t.song.info.channels,
                codec: t.song.info.codec,
            }),
            output: out.map(|o| OutputInfo {
                rate: o.format.sample_rate,
                bits: o.stream.valid_bits().unwrap_or_else(|| o.format.sample_type.bits()),
                float: o.format.sample_type.is_float(),
                channels: o.format.channels.count(),
            }),
            bit_perfect: check.map(|c| c.is_ok()),
            reason: check.and_then(Result::err),
            error: self.error.clone(),
        }
    }
}

/// Decodes until a ring's worth is waiting, and moves what fits into the ring.
fn fill(track: &mut Track) -> Result<(), String> {
    if track.offset > 0 && track.offset >= track.pending[0].len() {
        for plane in &mut track.pending {
            plane.clear();
        }
        track.offset = 0;
    }
    while !track.eof && track.pending[0].len() - track.offset < DEFAULT_BUFFER_FRAMES {
        for plane in &mut track.scratch {
            plane.clear();
        }
        track.eof = !track.song.decode(&mut track.scratch)?;
        let channels = track.pending.len();
        for (i, plane) in track.pending.iter_mut().enumerate() {
            // mono on a stereo device: the one channel goes to both
            let from = if track.scratch.len() == channels { i } else { 0 };
            plane.extend_from_slice(&track.scratch[from]);
        }
    }
    let frames = (track.pending[0].len() - track.offset).min(track.producers.available());
    if frames > 0 {
        let slices: Vec<&[f64]> = track.pending.iter().map(|p| &p[track.offset..track.offset + frames]).collect();
        track.producers.write_slices(&slices).map_err(|e| format!("{e:?}"))?;
        track.offset += frames;
    }
    if track.offset >= track.pending[0].len() {
        for plane in &mut track.pending {
            plane.clear();
        }
        track.offset = 0;
    }
    Ok(())
}
