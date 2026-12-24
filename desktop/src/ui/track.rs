//! The web version's plain slider (`web/player/ui/Slider.svelte`): a track and its fill, no thumb. Press or drag; arrows
//! and Page Up / Down once it was clicked.

use std::rc::Rc;

use gpui::{
    App, Bounds, FocusHandle, InteractiveElement, IntoElement, MouseButton, MouseDownEvent,
    MouseMoveEvent, MouseUpEvent, ParentElement, Pixels, RenderOnce, SharedString, Styled, Window,
    canvas, div, point, px, quad, rgb, rgba, size,
};

/// `set` gets the value and whether a key moved it.
#[derive(IntoElement)]
pub struct Track {
    pub id: SharedString,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    /// Spread by ratio (`min` above 0), for very wide ranges.
    pub log: bool,
    pub disabled: bool,
    pub set: Rc<dyn Fn(f64, bool, &mut App)>,
}

struct Held {
    dragging: bool,
    focus: FocusHandle,
}

impl Track {
    fn part(&self, v: f64) -> f64 {
        let part = if self.log {
            (v.max(self.min) / self.min).ln() / (self.max / self.min).ln()
        } else {
            (v - self.min) / (self.max - self.min)
        };
        if part.is_finite() {
            part.clamp(0.0, 1.0)
        } else {
            0.0
        }
    }

    /// The value at a part of the track, on a step.
    fn at(&self, part: f64) -> f64 {
        let v = if self.log {
            self.min * (self.max / self.min).powf(part)
        } else {
            self.min + part * (self.max - self.min)
        };
        self.snap(v)
    }

    fn snap(&self, v: f64) -> f64 {
        let v = self.min + ((v - self.min) / self.step).round() * self.step;
        // the sum of steps is not quite round
        ((v * 1e6).round() / 1e6).clamp(self.min, self.max)
    }
}

impl RenderOnce for Track {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.id.clone(), cx, |_, cx| Held {
            dragging: false,
            focus: cx.focus_handle(),
        });
        let focus = state.read(cx).focus.clone();
        let id = self.id.clone();
        let track = Rc::new(self);
        let drawn = track.clone();
        let drawing = canvas(
            |_, _, _| {},
            move |b: Bounds<Pixels>, (), window, _| {
                let bar = |width: Pixels, color| {
                    quad(
                        Bounds::new(
                            point(b.origin.x, b.origin.y + px(4.0)),
                            size(width, px(6.0)),
                        ),
                        px(3.0),
                        color,
                        px(0.0),
                        color,
                        Default::default(),
                    )
                };
                window.paint_quad(bar(b.size.width, rgba(0x8080_8040)));
                let fill = b.size.width * drawn.part(drawn.value) as f32;
                window.paint_quad(bar(fill, rgb(0x3766ad).into()));
                if drawn.disabled {
                    return;
                }
                let value_at = {
                    let track = drawn.clone();
                    move |x: Pixels| {
                        let t = f32::from(x - b.origin.x) / f32::from(b.size.width).max(1.0);
                        track.at(f64::from(t.clamp(0.0, 1.0)))
                    }
                };
                let (down, set, at) = (state.clone(), drawn.set.clone(), value_at.clone());
                window.on_mouse_event(move |ev: &MouseDownEvent, _, window, cx| {
                    if ev.button == MouseButton::Left && b.contains(&ev.position) {
                        down.update(cx, |h, cx| {
                            h.dragging = true;
                            h.focus.focus(window, cx);
                        });
                        set(at(ev.position.x), false, cx);
                    }
                });
                let (moved, set) = (state.clone(), drawn.set.clone());
                window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
                    if moved.read(cx).dragging {
                        if ev.pressed_button == Some(MouseButton::Left) {
                            set(value_at(ev.position.x), false, cx);
                        } else {
                            moved.update(cx, |h, _| h.dragging = false);
                        }
                    }
                });
                let up = state.clone();
                window.on_mouse_event(move |_: &MouseUpEvent, _, _, cx| {
                    up.update(cx, |h, _| h.dragging = false);
                });
            },
        )
        .w_full()
        .h(px(14.0));
        let mut outer = div()
            .id(SharedString::from(format!("{id}-key")))
            .w_full()
            .child(drawing);
        if !track.disabled {
            outer = outer
                .track_focus(&focus)
                .cursor_pointer()
                .on_key_down(move |ev, _, cx| {
                    // a tenth of the track for Page Up and Down
                    let page = |sign: f64| {
                        track.at((track.part(track.value) + sign * 0.1).clamp(0.0, 1.0))
                    };
                    let to = match ev.keystroke.key.as_str() {
                        "right" | "up" => track.snap(track.value + track.step),
                        "left" | "down" => track.snap(track.value - track.step),
                        "pageup" => page(1.0),
                        "pagedown" => page(-1.0),
                        _ => return,
                    };
                    cx.stop_propagation();
                    (track.set)(to, true, cx);
                });
        }
        outer
    }
}
