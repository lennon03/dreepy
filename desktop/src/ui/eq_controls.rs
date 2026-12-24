//! The band strip's controls, as the web version has them: a switch, a vertical gain fader, a number field (arrows step
//! it, typing applies while it is in range) and the filter type menu with its curve drawings.

use std::rc::Rc;

use dreepy_core::FilterType;
use gpui::{
    Anchor, App, Bounds, Context, Entity, FocusHandle, FontWeight, Hsla, InteractiveElement,
    IntoElement, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, ParentElement,
    PathBuilder, Pixels, RenderOnce, SharedString, StatefulInteractiveElement, Styled,
    Subscription, TextRun, Window, anchored, canvas, deferred, div, point, prelude::FluentBuilder,
    px, quad, rems, rgb, rgba, size,
};

use crate::ui::components::{
    icons::{CHECK, CHEVRON_DOWN, TRASH, icon},
    input::{EnrichedInputAction, TextInput},
};

use super::logic::{parse_number, round_to, shown_number};

const PRIMARY: u32 = 0x3766ad;
const TRACK: u32 = 0x8080_8070;
const LINE: u32 = 0x8080_8060;
const OFF: u32 = 0x8f8f_9bff;

pub fn switch(
    id: impl Into<SharedString>,
    on: bool,
    set: impl Fn(bool, &mut App) + 'static,
) -> impl IntoElement {
    div()
        .id(id.into())
        .w(px(32.0))
        .h(px(18.0))
        .p(px(2.0))
        .rounded(px(9.0))
        .flex_shrink_0()
        .cursor_pointer()
        .when(on, |d| d.bg(rgb(PRIMARY)).justify_end())
        .when(!on, |d| d.bg(rgba(TRACK)).justify_start())
        .flex()
        .child(
            div()
                .w(px(14.0))
                .h(px(14.0))
                .rounded(px(7.0))
                .bg(rgb(0xf1f2f4)),
        )
        .on_click(move |_, _, cx| set(!on, cx))
}

// ---------- fader ----------

/// A vertical slider from `min` at the bottom to `max` at the top, in steps of 0.1. Arrows move it once it was clicked.
#[derive(IntoElement)]
pub struct Fader {
    pub id: SharedString,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    pub off: bool,
    pub set: Rc<dyn Fn(f64, &mut App)>,
}

const FADER_H: f32 = 136.0;
const THUMB: f32 = 24.0;

struct Drag {
    dragging: bool,
    focus: FocusHandle,
}

impl RenderOnce for Fader {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.id.clone(), cx, |_, cx| Drag {
            dragging: false,
            focus: cx.focus_handle(),
        });
        let focus = state.read(cx).focus.clone();
        let Fader {
            id,
            value,
            min,
            max,
            off,
            set,
        } = self;
        let part = ((value - min) / (max - min)).clamp(0.0, 1.0) as f32;
        let fill: Hsla = if off {
            rgba(OFF).into()
        } else {
            rgb(PRIMARY).into()
        };
        let at = move |b: Bounds<Pixels>, y: Pixels| {
            let t = 1.0 - f32::from(y - b.origin.y - px(THUMB / 2.0)) / (FADER_H - THUMB);
            round_to(min + (max - min) * f64::from(t.clamp(0.0, 1.0)), 1)
        };
        let drag = set.clone();
        let drawing = canvas(
            |_, _, _| {},
            move |b: Bounds<Pixels>, (), window, _| {
                let mid = b.origin.x + b.size.width / 2.0;
                let travel = FADER_H - THUMB;
                let centre = b.origin.y + px(THUMB / 2.0 + (1.0 - part) * travel);
                let bar = |from: Pixels, to: Pixels, color: Hsla| {
                    quad(
                        Bounds::new(point(mid - px(3.0), from), size(px(6.0), to - from)),
                        px(3.0),
                        color,
                        px(0.0),
                        color,
                        Default::default(),
                    )
                };
                window.paint_quad(bar(
                    b.origin.y,
                    b.origin.y + b.size.height,
                    rgba(TRACK).into(),
                ));
                window.paint_quad(bar(centre, b.origin.y + b.size.height, fill));
                window.paint_quad(quad(
                    Bounds::new(
                        point(mid - px(9.0), centre - px(THUMB / 2.0)),
                        size(px(18.0), px(THUMB)),
                    ),
                    px(6.0),
                    rgb(0xf1f2f4),
                    px(2.0),
                    fill,
                    Default::default(),
                ));

                let (down, set_down) = (state.clone(), drag.clone());
                window.on_mouse_event(move |ev: &MouseDownEvent, _, window, cx| {
                    if ev.button == MouseButton::Left && b.contains(&ev.position) {
                        down.update(cx, |d, cx| {
                            d.dragging = true;
                            d.focus.focus(window, cx);
                        });
                        set_down(at(b, ev.position.y), cx);
                    }
                });
                let (moved, set_moved) = (state.clone(), drag.clone());
                window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
                    if moved.read(cx).dragging {
                        if ev.pressed_button == Some(MouseButton::Left) {
                            set_moved(at(b, ev.position.y), cx);
                        } else {
                            moved.update(cx, |d, _| d.dragging = false);
                        }
                    }
                });
                let up = state.clone();
                window.on_mouse_event(move |_: &MouseUpEvent, _, _, cx| {
                    up.update(cx, |d, _| d.dragging = false);
                });
            },
        )
        .w(px(24.0))
        .h(px(FADER_H));
        div()
            .id(SharedString::from(format!("{id}-key")))
            .track_focus(&focus)
            .cursor_pointer()
            .on_key_down(move |ev, _, cx| {
                let by = match ev.keystroke.key.as_str() {
                    "up" | "right" => 0.1,
                    "down" | "left" => -0.1,
                    "pageup" => 1.0,
                    "pagedown" => -1.0,
                    _ => return,
                };
                cx.stop_propagation();
                set(round_to(value + by, 1).clamp(min, max), cx);
            })
            .child(drawing)
    }
}

// ---------- number field ----------

/// `web/eq/NumInput.svelte`: only valid numbers in range are taken; anything else is left out.
#[derive(IntoElement)]
pub struct NumField {
    pub id: SharedString,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub decimals: i32,
    /// Shown dim while there is no number.
    pub placeholder: &'static str,
    pub set: Rc<dyn Fn(f64, &mut App)>,
}

struct Field {
    input: Entity<TextInput>,
    focus: FocusHandle,
    value: f64,
    bounds: (f64, f64, f64, i32),
    typed: bool,
    set: Rc<dyn Fn(f64, &mut App)>,
    _subscriptions: [Subscription; 2],
}

impl Field {
    fn number(&self, cx: &App) -> Option<f64> {
        parse_number(&self.input.read(cx).content)
    }

    fn show(&mut self, value: f64, cx: &mut Context<Self>) {
        // no number yet: an empty box
        let text: SharedString = if value.is_finite() {
            shown_number(value, self.bounds.3).into()
        } else {
            SharedString::default()
        };
        if self.input.read(cx).content != text {
            self.input.update(cx, |input, cx| input.set_value(cx, text));
        }
    }

    fn commit(&mut self, v: f64, cx: &mut Context<Self>) {
        let (min, max, _, _) = self.bounds;
        let v = v.clamp(min, max);
        if v != self.value {
            self.value = v;
            let set = self.set.clone();
            cx.defer(move |cx| set(v, cx));
        }
    }

    /// While typing: taken once it is a number in range.
    fn typing(&mut self, cx: &mut Context<Self>) {
        self.typed = true;
        let (min, max, _, _) = self.bounds;
        if let Some(v) = self.number(cx)
            && (min..=max).contains(&v)
        {
            self.commit(v, cx);
        }
    }

    /// Enter or leaving the box: a typed number is clamped, and the box shows the value again.
    fn done(&mut self, cx: &mut Context<Self>) {
        if std::mem::take(&mut self.typed)
            && let Some(v) = self.number(cx)
        {
            self.commit(v, cx);
        }
        let value = self.value;
        self.show(value, cx);
    }

    fn nudge(&mut self, direction: f64, cx: &mut Context<Self>) {
        let from = self.number(cx).unwrap_or(self.value);
        let (_, _, step, decimals) = self.bounds;
        self.typed = false;
        self.commit(round_to(from + step * direction, decimals), cx);
        let value = self.value;
        self.show(value, cx);
    }
}

impl RenderOnce for NumField {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let NumField {
            id,
            value,
            min,
            max,
            step,
            decimals,
            placeholder,
            set,
        } = self;
        let first = set.clone();
        let field = window.use_keyed_state(id.clone(), cx, move |window, cx| {
            let focus = cx.focus_handle();
            let this = cx.weak_entity();
            let handler = Box::new(
                move |action: EnrichedInputAction, _: &mut Window, cx: &mut App| {
                    let this = this.clone();
                    // the input is still being updated while it calls this
                    cx.defer(move |cx| {
                        this.update(cx, |f: &mut Field, cx| match action {
                            EnrichedInputAction::Accept => f.done(cx),
                            EnrichedInputAction::Previous => f.nudge(1.0, cx),
                            EnrichedInputAction::Next => f.nudge(-1.0, cx),
                        })
                        .ok();
                    });
                },
            );
            let hint = (!placeholder.is_empty()).then(|| placeholder.into());
            let input = TextInput::new(cx, focus.clone(), None, hint, Some(handler));
            let typing = cx.subscribe(&input, |f: &mut Field, _, _: &String, cx| f.typing(cx));
            let blur = cx.on_blur(&focus, window, |f: &mut Field, _, cx| f.done(cx));
            Field {
                input,
                focus,
                value: f64::NAN,
                bounds: (min, max, step, decimals),
                typed: false,
                set: first,
                _subscriptions: [typing, blur],
            }
        });
        let (input, focus) = field.update(cx, |f, cx| {
            f.set = set;
            f.bounds = (min, max, step, decimals);
            let changed = f.value != value;
            f.value = value;
            if changed && !f.typed {
                f.show(value, cx);
            }
            (f.input.clone(), f.focus.clone())
        });
        let mut content = input.read(cx).content.clone();
        if content.is_empty() {
            content = placeholder.into(); // room for it
        }
        let style = window.text_style();
        let run = TextRun {
            len: content.len(),
            font: style.font(),
            color: style.color,
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let width = window
            .text_system()
            .shape_line(
                content,
                rems(0.875).to_pixels(window.rem_size()),
                &[run],
                None,
            )
            .width;
        div()
            .id(id)
            .w_full()
            .h(px(28.0))
            .px(px(4.0))
            .flex()
            .items_center()
            .justify_center()
            .overflow_hidden()
            .text_sm()
            .cursor_text()
            .track_focus(&focus)
            // room for the caret and the input's own padding
            .child(div().w(width + px(4.0)).child(input))
    }
}

// ---------- filter type ----------

/// The 18 x 14 drawing of a filter type (`KIND_ICON` in `web/eq/util.ts`).
fn curve_icon(kind: Option<FilterType>, color: Hsla) -> impl IntoElement {
    canvas(
        |_, _, _| {},
        move |b: Bounds<Pixels>, (), window, _| {
            let p = |x: f32, y: f32| point(b.origin.x + px(x), b.origin.y + px(y));
            let mut path = PathBuilder::stroke(px(1.5));
            match kind {
                None => {
                    path.move_to(p(1.0, 12.0));
                    path.cubic_bezier_to(p(9.0, 2.0), p(6.0, 12.0), p(6.0, 2.0));
                    path.cubic_bezier_to(p(17.0, 12.0), p(12.0, 2.0), p(12.0, 12.0));
                }
                Some(FilterType::Lsq) => {
                    path.move_to(p(1.0, 3.0));
                    path.line_to(p(5.0, 3.0));
                    path.cubic_bezier_to(p(13.0, 11.0), p(9.0, 3.0), p(9.0, 11.0));
                    path.line_to(p(17.0, 11.0));
                }
                Some(FilterType::Hsq) => {
                    path.move_to(p(1.0, 11.0));
                    path.line_to(p(5.0, 11.0));
                    path.cubic_bezier_to(p(13.0, 3.0), p(9.0, 11.0), p(9.0, 3.0));
                    path.line_to(p(17.0, 3.0));
                }
            }
            if let Ok(path) = path.build() {
                window.paint_path(path, color);
            }
        },
    )
    .w(px(18.0))
    .h(px(14.0))
}

const KINDS: [(Option<FilterType>, &str); 3] = [
    (None, "Peaking"),
    (Some(FilterType::Lsq), "Low shelf"),
    (Some(FilterType::Hsq), "High shelf"),
];

/// The box that shows the type and opens its menu; "Remove" is the menu's last item.
#[derive(IntoElement)]
pub struct TypeMenu {
    pub id: SharedString,
    pub kind: Option<FilterType>,
    pub off: bool,
    pub remove_label: SharedString,
    pub set: Rc<dyn Fn(Option<FilterType>, &mut App)>,
    pub remove: Rc<dyn Fn(&mut Window, &mut App)>,
}

impl RenderOnce for TypeMenu {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let open = window.use_keyed_state(self.id.clone(), cx, |_, _| false);
        let text = window.text_style().color;
        let color = if self.off { rgba(OFF).into() } else { text };
        let panel: Hsla = if text.l > 0.5 {
            rgb(0x1a1a1b).into()
        } else {
            rgb(0xffffff).into()
        };
        let toggle = open.clone();
        let button = div()
            .id(self.id.clone())
            .w_full()
            .h(px(32.0))
            .flex()
            .items_center()
            .justify_center()
            .gap(px(4.0))
            .border_1()
            .border_color(rgba(LINE))
            .rounded(px(8.0))
            .cursor_pointer()
            .hover(|d| d.bg(rgba(0x8080_8028)))
            .child(curve_icon(self.kind, color))
            .child(icon(CHEVRON_DOWN).size(px(10.0)).text_color(color))
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                cx.stop_propagation();
                window.prevent_default();
                let was = *toggle.read(cx);
                toggle.write(cx, !was);
                cx.refresh_windows();
            });
        let menu = (*open.read(cx)).then(|| {
            let item = |id: SharedString| {
                div()
                    .id(id)
                    .flex()
                    .items_center()
                    .gap(px(8.0))
                    .px(px(8.0))
                    .py(px(5.0))
                    .rounded(px(4.0))
                    .cursor_pointer()
                    .hover(|d| d.bg(rgba(0x8080_8030)))
            };
            let close = open.clone();
            let mut list = div()
                .id(SharedString::from(format!("{}-menu", self.id)))
                .occlude()
                .mt(px(4.0))
                .p(px(4.0))
                .w(px(170.0))
                .text_sm()
                .bg(panel)
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .shadow_md()
                .on_mouse_down_out(move |_, _, cx| {
                    close.write(cx, false);
                    cx.refresh_windows();
                });
            for (i, (kind, name)) in KINDS.into_iter().enumerate() {
                let (set, close) = (self.set.clone(), open.clone());
                list = list.child(
                    item(format!("{}-kind-{i}", self.id).into())
                        .child(
                            div().w(px(14.0)).children(
                                (kind == self.kind)
                                    .then(|| icon(CHECK).size(px(14.0)).text_color(text)),
                            ),
                        )
                        .child(curve_icon(kind, text))
                        .child(name)
                        .on_click(move |_, _, cx| {
                            close.write(cx, false);
                            set(kind, cx);
                        }),
                );
            }
            let (remove, close) = (self.remove.clone(), open.clone());
            list = list
                .child(div().my(px(4.0)).h(px(1.0)).bg(rgba(LINE)))
                .child(
                    item(format!("{}-remove", self.id).into())
                        .child(icon(TRASH).size(px(14.0)).text_color(text))
                        .child(self.remove_label.clone())
                        .on_click(move |_, window, cx| {
                            close.write(cx, false);
                            remove(window, cx);
                        }),
                );
            anchored().anchor(Anchor::TopLeft).child(deferred(list))
        });
        div().relative().w_full().child(button).children(menu)
    }
}

// ---------- name ----------

/// A name that reads as plain text and shows its box under the pointer or while it is edited. Taken at every letter,
/// except an empty one.
#[derive(IntoElement)]
pub struct NameField {
    pub id: SharedString,
    pub value: SharedString,
    /// The box shows all the time.
    pub boxed: bool,
    pub color: Option<u32>,
    pub set: Rc<dyn Fn(&str, &mut App)>,
}

struct Name {
    input: Entity<TextInput>,
    focus: FocusHandle,
    value: SharedString,
    set: Rc<dyn Fn(&str, &mut App)>,
    _subscriptions: [Subscription; 2],
}

impl RenderOnce for NameField {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let NameField {
            id,
            value,
            boxed,
            color,
            set,
        } = self;
        let first = set.clone();
        let state = window.use_keyed_state(id.clone(), cx, move |window, cx| {
            let focus = cx.focus_handle();
            let input = TextInput::new(cx, focus.clone(), None, None, None);
            let typing = cx.subscribe(&input, |n: &mut Name, input, _: &String, cx| {
                let typed = input.read(cx).content.clone();
                if !typed.trim().is_empty() && typed != n.value {
                    n.value = typed.clone();
                    let set = n.set.clone();
                    cx.defer(move |cx| set(typed.trim(), cx));
                }
            });
            // an emptied box shows the name again when it is left
            let blur = cx.on_blur(&focus, window, |n: &mut Name, _, cx| {
                let value = n.value.clone();
                n.input.update(cx, |i, cx| i.set_value(cx, value));
            });
            Name {
                input,
                focus,
                value: SharedString::default(),
                set: first,
                _subscriptions: [typing, blur],
            }
        });
        let (input, focus) = state.update(cx, |n, cx| {
            n.set = set;
            // the box keeps what is being typed (a space at the end is not yet part of the name)
            if n.value.trim() != value.trim() {
                n.value = value.clone();
                n.input.update(cx, |i, cx| i.set_value(cx, value));
            }
            (n.input.clone(), n.focus.clone())
        });
        let editing = focus.is_focused(window);
        div()
            .id(id)
            .w_full()
            .px(px(6.0))
            .py(px(4.0))
            .border_1()
            .border_color(if editing || boxed {
                rgba(LINE)
            } else {
                rgba(0x0000_0000)
            })
            .hover(|d| d.border_color(rgba(LINE)))
            .rounded(px(6.0))
            .cursor_text()
            .font_weight(FontWeight::SEMIBOLD)
            .when_some(color, |d, c| d.text_color(rgba(c)))
            .track_focus(&focus)
            .child(input)
    }
}
