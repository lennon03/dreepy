//! The frequency response plot (`web/eq/FreqGraph.svelte`): curves over a logarithmic frequency axis, the part that is
//! added filled in, and dots with a card under the pointer. Upstream's theme is private, so the colors are the web
//! version's, and the text color is the one of the window.

use std::rc::Rc;

use gpui::{
    App, Bounds, Hsla, IntoElement, MouseMoveEvent, ParentElement, PathBuilder, Pixels, Point,
    RenderOnce, SharedString, Styled, TextAlign, TextRun, Window, canvas, div, point, px, quad,
    rgb, rgba, size,
};

use super::logic::{log_x, nice_step};

#[derive(Clone)]
pub struct Line {
    pub name: SharedString,
    pub ys: Vec<f64>,
    /// None: the text color.
    pub color: Option<u32>,
    pub dashed: bool,
    pub thin: bool,
}

pub const DIM: u32 = 0x8f8f9bff;
pub const WARN: u32 = 0xd8ab2cff;
const GRID: u32 = 0x8080_8030;
pub const AREA: u32 = 0x7c7c_8e52;
const CROSS: u32 = 0x7c7c_8eff;

const PL: f32 = 34.0;
const PR: f32 = 16.0;
const TOP: f32 = 22.0;
const X_AXIS: f32 = 26.0;

#[derive(IntoElement)]
pub struct FreqGraph {
    pub freqs: Vec<f64>,
    pub lines: Vec<Line>,
    /// Filled between two curves, each in its color.
    pub areas: Vec<(u32, Vec<f64>, Vec<f64>)>,
    /// Curves that only widen the y axis, so that it stays put.
    pub y_extra: Vec<f64>,
    pub height: f32,
}

fn text_line(window: &mut Window, text: impl Into<SharedString>, color: Hsla) -> gpui::ShapedLine {
    let text: SharedString = text.into();
    let run = TextRun {
        len: text.len(),
        font: window.text_style().font(),
        color,
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    window
        .text_system()
        .shape_line(text, px(12.0), &[run], None)
}

/// `anchor`: 0 writes to the right of `at`, 0.5 centres on it, 1 writes up to it. `at.y` is the baseline.
pub fn label(
    window: &mut Window,
    cx: &mut App,
    text: impl Into<SharedString>,
    color: Hsla,
    at: Point<Pixels>,
    anchor: f32,
) {
    let line = text_line(window, text, color);
    let origin = point(at.x - line.width * anchor, at.y - px(11.0));
    // a label that cannot be drawn is left out
    let _ = line.paint(origin, px(14.0), TextAlign::Left, None, window, cx);
}

fn stroke(window: &mut Window, points: &[Point<Pixels>], width: f32, color: Hsla, dashed: bool) {
    let mut path = PathBuilder::stroke(px(width));
    if dashed {
        path = path.dash_array(&[px(3.0), px(4.0)]);
    }
    for (i, p) in points.iter().enumerate() {
        if i == 0 {
            path.move_to(*p);
        } else {
            path.line_to(*p);
        }
    }
    if let Ok(path) = path.build() {
        window.paint_path(path, color);
    }
}

pub fn dot(window: &mut Window, at: Point<Pixels>, radius: f32, color: Hsla) {
    window.paint_quad(quad(
        Bounds::new(
            point(at.x - px(radius), at.y - px(radius)),
            size(px(radius * 2.0), px(radius * 2.0)),
        ),
        px(radius),
        color,
        px(0.0),
        color,
        Default::default(),
    ));
}

impl RenderOnce for FreqGraph {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let hover = window.use_keyed_state("dreepy-freq-hover", cx, |_, _| None::<usize>);
        let height = TOP + self.height + X_AXIS;
        let legend = self.lines.clone();
        let graph = Rc::new(self);
        let at = *hover.read(cx);
        let plot = canvas(
            |_, _, _| {},
            move |bounds: Bounds<Pixels>, (), window, cx| {
                paint(&graph, at, bounds, window, cx);
                let freqs = graph.freqs.len();
                let hover = hover.clone();
                window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
                    let width = f32::from(bounds.size.width) - PL - PR;
                    let t = (f32::from(ev.position.x - bounds.origin.x) - PL) / width.max(1.0);
                    let new = (bounds.contains(&ev.position) && (0.0..=1.0).contains(&t))
                        .then(|| (t * (freqs.saturating_sub(1)) as f32).round() as usize);
                    if *hover.read(cx) != new {
                        hover.write(cx, new);
                        cx.refresh_windows();
                    }
                });
            },
        )
        .w_full()
        .h(px(height));

        div()
            .flex()
            .flex_col()
            .gap(px(6.0))
            .w_full()
            .child(plot)
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_x(px(16.0))
                    .pl(px(PL))
                    .text_size(px(12.0))
                    .children(legend.into_iter().map(|l| {
                        let color: Hsla = l
                            .color
                            .map_or_else(|| window.text_style().color, |c| rgba(c).into());
                        let dashes = if l.dashed { 3 } else { 1 };
                        div()
                            .flex()
                            .items_center()
                            .gap(px(6.0))
                            .child(
                                (0..dashes).fold(div().flex().gap(px(3.0)).w(px(18.0)), |d, _| {
                                    d.child(div().flex_1().h(px(2.0)).bg(color))
                                }),
                            )
                            .child(l.name)
                    })),
            )
    }
}

fn paint(
    g: &FreqGraph,
    hover: Option<usize>,
    b: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let text: Hsla = window.text_style().color;
    let quiet = Hsla { a: 0.72, ..text };
    let dim: Hsla = rgba(DIM).into();
    let width = f32::from(b.size.width);
    let pw = (width - PL - PR).max(100.0);
    let narrow = width < 480.0;
    let ph = g.height;
    let bottom = TOP + ph;
    let p = |x: f32, y: f32| point(b.origin.x + px(x), b.origin.y + px(y));

    let all = g
        .lines
        .iter()
        .flat_map(|l| l.ys.iter().copied())
        .chain(g.y_extra.iter().copied());
    let (lo, hi) = all
        .filter(|v| v.is_finite())
        .fold((f64::MAX, f64::MIN), |(a, z), v| (a.min(v), z.max(v)));
    let (lo, hi) = if lo > hi { (55.0, 65.0) } else { (lo, hi) };
    let step = nice_step((hi - lo).max(10.0), 4.0);
    let (lo, hi) = (
        ((lo - 1.0) / step).floor() * step,
        ((hi + 1.0) / step).ceil() * step,
    );
    let y = |v: f64| TOP + ph - ((v - lo) / (hi - lo)) as f32 * ph;
    let x = |f: f64| PL + log_x(f) as f32 * pw;
    let line = |ys: &[f64]| -> Vec<Point<Pixels>> {
        g.freqs
            .iter()
            .zip(ys)
            .map(|(f, v)| p(x(*f), y(*v)))
            .collect()
    };
    let grid: Hsla = rgba(GRID).into();
    let hline = |window: &mut Window, at: f32| {
        window.paint_quad(gpui::fill(
            Bounds::new(p(PL, at), size(px(pw), px(1.0))),
            grid,
        ));
    };

    let step = if narrow { step * 2.0 } else { step };
    let mut v = (lo / step).ceil() * step;
    while v <= hi + 1e-6 {
        hline(window, y(v));
        let name = format!("{}", (v * 10.0).round() / 10.0);
        label(window, cx, name, quiet, p(PL - 8.0, y(v) + 4.0), 1.0);
        v += step;
    }
    label(window, cx, "dB", dim, p(PL - 8.0, TOP - 10.0), 1.0);
    for f in [100.0, 1000.0, 10000.0] {
        window.paint_quad(gpui::fill(
            Bounds::new(p(x(f), TOP), size(px(1.0), px(ph))),
            grid,
        ));
    }
    let ticks: &[f64] = if narrow {
        &[20.0, 100.0, 1000.0, 10000.0]
    } else {
        &[
            20.0, 50.0, 100.0, 200.0, 500.0, 1000.0, 2000.0, 5000.0, 10000.0, 20000.0,
        ]
    };
    for &f in ticks {
        let name = if f >= 1000.0 {
            format!("{} kHz", f / 1000.0)
        } else {
            format!("{f} Hz")
        };
        let (at, anchor) = if f == 20000.0 {
            (width - 1.0, 1.0)
        } else {
            (x(f), 0.5)
        };
        label(window, cx, name, quiet, p(at, bottom + 19.0), anchor);
    }

    for (color, from, to) in &g.areas {
        let mut path = PathBuilder::fill();
        let mut points = line(from);
        points.extend(line(to).into_iter().rev());
        for (i, at) in points.iter().enumerate() {
            if i == 0 {
                path.move_to(*at);
            } else {
                path.line_to(*at);
            }
        }
        path.close();
        if let Ok(path) = path.build() {
            window.paint_path(path, rgba(*color));
        }
    }
    for (name, a, z) in [
        ("Bass", 20.0, 250.0),
        ("Mids", 250.0, 4000.0),
        ("Treble", 4000.0, 20000.0),
    ] {
        label(
            window,
            cx,
            name,
            dim,
            p((x(a) + x(z)) / 2.0, bottom - 10.0),
            0.5,
        );
    }
    let color = |l: &Line| l.color.map_or(text, |c| rgba(c).into());
    // the first line is drawn last, on top
    for l in g.lines.iter().rev() {
        let width = if l.thin { 1.5 } else { 2.0 };
        stroke(window, &line(&l.ys), width, color(l), l.dashed);
    }

    let Some(i) = hover.filter(|i| *i < g.freqs.len()) else {
        return;
    };
    let hx = x(g.freqs[i]);
    stroke(
        window,
        &[p(hx, TOP), p(hx, bottom)],
        1.0,
        rgba(CROSS).into(),
        true,
    );
    for l in &g.lines {
        dot(window, p(hx, y(l.ys[i])), 4.0, color(l));
    }
    // the card: above everything else of the plot
    window.paint_layer(|window| {
        let left = if hx > width / 2.0 {
            hx - 222.0
        } else {
            hx + 12.0
        };
        let rows = g.lines.len() as f32;
        let card: Hsla = if text.l > 0.5 {
            rgb(0x1a1a1b).into()
        } else {
            rgb(0xffffff).into()
        };
        window.paint_quad(quad(
            Bounds::new(p(left, 14.0), size(px(210.0), px(34.0 + rows * 18.0))),
            px(8.0),
            card,
            px(1.0),
            rgba(0x8080_8050),
            Default::default(),
        ));
        let f = g.freqs[i];
        let title = if f >= 1000.0 {
            format!("{:.1} kHz", f / 1000.0)
        } else {
            format!("{f:.0} Hz")
        };
        label(window, cx, title, text, p(left + 10.0, 32.0), 0.0);
        for (n, l) in g.lines.iter().enumerate() {
            let row = 50.0 + n as f32 * 18.0;
            window.paint_quad(gpui::fill(
                Bounds::new(p(left + 10.0, row - 10.0), size(px(4.0), px(12.0))),
                color(l),
            ));
            label(window, cx, l.name.clone(), text, p(left + 20.0, row), 0.0);
            label(
                window,
                cx,
                format!("{:.1} dB", l.ys[i]),
                text,
                p(left + 200.0, row),
                1.0,
            );
        }
    });
}
