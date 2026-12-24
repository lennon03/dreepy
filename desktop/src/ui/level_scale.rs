//! The preview's level slider (`web/eq/LevelScale.svelte`), as wide as the plot over it: quiet on the left, loud on the
//! right. Markers are ticks with their names below; a press on a name or a tick jumps to it. The wheel works once it was
//! clicked, so that scrolling the page over it changes nothing; arrow keys too.

use std::rc::Rc;

use gpui::{
    App, Bounds, FocusHandle, Hsla, InteractiveElement, IntoElement, MouseButton, MouseDownEvent,
    MouseMoveEvent, MouseUpEvent, ParentElement, Pixels, RenderOnce, ScrollEvent, SharedString,
    Styled, Window, canvas, div, point, px, quad, rgb, rgba, size,
};

use super::{
    eq_graph::{DIM, label},
    logic::{fit_names, passed_mark},
};

const PRIMARY: u32 = 0x3766ad;
const TRACK: u32 = 0x8080_8070;
const ROW: f32 = 24.0;

#[derive(IntoElement)]
pub struct LevelScale {
    pub id: SharedString,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    /// The highest it goes, when the axis runs on past it.
    pub limit: f64,
    pub step: f64,
    /// The margins of the plot over it.
    pub left: f32,
    pub right: f32,
    /// Quietest first.
    pub marks: Vec<(String, f64)>,
    pub set: Rc<dyn Fn(f64, &mut App)>,
}

struct Held {
    /// Where a press on the track began, while it lasts.
    down: Option<Pixels>,
    focus: FocusHandle,
}

impl RenderOnce for LevelScale {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.id.clone(), cx, |_, cx| Held {
            down: None,
            focus: cx.focus_handle(),
        });
        let focus = state.read(cx).focus.clone();
        let focused = focus.is_focused(window);
        let id = self.id.clone();
        let (value, min, max, step) = (self.value, self.min, self.max, self.step);
        let limit = self.limit.min(max);
        let keys = self.set.clone();
        let wheel = self.set.clone();
        let height = 24.0 + 2.0 + 2.0 * ROW;
        let scale = Rc::new(self);
        let drawing = canvas(
            |_, _, _| {},
            move |b: Bounds<Pixels>, (), window, cx| paint(&scale, &state, b, window, cx),
        )
        .w_full()
        .h(px(height));
        div()
            .id(SharedString::from(format!("{id}-key")))
            .w_full()
            .track_focus(&focus)
            .cursor_pointer()
            .on_key_down(move |ev, _, cx| {
                let by = match ev.keystroke.key.as_str() {
                    "right" | "up" => step,
                    "left" | "down" => -step,
                    _ => return,
                };
                cx.stop_propagation();
                keys((value + by).clamp(min, limit), cx);
            })
            .on_scroll(move |ev: &ScrollEvent, window, cx| {
                if !focused {
                    return;
                }
                let up = ev.delta.pixel_delta(window.line_height()).y > px(0.0);
                cx.stop_propagation();
                wheel(
                    (value + if up { step } else { -step }).clamp(min, limit),
                    cx,
                );
            })
            .child(drawing)
    }
}

fn paint(
    s: &Rc<LevelScale>,
    state: &gpui::Entity<Held>,
    b: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let text: Hsla = window.text_style().color;
    let quiet = Hsla { a: 0.72, ..text };
    let width = f32::from(b.size.width);
    let track = (width - s.left - s.right).max(1.0);
    let span = (s.max - s.min).max(f64::EPSILON);
    let x = {
        let (left, min) = (s.left, s.min);
        move |db: f64| left + ((db - min) / span) as f32 * track
    };
    let p = |x: f32, y: f32| point(b.origin.x + px(x), b.origin.y + px(y));
    let bar = |at: f32, y: f32, w: f32, h: f32, radius: f32, color: Hsla| {
        quad(
            Bounds::new(p(at, y), size(px(w), px(h))),
            px(radius),
            color,
            px(0.0),
            color,
            Default::default(),
        )
    };
    window.paint_quad(bar(
        s.left - 9.0,
        9.0,
        track + 18.0,
        6.0,
        3.0,
        rgba(TRACK).into(),
    ));
    let shown: Vec<&(String, f64)> = s
        .marks
        .iter()
        .filter(|(_, db)| s.max > s.min && *db >= s.min && *db <= s.max)
        .collect();
    for (_, db) in shown.iter().copied() {
        window.paint_quad(bar(x(*db) - 1.0, 5.0, 2.0, 14.0, 1.0, rgba(DIM).into()));
    }
    // the thumb
    let at = x(s.value.clamp(s.min, s.max));
    window.paint_quad(quad(
        Bounds::new(p(at - 9.0, 0.0), size(px(18.0), px(24.0))),
        px(6.0),
        rgb(0xf1f2f4),
        px(2.0),
        rgb(PRIMARY),
        Default::default(),
    ));
    let dbs: Vec<f64> = shown.iter().map(|m| m.1).collect();
    let zone = passed_mark(&dbs, s.value);
    let placed: Vec<(String, f32)> = shown.iter().map(|(n, db)| (n.clone(), x(*db))).collect();
    let cut = if width < 400.0 { 16 } else { 24 };
    let names = fit_names(&placed, zone, (s.left - 8.0).max(0.0), width, cut);
    let mut hits = Vec::new();
    for n in &names {
        let y = 26.0 + n.row as f32 * ROW;
        let color = if Some(n.mark) == zone { text } else { quiet };
        label(window, cx, n.text.clone(), color, p(n.x, y + 16.0), 0.5);
        let half = n.text.chars().count() as f32 * 3.35 + 4.0;
        hits.push((
            Bounds::new(p(n.x - half, y), size(px(half * 2.0), px(ROW))),
            dbs[n.mark],
        ));
    }

    let snap = {
        let (min, max, step, left, limit) = (s.min, s.max, s.step, s.left, s.limit.min(s.max));
        move |pos: Pixels| {
            let t = f64::from((f32::from(pos - b.origin.x) - left) / track).clamp(0.0, 1.0);
            let v = min + (max - min) * t;
            (min + ((v - min) / step).round() * step).clamp(min, limit)
        }
    };
    let (down, scale) = (state.clone(), s.clone());
    window.on_mouse_event(move |ev: &MouseDownEvent, _, window, cx| {
        if ev.button != MouseButton::Left || !b.contains(&ev.position) {
            return;
        }
        down.update(cx, |h, cx| h.focus.focus(window, cx));
        if let Some((_, db)) = hits.iter().find(|(r, _)| r.contains(&ev.position)) {
            (scale.set)(db.clamp(scale.min, scale.limit.min(scale.max)), cx);
        } else if ev.position.y <= b.origin.y + px(26.0) {
            down.update(cx, |h, _| h.down = Some(ev.position.x));
            (scale.set)(snap(ev.position.x), cx);
        }
        cx.refresh_windows();
    });
    let (moved, scale) = (state.clone(), s.clone());
    window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
        if moved.read(cx).down.is_some() {
            if ev.pressed_button == Some(MouseButton::Left) {
                (scale.set)(snap(ev.position.x), cx);
            } else {
                moved.update(cx, |h, _| h.down = None);
            }
        }
    });
    let (up, scale) = (state.clone(), s.clone());
    window.on_mouse_event(move |ev: &MouseUpEvent, _, _, cx| {
        let Some(from) = up.read(cx).down else {
            return;
        };
        up.update(cx, |h, _| h.down = None);
        // a press on a tick that did not drag goes to it exactly
        if f32::from(ev.position.x - from).abs() < 4.0 {
            let pointer = f32::from(ev.position.x - b.origin.x);
            let near = scale
                .marks
                .iter()
                .map(|(_, db)| {
                    (
                        *db,
                        (scale.left + ((db - scale.min) / span) as f32 * track - pointer).abs(),
                    )
                })
                .filter(|(_, off)| *off <= 7.0)
                .min_by(|a, b| a.1.total_cmp(&b.1));
            if let Some((db, _)) = near {
                (scale.set)(db.clamp(scale.min, scale.limit.min(scale.max)), cx);
            }
        }
    });
}
