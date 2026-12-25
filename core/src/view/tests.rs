use std::io::Write;

use super::*;
use crate::head::Mounting;

/// Some of everything: tones in several bands, and two objects, one of them moving.
fn song() -> Arc<SongView> {
    let view = SongView::new();
    let pcm: Vec<f32> = (0..96_000)
        .flat_map(|i| {
            let t = i as f32 / 48_000.0 * std::f32::consts::TAU;
            [
                (t * 100.0).sin() * 0.4 + (t * 1000.0).sin() * 0.2 + (t * 4000.0).sin() * 0.05,
                (t * 500.0).sin() * 0.3,
            ]
        })
        .collect();
    view.push_samples(&pcm, 48_000);
    view
}

fn surround() -> Arc<SongView> {
    let view = song();
    {
        let mut t = lock(&view.timeline);
        t.stereo = false;
        for (i, frame) in t.frames.iter_mut().enumerate() {
            for c in 0..12 {
                for b in 0..5 {
                    frame[c * 5 + b] = 0.05
                        * (0.5 + 0.5 * ((i + c * 7 + b * 3) as f32 * 0.13).sin())
                        / (1.0 + b as f32);
                }
            }
        }
        for step in 0..80u64 {
            let x = 0.1 + step as f32 / 100.0;
            t.add_move(
                0,
                song::Move {
                    at: step * 1200,
                    ramp: 1200,
                    p: [x, 0.25, 0.6],
                    active: true,
                },
            );
        }
        t.add_move(
            1,
            song::Move {
                at: 0,
                ramp: 0,
                p: [0.8, 0.8, 0.2],
                active: true,
            },
        );
    }
    view
}

/// With DREEPY_VIEW_OUT set, writes the pictures there as raw RGBA.
fn keep(name: &str, w: usize, h: usize, rgba: &[u8]) {
    if let Ok(dir) = std::env::var("DREEPY_VIEW_OUT") {
        let mut f = std::fs::File::create(format!("{dir}/{name}.{w}x{h}.rgba")).unwrap();
        f.write_all(rgba).unwrap();
    }
}

#[test]
fn draws_both_looks_for_surround_and_stereo() {
    let view = SpatialView::new();
    for (name, song) in [("surround", surround()), ("stereo", song())] {
        for living in [false, true] {
            let (w, h) = if living { (480, 320) } else { (900, 600) };
            let camera = spatial_camera(false);
            let mut picture = Vec::new();
            let start = std::time::Instant::now();
            for i in 0..30 {
                picture = view.draw(song.clone(), 0.5 + i as f64 / 60.0, living, camera, w, h);
            }
            eprintln!("{name} living={living}: {:?} a frame", start.elapsed() / 30);
            assert_eq!(picture.len(), (w * h * 4) as usize);
            assert!(picture.chunks(4).any(|p| p[0] > 120), "something bright");
            keep(
                &format!("{name}-{}", if living { "living" } else { "studio" }),
                w as usize,
                h as usize,
                &picture,
            );
        }
    }
    let turned = Camera {
        azimuth: 0.7,
        pitch: 0.9,
        zoom: 1.2,
    };
    keep(
        "turned-living",
        480,
        320,
        &view.draw(surround(), 1.2, true, turned, 480, 320),
    );
}

#[test]
fn draws_the_head_with_the_phone() {
    let flat = phone_picture(Mounting::default(), 0.0, 0.0, 0.0, 300, 300);
    let turned = phone_picture(Mounting::default(), 45.0, 10.0, 0.0, 300, 300);
    assert_ne!(flat, turned);
    assert_eq!(flat[3], 0, "clear around it");
    keep("phone", 300, 300, &flat);
    keep(
        "phone-left",
        300,
        300,
        &head_picture(2, 4, 40.0, 0.0, 0.0, 300, 300),
    );
}

#[test]
#[cfg(feature = "atmos")]
fn reads_a_real_atmos_file() {
    let file = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../shared/fixtures/openjoc/joc.lifecycle.ec3")).unwrap();
    let mdat = &file[..];
    let view = SongView::new();
    let ranges = crate::atmos::access_units(mdat).unwrap();
    let units = ranges.len();
    for r in &ranges {
        assert!(view.push_access_unit(mdat[r.clone()].to_vec()));
    }
    view.finish();
    let t = lock(&view.timeline);
    let loud = t.frames.iter().flatten().cloned().fold(0.0f32, f32::max);
    eprintln!("{units} units, {:.2} s, loudest band {loud}, {} objects", view_seconds(&t), t.moves.iter().filter(|m| !m.is_empty()).count());
    assert!(units > 0 && loud > 0.0);
}

fn view_seconds(t: &Timeline) -> f64 {
    t.frames.len() as f64 * 768.0 / f64::from(t.sample_rate.max(1))
}

#[test]
fn a_restarted_view_knows_the_song_from_there_on() {
    let view = SongView::new();
    view.restart(48_000 * 60, 48_000);
    assert!((view.known_seconds() - 60.0).abs() < 0.02);
    let tone: Vec<f32> = (0..96_000)
        .map(|i| (i as f32 * 0.13).sin() * 0.5)
        .collect();
    view.push_samples(&tone, 48_000);
    assert!(view.known_seconds() > 60.9);
    let t = lock(&view.timeline);
    let at = |s: f64| t.frames[(s * 48_000.0) as usize / song::HOP].iter().sum::<f32>();
    assert_eq!(at(30.0), 0.0);
    assert!(at(60.5) > 0.05);
}
