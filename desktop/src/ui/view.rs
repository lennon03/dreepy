//! The "3D view" sub page: the song that plays, in the Studio or the Living room. `dreepy_core::view` draws the pictures on
//! a thread of its own; here they are shown and turned with the mouse.

use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, OnceLock,
        mpsc::{SyncSender, sync_channel},
    },
    time::Instant,
};

use dreepy_core::view::{ABOVE, PITCH, Camera, SongView, SpatialView};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, MouseButton, ObjectFit, ParentElement, Pixels, Point, RenderImage,
    Styled, StyledImage, Window, div, img, px,
};
use image::{Frame, RgbaImage};
use smallvec::SmallVec;
use tracing::warn;

use crate::{
    dreepy::atmos,
    media::{
        lookup_table::try_open_media,
        pipeline::{AudioBlock, DecodeResult},
        traits::MediaProviderFeatures,
    },
    playback::thread::PlaybackState,
    ui::models::PlaybackInfo,
};

use super::widgets::{column, hint, line, pick};

const WIDTH: f32 = 640.0;

/// A picture gpui can show, from RGBA pixels.
pub fn picture(mut rgba: Vec<u8>, width: u32, height: u32) -> Option<Arc<RenderImage>> {
    for p in rgba.chunks_exact_mut(4) {
        p.swap(0, 2);
    }
    let mut frames: SmallVec<[Frame; 1]> = SmallVec::new();
    frames.push(Frame::new(RgbaImage::from_raw(width, height, rgba)?));
    Some(Arc::new(RenderImage::new(frames)))
}

/// What the drawing thread is asked for.
struct Ask {
    song: Arc<SongView>,
    seconds: f64,
    living: bool,
    camera: Camera,
}

static DRAWN: Mutex<Option<Arc<RenderImage>>> = Mutex::new(None);
static DRAWER: OnceLock<SyncSender<Ask>> = OnceLock::new();
/// The song whose view is being filled: a newer one ends the older one's reading.
static SONG: Mutex<Option<(PathBuf, Arc<SongView>)>> = Mutex::new(None);

struct Look {
    living: bool,
    above: bool,
    camera: Camera,
    drag: Option<Point<Pixels>>,
    shown: Option<Arc<RenderImage>>,
    /// The player's position when it last changed, and when that was.
    heard: (u64, Instant),
    /// What the last picture asked for shows: nothing new is drawn while that stays the same.
    asked: Option<Key>,
}

type Key = (usize, u64, bool, [u32; 3], u64);

thread_local! {
    static LOOK: RefCell<Look> = RefCell::new(Look {
        living: true,
        above: false,
        camera: Camera { azimuth: 0.0, pitch: PITCH, zoom: 1.0 },
        drag: None,
        shown: None,
        heard: (0, Instant::now()),
        asked: None,
    });
}

fn drawer() -> &'static SyncSender<Ask> {
    DRAWER.get_or_init(|| {
        let (tx, rx) = sync_channel::<Ask>(1);
        let spawned = std::thread::Builder::new().name("dreepy-view".into()).spawn(move || {
            let view = SpatialView::new();
            for ask in rx {
                let (w, h) = if ask.living { (480, 320) } else { (720, 480) };
                let rgba = view.draw(ask.song, ask.seconds, ask.living, ask.camera, w, h);
                *DRAWN.lock().unwrap_or_else(|e| e.into_inner()) = picture(rgba, w, h);
            }
        });
        if let Err(e) = spawned {
            warn!("Dreepy's 3D view: {e}");
        }
        tx
    })
}

/// The view's knowledge of the song at `path`, filled in the background from the first time it is asked for.
fn song_at(path: &Path) -> Arc<SongView> {
    let mut slot = SONG.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((p, song)) = slot.as_ref()
        && p == path
    {
        return song.clone();
    }
    let song = SongView::new();
    *slot = Some((path.to_path_buf(), song.clone()));
    let (path, filling) = (path.to_path_buf(), song.clone());
    let spawned = std::thread::Builder::new().name("dreepy-view-read".into()).spawn(move || {
        if let Err(e) = read(&path, &filling) {
            warn!("Dreepy's 3D view could not read {}: {e}", path.display());
        }
    });
    if let Err(e) = spawned {
        warn!("Dreepy's 3D view: {e}");
    }
    song
}

fn wanted(path: &Path) -> bool {
    SONG.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|(p, _)| p == path)
}

/// Reads a song into its view: access units for Atmos, the first two channels of anything else.
fn read(path: &Path, song: &SongView) -> anyhow::Result<()> {
    if atmos::for_access_units(path, |unit| wanted(path) && song.push_access_unit(unit.to_vec())) {
        song.finish();
        return Ok(());
    }
    let mut stream = try_open_media(path, MediaProviderFeatures::PROVIDES_DECODER)?.ok_or_else(|| anyhow::anyhow!("no decoder"))?;
    stream.start_playback()?;
    let mut block = AudioBlock::new(stream.channels()?, stream.sample_rate()?).map_err(|e| anyhow::anyhow!("audio block: {e:?}"))?;
    let mut two = Vec::new();
    while wanted(path) {
        block.clear();
        let done = stream.decode_into(&mut block)? == DecodeResult::Eof;
        let planes = block.planes();
        if let Some(left) = planes.first() {
            let right = planes.get(1).unwrap_or(left);
            two.clear();
            for i in 0..block.frames() {
                two.extend([left[i] as f32, right[i] as f32]);
            }
            song.push_samples(&two, block.sample_rate());
        }
        if done {
            break;
        }
    }
    stream.close();
    Ok(())
}

pub fn render(window: &mut Window, cx: &mut App) -> AnyElement {
    let info = cx.global::<PlaybackInfo>().clone();
    let path = info.current_track.read(cx).as_ref().map(|t| t.get_path().clone());
    let position = *info.position.read(cx);
    let playing = *info.playback_state.read(cx) == PlaybackState::Playing;
    let (living, above) = LOOK.with_borrow(|l| (l.living, l.above));

    let looks = pick(
        "dreepy-view-look",
        living,
        [(false, "Studio".into()), (true, "Living room".into())],
        |v: &bool, cx| {
            LOOK.with_borrow_mut(|l| l.living = *v);
            cx.refresh_windows();
        },
    );
    let spots = pick(
        "dreepy-view-spot",
        above,
        [(false, "Room".into()), (true, "Above".into())],
        |v: &bool, cx| {
            LOOK.with_borrow_mut(|l| {
                l.above = *v;
                l.camera = Camera { azimuth: 0.0, pitch: if *v { ABOVE } else { PITCH }, zoom: 1.0 };
            });
            cx.refresh_windows();
        },
    );
    let Some(path) = path else {
        return column().child(hint("Play a song to see it in the room.")).into_any_element();
    };

    // the player says where it is now and then; between, the clock goes on
    let (seconds, camera) = LOOK.with_borrow_mut(|l| {
        if l.heard.0 != position {
            l.heard = (position, Instant::now());
        }
        let on = if playing { l.heard.1.elapsed().as_secs_f64().min(1.0) } else { 0.0 };
        (position as f64 / 1000.0 + on, l.camera)
    });
    let song = song_at(&path);
    let key = (
        Arc::as_ptr(&song) as usize,
        seconds.to_bits(),
        living,
        [camera.azimuth, camera.pitch, camera.zoom].map(f32::to_bits),
        // a paused song whose reading goes on still fills in
        song.known_seconds().to_bits(),
    );
    if LOOK.with_borrow(|l| l.asked != Some(key)) && drawer().try_send(Ask { song, seconds, living, camera }).is_ok() {
        // one at a time: while one is being drawn, this request is dropped and the next frame asks again
        LOOK.with_borrow_mut(|l| l.asked = Some(key));
    }
    let drawn = DRAWN.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let old = LOOK.with_borrow_mut(|l| {
        if drawn.as_ref().map(|d| d.id) == l.shown.as_ref().map(|d| d.id) {
            None
        } else {
            std::mem::replace(&mut l.shown, drawn.clone())
        }
    });
    // each picture is a texture of its own: the last one is let go
    if let Some(old) = old {
        window.drop_image(old).ok();
    }
    window.request_animation_frame();

    let room = div()
        .id("dreepy-view-room")
        .w(px(WIDTH))
        .max_w_full()
        .h(px(WIDTH * 2.0 / 3.0))
        .children(drawn.map(|d| img(d).size_full().object_fit(ObjectFit::Contain)))
        .on_mouse_down(MouseButton::Left, |e, _, _| LOOK.with_borrow_mut(|l| l.drag = Some(e.position)))
        .on_mouse_up(MouseButton::Left, |_, _, _| LOOK.with_borrow_mut(|l| l.drag = None))
        .on_mouse_move(|e, _, cx| {
            LOOK.with_borrow_mut(|l| {
                let Some(from) = l.drag else { return };
                if e.pressed_button != Some(MouseButton::Left) {
                    l.drag = None;
                    return;
                }
                let dx = f32::from(e.position.x - from.x);
                let dy = f32::from(e.position.y - from.y);
                l.camera.azimuth = (l.camera.azimuth - dx / WIDTH * 2.0).clamp(-0.87, 0.87);
                l.camera.pitch = (l.camera.pitch + dy / WIDTH * 2.0).clamp(0.25, ABOVE);
                l.drag = Some(e.position);
                cx.refresh_windows();
            });
        })
        .on_scroll(|e, _, cx| {
            let by = f32::from(e.delta.pixel_delta(px(20.0)).y);
            LOOK.with_borrow_mut(|l| l.camera.zoom = (l.camera.zoom * (by / 300.0).exp()).clamp(0.8, 3.0));
            cx.stop_propagation();
            cx.refresh_windows();
        });

    column()
        .child(line().child(looks).child(spots))
        .child(room)
        .child(hint("Drag to turn the room, scroll to come closer."))
        .into_any_element()
}
