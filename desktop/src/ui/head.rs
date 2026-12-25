//! The "Head tracking" sub page: connect to the phone, "I'm facing straight ahead", how the phone sits on the head, a
//! picture of where the head is, and the delay.

use std::{
    cell::RefCell,
    f32::consts::{FRAC_PI_2, TAU},
    sync::Arc,
};

use dreepy_core::{
    head::{Facing, Mounting},
    spatial,
};
use gpui::{
    AnyElement, App, Div, IntoElement, ParentElement, PathBuilder, Pixels, Point, SharedString,
    RenderImage, Styled, Window, canvas, div, img, point, px, rgb, rgba,
};

use crate::dreepy::{
    head::{self, Status},
    state::{self, View},
};

use super::{
    sync::field,
    view::picture,
    widgets::{LINE, btn, card, column, hint, line, pick, primary, row, text, title},
};

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let address = field("dreepy-head-address", &v.head_address, window, cx);
    let code = field("dreepy-head-code", "", window, cx);
    let status = head::status();
    let pose = head::pose();
    let (yaw, pitch, roll) = pose.yaw_pitch_roll_deg();
    // the picture moves while a phone is connected, and while the head eases back
    if !matches!(status, Status::Off(_)) || pose.angle_to(Default::default()) > 0.001 {
        window.request_animation_frame();
    }

    let connection = match &status {
        Status::Off(why) => {
            let (address_box, code_box) = (address.clone(), code.clone());
            column()
                .child(hint("On the phone: Settings, Spatial audio, Head tracking with the computer, Start. Type what it shows."))
                .child(row("Phone's address", address))
                .child(row("Code", code))
                .children(why.clone().map(|w| text(w).text_color(rgb(0xd0605e))))
                .child(line().child(primary("dreepy-head-connect", "Connect", move |_, cx| {
                    let address = address_box.read(cx).value(cx).trim().to_string();
                    let code = code_box.read(cx).value(cx).trim().to_string();
                    state::set_head_address(address.clone());
                    head::connect(&address, &code);
                    cx.refresh_windows();
                })))
        }
        _ => {
            let said = match status {
                Status::Connecting => "Connecting…",
                Status::Waiting => "Nothing is coming from the phone. The sound eases back to straight ahead.",
                _ => "Connected. Put the phone on your head, look ahead and say so.",
            };
            column().child(text(said)).child(
                line()
                    .child(primary("dreepy-head-centre", "I'm facing straight ahead", |_, cx| {
                        head::recentre();
                        cx.refresh_windows();
                    }))
                    .child(btn("dreepy-head-disconnect", "Disconnect", |_, cx| {
                        head::disconnect();
                        cx.refresh_windows();
                    })),
            )
        }
    };

    let mounting = v.mounting;
    let screen = pick(
        "dreepy-head-screen",
        mounting.screen(),
        Facing::ALL.into_iter().map(|f| (f, direction(f))),
        move |f: &Facing, cx| {
            state::set_mounting(mounting.with_screen(*f));
            cx.refresh_windows();
        },
    );
    let top = pick(
        "dreepy-head-top",
        mounting.top(),
        Facing::ALL
            .into_iter()
            .filter(|t| mounting.screen().perpendicular(*t))
            .map(|f| (f, direction(f))),
        move |f: &Facing, cx| {
            if let Some(m) = Mounting::new(mounting.screen(), *f) {
                state::set_mounting(m);
            }
            cx.refresh_windows();
        },
    );

    let said = |value: f64, positive: &str, negative: &str| -> SharedString {
        if value.abs() < 0.5 {
            "straight".into()
        } else {
            format!("{:.0}° {}", value.abs(), if value > 0.0 { positive } else { negative }).into()
        }
    };
    let mounting_now = v.mounting;
    let meters = line()
        .gap(px(20.0))
        // the head with the phone where the choices below put it, turning as the head turns
        .children(phone_picture(mounting_now, yaw, pitch, roll, window))
        // from above the nose points up, and a turn to the left is anticlockwise
        .child(meter("From above", said(yaw, "left", "right"), yaw, -FRAC_PI_2, -1.0))
        // from the right side the nose points right; looking up is anticlockwise
        .child(meter("From the side", said(pitch, "up", "down"), pitch, 0.0, -1.0))
        // from behind the top of the head points up; a lean to the right is clockwise
        .child(meter("From behind", said(roll, "to the right", "to the left"), roll, -FRAC_PI_2, 1.0));

    let delay = head::latency().map(|l| {
        let audio = if l.measured {
            format!("{:.0} ms of audio queued and in the device", l.audio)
        } else {
            format!("about {:.0} ms of audio, measured once a headphone Atmos song plays", l.audio)
        };
        text(format!(
            "Delay: about {:.0} ms ({:.0} ms round trip, {:.0} ms sensor, {audio}).",
            l.total(),
            l.round_trip,
            l.sensor
        ))
    });

    column()
        .child(title("Head tracking with the phone"))
        .child(hint(
            "Your phone, fixed to your head, tells the computer where you look, so that the sound of Atmos songs stays where \
             it is when you turn. Only songs played for headphones (Atmos and room) are turned; other songs play as always.",
        ))
        .children(
            (spatial::hrtf_of(&v.settings.spatial_mode).is_none()).then(|| {
                text("Atmos songs play in stereo now. Choose a headphone render under Atmos and room.")
            }),
        )
        .child(card().child(connection))
        .child(
            card()
                .child(text("How the phone sits on your head, as you see it:"))
                .child(row("Screen faces", screen))
                .child(row("Its top points", top))
                .child(hint(
                    "Turning left and right is right however the phone sits. This setting is for looking up and down and \
                     leaning: nod and check the picture.",
                )),
        )
        .child(card().child(meters))
        .children(delay)
        .into_any_element()
}

fn direction(f: Facing) -> SharedString {
    match f {
        Facing::Forward => "Forward",
        Facing::Backward => "Backward",
        Facing::Left => "Left",
        Facing::Right => "Right",
        Facing::Up => "Up",
        Facing::Down => "Down",
    }
    .into()
}

thread_local! {
    /// The last picture of the head, and what it shows.
    static PHONE: RefCell<Option<(PhoneKey, Arc<RenderImage>)>> = const { RefCell::new(None) };
}

type PhoneKey = (Facing, Facing, [i32; 3]);

/// The head with the phone on it, drawn again only when something moved by a degree.
fn phone_picture(mounting: Mounting, yaw: f64, pitch: f64, roll: f64, window: &mut Window) -> Option<gpui::Img> {
    let angles = [yaw, pitch, roll].map(|a| a.round() as i32);
    let key = (mounting.screen(), mounting.top(), angles);
    PHONE.with_borrow_mut(|cached| {
        if cached.as_ref().is_none_or(|(k, _)| *k != key) {
            let [y, p, r] = angles.map(|a| a as f32);
            let new = picture(dreepy_core::view::phone_picture(mounting, y, p, r, 320, 320), 320, 320)?;
            if let Some((_, old)) = cached.replace((key, new)) {
                window.drop_image(old).ok();
            }
        }
        cached.as_ref().map(|(_, image)| img(image.clone()).size(px(160.0)))
    })
}

/// A circle with a needle: where the head points in one plane. `zero` is the needle's angle at 0 (clockwise from the right,
/// as on a screen) and `way` which way a positive value turns it.
fn meter(name: &str, value: SharedString, degrees: f64, zero: f32, way: f32) -> Div {
    let angle = zero + way * (degrees as f32).to_radians();
    let dial = canvas(
        |_, _, _| (),
        move |b, (), window, _| {
            let centre = point(
                b.origin.x + b.size.width / 2.0,
                b.origin.y + b.size.height / 2.0,
            );
            let radius = b.size.width / 2.0 - px(2.0);
            let at = |a: f32, r: Pixels| -> Point<Pixels> {
                point(centre.x + r * a.cos(), centre.y + r * a.sin())
            };
            let mut ring = PathBuilder::stroke(px(1.5));
            ring.move_to(at(0.0, radius));
            for i in 1..=64 {
                ring.line_to(at(TAU * i as f32 / 64.0, radius));
            }
            if let Ok(ring) = ring.build() {
                window.paint_path(ring, rgba(LINE));
            }
            // straight ahead
            let mut mark = PathBuilder::stroke(px(2.0));
            mark.move_to(at(zero, radius - px(7.0)));
            mark.line_to(at(zero, radius));
            if let Ok(mark) = mark.build() {
                window.paint_path(mark, rgba(0x8080_80c0));
            }
            let mut needle = PathBuilder::fill();
            needle.move_to(at(angle, radius - px(8.0)));
            needle.line_to(at(angle + 2.6, radius * 0.35));
            needle.line_to(centre);
            needle.line_to(at(angle - 2.6, radius * 0.35));
            needle.close();
            if let Ok(needle) = needle.build() {
                window.paint_path(needle, rgb(0x507fc4));
            }
        },
    )
    .size(px(96.0));
    div()
        .flex()
        .flex_col()
        .items_center()
        .gap(px(4.0))
        .child(text(name.to_string()))
        .child(dial)
        .child(hint(value))
}
