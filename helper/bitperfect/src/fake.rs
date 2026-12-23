//! A silent device with a clock of its own, for trying the live path without a DAC: it takes samples at its rate by the wall
//! clock, a little fast or slow if asked, can be busy or be "unplugged", and can write down what reached it.
//! `DREEPY_OUTPUT_DUMMY=clock[,ppm=300][,die=3][,busy][,bits=16][,capture=/path]`. (`=1` stays upstream's silent device.)

use std::{fs::File, io::Write, time::Instant};

use hummingbird_output::{
    devices::{
        errors::{
            CloseError, ExclusiveAccessError, FindError, InfoError, InitializationError, ListError, OpenError, ResetError,
            StateError, SubmissionError,
        },
        format::{BufferSize, ChannelSpec, FormatInfo, SampleFormat, SupportedFormat},
        traits::{Device, DeviceProvider, OutputStream},
    },
    media::pipeline::ChannelConsumers,
};

const NAME: &str = "fake";
const RATES: [u32; 3] = [44_100, 48_000, 96_000];

#[derive(Clone, Default)]
pub struct Fake {
    pub ppm: f64,
    /// Fails after this many seconds of playing, as an unplugged device does.
    pub die: Option<f64>,
    pub busy: bool,
    pub bits: u32,
    pub capture: Option<String>,
}

impl Fake {
    pub fn parse(spec: &str) -> Self {
        let mut fake = Self { bits: 32, ..Self::default() };
        for part in spec.split(',') {
            let (key, value) = part.split_once('=').unwrap_or((part, ""));
            match key {
                "ppm" => fake.ppm = value.parse().unwrap_or(0.0),
                "die" => fake.die = value.parse().ok(),
                "busy" => fake.busy = true,
                "bits" => fake.bits = value.parse().unwrap_or(32),
                "capture" => fake.capture = Some(value.to_string()),
                _ => {}
            }
        }
        fake
    }

    fn sample_type(&self) -> SampleFormat {
        if self.bits <= 16 { SampleFormat::Signed16 } else { SampleFormat::Signed32 }
    }
}

impl DeviceProvider for Fake {
    fn initialize(&mut self) -> Result<(), InitializationError> {
        Ok(())
    }
    fn get_devices(&mut self) -> Result<Vec<Box<dyn Device>>, ListError> {
        Ok(vec![Box::new(self.clone())])
    }
    fn get_default_device(&mut self) -> Result<Box<dyn Device>, FindError> {
        Ok(Box::new(self.clone()))
    }
    fn get_device_by_uid(&mut self, id: &str) -> Result<Box<dyn Device>, FindError> {
        if id == NAME { Ok(Box::new(self.clone())) } else { Err(FindError::DeviceDoesNotExist) }
    }
}

impl Device for Fake {
    fn open_device(&mut self, format: FormatInfo) -> Result<Box<dyn OutputStream>, OpenError> {
        let capture = self.capture.as_ref().and_then(|path| std::fs::OpenOptions::new().create(true).append(true).open(path).ok());
        let rate = f64::from(format.sample_rate) * (1.0 + self.ppm * 1e-6);
        let capacity = format.sample_rate as usize / 5;
        Ok(Box::new(FakeStream { spec: self.clone(), rate, capacity, fill: 0.0, since: None, played: 0.0, capture }))
    }
    fn get_supported_formats(&self) -> Result<Vec<SupportedFormat>, InfoError> {
        Ok(RATES
            .iter()
            .map(|&rate| SupportedFormat {
                originating_provider: NAME,
                sample_type: self.sample_type(),
                sample_rates: (rate, rate),
                buffer_size: BufferSize::Unknown,
                channels: ChannelSpec::Count(2),
            })
            .collect())
    }
    fn get_default_format(&self) -> Result<FormatInfo, InfoError> {
        Ok(FormatInfo {
            originating_provider: NAME,
            sample_type: self.sample_type(),
            sample_rate: 48_000,
            buffer_size: BufferSize::Unknown,
            channels: ChannelSpec::Count(2),
        })
    }
    fn get_name(&self) -> Result<String, InfoError> {
        Ok("Fake DAC".into())
    }
    fn get_uid(&self) -> Result<String, InfoError> {
        Ok(NAME.into())
    }
    fn requires_matching_format(&self) -> bool {
        true
    }
}

struct FakeStream {
    spec: Fake,
    rate: f64,
    capacity: usize,
    /// Frames queued when `since` was taken.
    fill: f64,
    since: Option<Instant>,
    played: f64,
    capture: Option<File>,
}

impl FakeStream {
    fn queued(&self) -> f64 {
        self.since.map_or(self.fill, |since| (self.fill - since.elapsed().as_secs_f64() * self.rate).max(0.0))
    }
    fn settle(&mut self) {
        if let Some(since) = &mut self.since {
            let now = Instant::now();
            let passed = now.duration_since(*since).as_secs_f64();
            self.fill = (self.fill - passed * self.rate).max(0.0);
            self.played += passed;
            *since = now;
        }
    }
}

impl OutputStream for FakeStream {
    fn close_stream(&mut self) -> Result<(), CloseError> {
        Ok(())
    }
    fn needs_input(&self) -> bool {
        self.queued() < self.capacity as f64
    }
    fn queued_frames(&self) -> usize {
        self.queued() as usize
    }
    fn play(&mut self) -> Result<(), StateError> {
        if self.spec.busy {
            return Err(StateError::ExclusiveUnavailable(ExclusiveAccessError::DeviceInUse));
        }
        self.since.get_or_insert_with(Instant::now);
        Ok(())
    }
    fn pause(&mut self) -> Result<(), StateError> {
        self.settle();
        self.since = None;
        Ok(())
    }
    fn reset(&mut self) -> Result<(), ResetError> {
        self.fill = 0.0;
        Ok(())
    }
    fn set_volume(&mut self, _volume: f64) -> Result<(), StateError> {
        Ok(())
    }
    fn consume_from(&mut self, input: &mut ChannelConsumers<f64>) -> Result<usize, SubmissionError> {
        self.settle();
        if self.spec.die.is_some_and(|after| self.played >= after) {
            return Err(SubmissionError::DeviceError);
        }
        let space = self.capacity.saturating_sub(self.fill.ceil() as usize);
        let available = input.potentially_available().min(space);
        if available == 0 {
            return Ok(0);
        }
        let read = input.try_read_to_staging(available);
        if let Some(file) = &mut self.capture {
            let scale = f64::from(1u32 << (self.spec.bits.clamp(8, 32) - 1));
            let staging = input.staging();
            let mut bytes = Vec::with_capacity(read * staging.len() * 4);
            for i in 0..read {
                for plane in staging {
                    bytes.extend_from_slice(&(((plane[i] * scale).round() / scale) as f32).to_le_bytes());
                }
            }
            let _ = file.write_all(&bytes);
        }
        self.fill += read as f64;
        Ok(read)
    }
}
