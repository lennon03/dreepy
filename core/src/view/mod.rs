//! The 3D view in plain Rust, drawn on the processor into RGBA pictures: the Spatial audio view's Studio and Living room,
//! and the head with the phone on it. The desktop app calls it as it is; Android through UniFFI.

mod eye;
mod font;
mod living;
pub mod phone;
mod raster;
mod scene;
mod song;

use std::sync::{Arc, Mutex, MutexGuard};

pub use eye::{ABOVE, Eye, PITCH};
pub use scene::{Look, Renderer};
pub use song::Timeline;

use crate::head::{Facing, Mounting};

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// What is known of one song. Feed it from a background thread while [`SpatialView`] draws from it.
#[derive(uniffi::Object)]
pub struct SongView {
    timeline: Mutex<Timeline>,
    #[cfg(feature = "atmos")]
    decoder: Mutex<Option<song::Speakers>>,
    meter: Mutex<Option<song::Meter>>,
}

#[uniffi::export]
impl SongView {
    #[uniffi::constructor]
    pub fn new() -> Arc<Self> {
        Arc::new(SongView {
            timeline: Mutex::new(Timeline::default()),
            #[cfg(feature = "atmos")]
            decoder: Mutex::new(None),
            meter: Mutex::new(None),
        })
    }

    /// The next access unit of an Atmos song, from the first on. False when it cannot be decoded.
    pub fn push_access_unit(&self, access_unit: Vec<u8>) -> bool {
        self.decode(Some(&access_unit))
    }

    /// After the last access unit.
    pub fn finish(&self) {
        self.decode(None);
    }

    /// The next samples of a stereo (or mono) song: interleaved float32, little endian.
    pub fn push_stereo(&self, pcm: Vec<u8>, sample_rate: u32) {
        let samples: Vec<f32> = pcm
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        self.push_samples(&samples, sample_rate);
    }

    /// The next sound given is the song's from `at_sample` on: the view follows the player instead of reading the whole
    /// song to get there. What lay before is forgotten. For an Atmos song, the first sample of an access unit.
    pub fn restart(&self, at_sample: u64, sample_rate: u32) {
        #[cfg(feature = "atmos")]
        {
            *lock(&self.decoder) = None;
        }
        *lock(&self.meter) = None;
        lock(&self.timeline).restart(at_sample, sample_rate);
    }

    /// How far into the song the view is known, in seconds.
    pub fn known_seconds(&self) -> f64 {
        let t = lock(&self.timeline);
        t.frames.len() as f64 * song::HOP as f64 / f64::from(t.sample_rate.max(1))
    }
}

impl SongView {
    /// Interleaved stereo.
    pub fn push_samples(&self, samples: &[f32], sample_rate: u32) {
        let mut frames = Vec::new();
        lock(&self.meter)
            .get_or_insert_with(|| song::Meter::new(sample_rate))
            .push(samples, 2, &mut frames);
        let mut t = lock(&self.timeline);
        t.sample_rate = sample_rate;
        t.stereo = true;
        t.add_frames(&frames);
    }

    #[cfg(feature = "atmos")]
    fn decode(&self, access_unit: Option<&[u8]>) -> bool {
        let mut decoder = lock(&self.decoder);
        if decoder.is_none() {
            *decoder = song::Speakers::new().ok();
        }
        let Some(Ok((frames, moves, rate))) = decoder.as_mut().map(|d| d.decode(access_unit))
        else {
            return false;
        };
        let mut t = lock(&self.timeline);
        if rate != 0 {
            t.sample_rate = rate;
        }
        t.add_frames(&frames);
        for (object, m) in moves {
            t.add_move(object, m);
        }
        true
    }

    #[cfg(not(feature = "atmos"))]
    fn decode(&self, _: Option<&[u8]>) -> bool {
        false
    }
}

/// Where one looks from.
#[derive(Debug, Clone, Copy, uniffi::Record)]
pub struct Camera {
    /// Around the room, in radians: 0 is from behind the listener, positive from their right.
    pub azimuth: f32,
    /// From above, in radians.
    pub pitch: f32,
    pub zoom: f32,
}

/// The view's starting camera, over the room from behind, or from high up.
#[uniffi::export]
pub fn spatial_camera(above: bool) -> Camera {
    Camera {
        azimuth: 0.0,
        pitch: if above { ABOVE } else { PITCH },
        zoom: 1.0,
    }
}

/// Draws a song's view. Keeps what stands still between calls.
#[derive(uniffi::Object)]
pub struct SpatialView {
    renderer: Mutex<Renderer>,
}

#[uniffi::export]
impl SpatialView {
    #[uniffi::constructor]
    pub fn new() -> Arc<Self> {
        Arc::new(SpatialView {
            renderer: Mutex::new(Renderer::default()),
        })
    }

    /// `width` x `height` RGBA pixels of the view at `seconds`. The living room is pixel art: ask it small (about 420
    /// wide) and scale it up without smoothing.
    pub fn draw(
        &self,
        song: Arc<SongView>,
        seconds: f64,
        living: bool,
        camera: Camera,
        width: u32,
        height: u32,
    ) -> Vec<u8> {
        let (w, h) = (
            width.clamp(16, 2048) as usize,
            height.clamp(16, 2048) as usize,
        );
        let timeline = lock(&song.timeline);
        let eye = Eye::new(
            living,
            w,
            h,
            if timeline.stereo { 1.0 } else { 0.0 },
            camera.azimuth,
            camera.pitch,
            camera.zoom,
        );
        let look = if living { Look::Living } else { Look::Studio };
        lock(&self.renderer).draw(&timeline, seconds, look, &eye)
    }
}

/// The head with the phone on it, `width` x `height` RGBA with a clear background. Angles in degrees: left, up and a lean
/// to the right are positive.
pub fn phone_picture(
    mounting: Mounting,
    yaw: f32,
    pitch: f32,
    roll: f32,
    width: usize,
    height: usize,
) -> Vec<u8> {
    phone::draw(mounting, yaw, pitch, roll, width, height)
}

/// The same, with the mounting given by where the screen faces and where the phone's top points (as `Facing::ALL` counts).
#[uniffi::export]
pub fn head_picture(
    screen: u8,
    top: u8,
    yaw: f32,
    pitch: f32,
    roll: f32,
    width: u32,
    height: u32,
) -> Vec<u8> {
    let face = |i: u8| Facing::ALL[usize::from(i) % 6];
    let mounting = Mounting::new(face(screen), face(top)).unwrap_or_default();
    phone::draw(
        mounting,
        yaw,
        pitch,
        roll,
        width.clamp(16, 1024) as usize,
        height.clamp(16, 1024) as usize,
    )
}

#[cfg(test)]
mod tests;
