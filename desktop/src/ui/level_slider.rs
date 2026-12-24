//! The web version's large volume slider (`web/eq/LevelSlider.svelte`): − and + around a track with a round thumb, and
//! the value in words. The wheel works once it was clicked; arrows too.

use std::rc::Rc;

use gpui::{
    App, Bounds, FocusHandle, InteractiveElement, IntoElement, MouseButton, MouseDownEvent,
    MouseMoveEvent, MouseUpEvent, ParentElement, Pixels, RenderOnce, ScrollEvent, SharedString,
    StatefulInteractiveElement, Styled, Window, canvas, div, point, px, quad, rgb, rgba, size,
};

#[derive(IntoElement)]
pub struct LevelSlider {
    pub id: SharedString,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    /// The highest it goes now: the track past it is dimmed.
    pub limit: f64,
    pub text: SharedString,
    pub set: Rc<dyn Fn(f64, &mut App)>,
}

struct Held {
    dragging: bool,
    focus: FocusHandle,
}

impl RenderOnce for LevelSlider {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.id.clone(), cx, |_, cx| Held {
            dragging: false,
            focus: cx.focus_handle(),
        });
        let focus = state.read(cx).focus.clone();
        let focused = focus.is_focused(window);
        let LevelSlider {
            id,
            value,
            min,
            max,
            step,
            limit,
            text,
            set,
        } = self;
        let top = limit.min(max);
        let go = Rc::new(move |v: f64, cx: &mut App| set(v.clamp(min, top), cx));
        let part = move |v: f64| ((v - min) / (max - min).max(f64::EPSILON)).clamp(0.0, 1.0) as f32;
        let button = |name: &'static str, sign: f64| {
            let go = go.clone();
            div()
                .id(SharedString::from(format!("{id}-{name}")))
                .w(px(34.0))
                .h(px(34.0))
                .flex()
                .items_center()
                .justify_center()
                .flex_shrink_0()
                .rounded(px(8.0))
                .bg(rgba(0x8080_8030))
                .cursor_pointer()
                .hover(|d| d.bg(rgba(0x8080_8050)))
                .child(name)
                .on_click(move |_, _, cx| go(value + sign * step, cx))
        };
        let dragged = go.clone();
        let drawing = canvas(
            |_, _, _| {},
            move |b: Bounds<Pixels>, (), window, _| {
                let travel = (f32::from(b.size.width) - 24.0).max(1.0);
                let bar = |from: f32, width: f32, color: gpui::Hsla| {
                    quad(
                        Bounds::new(
                            point(b.origin.x + px(from), b.origin.y + px(12.0)),
                            size(px(width), px(10.0)),
                        ),
                        px(5.0),
                        color,
                        px(0.0),
                        color,
                        Default::default(),
                    )
                };
                let w = f32::from(b.size.width);
                window.paint_quad(bar(0.0, w, rgba(0x8080_8030).into()));
                window.paint_quad(bar(
                    0.0,
                    12.0 + part(top) * travel,
                    rgba(0x8080_8070).into(),
                ));
                let at = 12.0 + part(value) * travel;
                window.paint_quad(bar(0.0, at, rgb(0x3766ad).into()));
                window.paint_quad(quad(
                    Bounds::new(
                        point(b.origin.x + px(at - 12.0), b.origin.y + px(5.0)),
                        size(px(24.0), px(24.0)),
                    ),
                    px(12.0),
                    rgb(0xf1f2f4),
                    px(3.0),
                    rgb(0x3766ad),
                    Default::default(),
                ));
                let value_at = move |x: Pixels| {
                    let t = f64::from((f32::from(x - b.origin.x) - 12.0) / travel).clamp(0.0, 1.0);
                    min + ((max - min) * t / step).round() * step
                };
                let (down, set) = (state.clone(), dragged.clone());
                window.on_mouse_event(move |ev: &MouseDownEvent, _, window, cx| {
                    if ev.button == MouseButton::Left && b.contains(&ev.position) {
                        down.update(cx, |h, cx| {
                            h.dragging = true;
                            h.focus.focus(window, cx);
                        });
                        set(value_at(ev.position.x), cx);
                    }
                });
                let (moved, set) = (state.clone(), dragged.clone());
                window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
                    if moved.read(cx).dragging {
                        if ev.pressed_button == Some(MouseButton::Left) {
                            set(value_at(ev.position.x), cx);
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
        .h(px(34.0));
        let keys = go.clone();
        let wheel = go.clone();
        div()
            .flex()
            .items_center()
            .gap(px(10.0))
            .w_full()
            .child(button("−", -1.0))
            .child(
                div()
                    .id(SharedString::from(format!("{id}-track")))
                    .flex_1()
                    .min_w_0()
                    .track_focus(&focus)
                    .cursor_pointer()
                    .on_key_down(move |ev, _, cx| {
                        let by = match ev.keystroke.key.as_str() {
                            "right" | "up" => step,
                            "left" | "down" => -step,
                            _ => return,
                        };
                        cx.stop_propagation();
                        keys(value + by, cx);
                    })
                    .on_scroll(move |ev: &ScrollEvent, window, cx| {
                        if focused {
                            let up = ev.delta.pixel_delta(window.line_height()).y > px(0.0);
                            cx.stop_propagation();
                            wheel(value + if up { step } else { -step }, cx);
                        }
                    })
                    .child(drawing),
            )
            .child(button("+", 1.0))
            .child(
                div()
                    .w(px(96.0))
                    .flex_shrink_0()
                    .flex()
                    .justify_end()
                    .text_size(px(16.0))
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .child(text),
            )
    }
}
