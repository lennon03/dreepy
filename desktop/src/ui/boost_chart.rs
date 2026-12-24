//! The plot by volume (`web/eq/BoostChart.svelte`): each group's boost over the level, quiet on the left; the markers,
//! the level now with its boosts, Set by ear's saved points as rings and their fit dashed, and a card under the pointer.
//! The level axis grows to hold what is outside it and eases there.

use std::{rc::Rc, time::Instant};

use gpui::{
    App, Bounds, Hsla, IntoElement, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent,
    PathBuilder, Pixels, Point, RenderOnce, SharedString, Styled, Window, canvas, point, px, quad,
    rgb, rgba, size,
};

use super::{
    eq_graph::{DIM, dot, label},
    logic::{axis_db, boost_text, db_scale, fit_names, nice_step, passed_mark},
};

/// The margins left and right of the plot, so that the slider under it lines up.
pub const PL: f32 = 34.0;
pub const PR: f32 = 16.0;
const TOP: f32 = 22.0;
pub const POINTS: usize = 61;

/// The volume groups' colors, in order.
pub const SERIES: [u32; 8] = [
    0xd9a066ff, 0x7fb8c4ff, 0xb795c9ff, 0xcf8080ff, 0x93b58aff, 0xc9bd78ff, 0x8f97cfff, 0xa8a29aff,
];

pub fn series(i: usize) -> u32 {
    SERIES[i % SERIES.len()]
}

#[derive(Clone)]
pub struct Curve {
    pub name: SharedString,
    pub color: u32,
    /// At `POINTS` levels from one end of the range to the other.
    pub ys: Vec<f64>,
    /// Its boost at the level now.
    pub now: f64,
}

/// A dot of Set by ear.
#[derive(Clone)]
pub struct EarDot {
    pub group: String,
    pub color: u32,
    pub level: f64,
    pub boost: f64,
}

/// Set by ear's dots over the curves: filled ones can be dragged up and down and removed.
#[derive(Clone)]
pub struct EarLayer {
    pub plotted: Vec<EarDot>,
    /// Set and not plotted yet: rings.
    pub open: Vec<(u32, f64, f64)>,
    /// Where another dot would help: dashed rings.
    pub next: Vec<(u32, f64, f64)>,
    /// Nothing is plotted: the curves are faint.
    pub faint: bool,
    /// Only shown: no dragging and no cross.
    pub fixed: bool,
    pub drag: Rc<dyn Fn(f64, &str, f64, &mut App)>,
    pub remove: Rc<dyn Fn(f64, &mut App)>,
}

#[derive(Default)]
struct Pick {
    /// The level whose dots show their values and a cross.
    level: Option<f64>,
    /// The dot being dragged, where it was held, and the dB axis as it was.
    drag: Option<(f64, String, f32, (f64, f64, f64))>,
}

#[derive(IntoElement)]
pub struct BoostChart {
    pub id: &'static str,
    /// Marker names written under the axis: (name, level).
    pub names: Vec<(String, f64)>,
    pub ear: Option<EarLayer>,
    /// The levels the plot runs over.
    pub range: (f64, f64),
    pub curves: Vec<Curve>,
    /// The level now (the white line).
    pub level: f64,
    /// Markers inside the range.
    pub marks: Vec<f64>,
    /// Percent ticks: (level, text).
    pub ticks: Vec<(f64, String)>,
    /// Set by ear points: (color, level, boost).
    pub rings: Vec<(u32, f64, f64)>,
    pub fits: Vec<(u32, Vec<f64>)>,
    /// What the card writes for each of the `POINTS` levels.
    pub level_names: Vec<String>,
    /// Nothing is boosted: grey.
    pub off: bool,
    /// "Hold for original": the curves lie flat, the axis stays.
    pub held: bool,
    pub height: f32,
}

/// Percent ticks at round values, leaving out one whose text would run into the last.
pub fn percent_ticks(range: (f64, f64), level_range: (f64, f64)) -> Vec<(f64, String)> {
    let (lo, hi) = level_range;
    let percent = |db: f64| (db - lo) / (hi - lo) * 100.0;
    let (p0, p1) = (percent(range.0), percent(range.1));
    let step = nice_step(p1 - p0, 5.0);
    let mut out = Vec::new();
    let mut v = (p0 / step - 1e-9).ceil() * step;
    while v <= p1 + 1e-9 {
        if v > -1e-9 {
            out.push((lo + v / 100.0 * (hi - lo), format!("{}%", v.round() + 0.0)));
        }
        v += step;
    }
    out
}

/// The shown range follows the wanted one like a damped spring, without overshoot.
struct Spring {
    at: (f64, f64),
    speed: (f64, f64),
    then: Instant,
}

pub fn eased(
    id: &'static str,
    wanted: (f64, f64),
    still: bool,
    window: &mut Window,
    cx: &mut App,
) -> (f64, f64) {
    let state = window.use_keyed_state((id, 2usize), cx, |_, _| Spring {
        at: wanted,
        speed: (0.0, 0.0),
        then: Instant::now(),
    });
    let (at, moving) = state.update(cx, |s, _| {
        let dt = s.then.elapsed().as_secs_f64().min(0.05);
        s.then = Instant::now();
        let near = (s.at.0 - wanted.0).abs() < 0.02 && (s.at.1 - wanted.1).abs() < 0.02;
        if still || near {
            s.at = wanted;
            s.speed = (0.0, 0.0);
            return (s.at, false);
        }
        const OMEGA: f64 = 14.0;
        let step = |x: &mut f64, v: &mut f64, to: f64| {
            *v += (OMEGA * OMEGA * (to - *x) - 2.0 * OMEGA * *v) * dt;
            *x += *v * dt;
        };
        step(&mut s.at.0, &mut s.speed.0, wanted.0);
        step(&mut s.at.1, &mut s.speed.1, wanted.1);
        (s.at, true)
    });
    if moving {
        window.request_animation_frame();
    }
    at
}

impl RenderOnce for BoostChart {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let hover = window.use_keyed_state((self.id, 0usize), cx, |_, _| None::<usize>);
        let pick = window.use_keyed_state((self.id, 1usize), cx, |_, _| Pick::default());
        let at = *hover.read(cx);
        let names = if self.names.is_empty() { 0.0 } else { 38.0 };
        let height = TOP + self.height + 26.0 + names;
        let chart = Rc::new(self);
        canvas(
            |_, _, _| {},
            move |b: Bounds<Pixels>, (), window, cx| {
                paint(&chart, at, &pick, b, window, cx);
                if chart.ear.is_some() {
                    return;
                }
                let hover = hover.clone();
                window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
                    let width = f32::from(b.size.width) - PL - PR;
                    let t = (f32::from(ev.position.x - b.origin.x) - PL) / width.max(1.0);
                    let new = (b.contains(&ev.position) && (0.0..=1.0).contains(&t))
                        .then(|| (t * (POINTS - 1) as f32).round() as usize);
                    if *hover.read(cx) != new {
                        hover.write(cx, new);
                        cx.refresh_windows();
                    }
                });
            },
        )
        .w_full()
        .h(px(height))
    }
}

fn paint(
    c: &BoostChart,
    hover: Option<usize>,
    pick: &gpui::Entity<Pick>,
    b: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let text: Hsla = window.text_style().color;
    let quiet = Hsla { a: 0.72, ..text };
    let dim: Hsla = rgba(DIM).into();
    let width = f32::from(b.size.width);
    let pw = (width - PL - PR).max(100.0);
    let ph = c.height;
    let p = |x: f32, y: f32| point(b.origin.x + px(x), b.origin.y + px(y));
    // the panel color behind a dot, so that it stands out of its curve
    let back: Hsla = if text.l > 0.5 {
        rgb(0x121213)
    } else {
        rgb(0xffffff)
    }
    .into();
    let card: Hsla = if text.l > 0.5 {
        rgb(0x1a1a1b)
    } else {
        rgb(0xffffff)
    }
    .into();

    let (lo, hi) = c.range;
    // the axis stays put while a dot is dragged
    let held = pick.read(cx).drag.as_ref().map(|d| d.3);
    let wanted = db_scale(
        c.curves
            .iter()
            .flat_map(|k| k.ys.iter().copied().chain([k.now]))
            .chain(c.rings.iter().map(|r| r.2))
            .chain(c.fits.iter().flat_map(|f| f.1.iter().copied()))
            .chain(c.ear.iter().flat_map(|e| {
                e.plotted
                    .iter()
                    .map(|d| d.boost)
                    .chain(e.open.iter().map(|r| r.2))
            })),
    );
    let (low, top, step) = held.unwrap_or(wanted);
    let x = |db: f64| PL + ((db - lo) / (hi - lo)) as f32 * pw;
    let y = |v: f64| TOP + ph - ((v - low) / (top - low)) as f32 * ph;
    let flat = |v: f64| y(if c.held { 0.0 } else { v });
    let level_of = |i: usize| lo + (hi - lo) * i as f64 / (POINTS - 1) as f64;
    let vline = |window: &mut Window, at: f32, width: f32, color: Hsla| {
        window.paint_quad(gpui::fill(
            Bounds::new(p(at - width / 2.0, TOP), size(px(width), px(ph))),
            color,
        ));
    };
    let dashed = |window: &mut Window, at: f32, color: Hsla, on: f32, off: f32| {
        let mut path = PathBuilder::stroke(px(1.0)).dash_array(&[px(on), px(off)]);
        path.move_to(p(at, TOP));
        path.line_to(p(at, TOP + ph));
        if let Ok(path) = path.build() {
            window.paint_path(path, color);
        }
    };

    let mut v = low;
    while v <= top + 1e-6 {
        let strength = if v == 0.0 { 0x8080_8070 } else { 0x8080_8030 };
        window.paint_quad(gpui::fill(
            Bounds::new(p(PL, y(v)), size(px(pw), px(1.0))),
            rgba(strength),
        ));
        label(window, cx, axis_db(v), quiet, p(PL - 8.0, y(v) + 4.0), 1.0);
        v += step;
    }
    label(window, cx, "dB", dim, p(PL - 8.0, TOP - 10.0), 1.0);
    for &m in &c.marks {
        dashed(window, x(m), Hsla { a: 0.4, ..text }, 2.0, 4.0);
    }
    let mut last = f32::MIN;
    for (db, name) in &c.ticks {
        let at = x(*db);
        if at - last < 40.0 {
            continue;
        }
        last = at;
        let (at, anchor) = if at > width - 20.0 {
            (width - 1.0, 1.0)
        } else {
            (at, 0.5)
        };
        label(
            window,
            cx,
            name.clone(),
            quiet,
            p(at, TOP + ph + 19.0),
            anchor,
        );
    }
    if !c.names.is_empty() {
        let placed: Vec<(String, f32)> =
            c.names.iter().map(|(n, db)| (n.clone(), x(*db))).collect();
        let dbs: Vec<f64> = c.names.iter().map(|m| m.1).collect();
        let current = passed_mark(&dbs, c.level);
        for n in fit_names(&placed, current, PL - 8.0, width, 24) {
            let color = if Some(n.mark) == current { text } else { quiet };
            let at = p(n.x, TOP + ph + 40.0 + n.row as f32 * 18.0);
            label(window, cx, n.text, color, at, 0.5);
        }
    }
    let now_x = x(c.level.clamp(lo, hi));
    vline(window, now_x, 1.5, text);

    let color = |k: u32| -> Hsla {
        let mut color: Hsla = rgba(k).into();
        if c.off {
            color.s = 0.0;
            color.a = 0.45;
        }
        color
    };
    let curve = |window: &mut Window, ys: &[f64], color: Hsla, dash: bool, flatten: bool| {
        let mut path = PathBuilder::stroke(px(2.0));
        if dash {
            path = path.dash_array(&[px(6.0), px(4.0)]);
        }
        for (i, v) in ys.iter().enumerate() {
            let at: Point<Pixels> = p(x(level_of(i)), if flatten { flat(*v) } else { y(*v) });
            if i == 0 {
                path.move_to(at);
            } else {
                path.line_to(at);
            }
        }
        if let Ok(path) = path.build() {
            window.paint_path(path, color);
        }
    };
    let faint = c.ear.as_ref().is_some_and(|e| e.faint);
    for k in &c.curves {
        let mut shade = color(k.color);
        if faint {
            shade.a *= 0.45;
        }
        curve(window, &k.ys, shade, false, true);
    }
    for (k, ys) in &c.fits {
        curve(
            window,
            ys,
            Hsla {
                a: 0.85,
                ..rgba(*k).into()
            },
            true,
            false,
        );
    }
    if let Some(ear) = c.ear.as_ref().filter(|e| !e.fixed) {
        let dots: Vec<(Point<Pixels>, EarDot)> = ear
            .plotted
            .iter()
            .map(|d| (p(x(d.level), y(d.boost)), d.clone()))
            .collect();
        let near = |at: Point<Pixels>, to: Point<Pixels>, r: f32| {
            let (dx, dy) = (f32::from(at.x - to.x), f32::from(at.y - to.y));
            dx * dx + dy * dy <= r * r
        };
        let selected = pick.read(cx).level;
        let cross = selected.and_then(|level| {
            let highest = dots
                .iter()
                .filter(|d| d.1.level == level)
                .map(|d| f32::from(d.0.y - b.origin.y))
                .reduce(f32::min)?;
            Some((level, p(x(level), (highest - 27.0).max(TOP + 10.0))))
        });
        let (down, list, remove) = (pick.clone(), dots.clone(), ear.remove.clone());
        let axis = (low, top, step);
        window.on_mouse_event(move |ev: &MouseDownEvent, _, window, cx| {
            if ev.button != MouseButton::Left {
                return;
            }
            if let Some((level, at)) = cross
                && near(ev.position, at, 11.0)
            {
                down.update(cx, |s, _| s.level = None);
                remove(level, cx);
                return;
            }
            if let Some((at, d)) = list.iter().find(|(at, _)| near(ev.position, *at, 16.0)) {
                window.prevent_default();
                let off = f32::from(at.y - ev.position.y);
                down.update(cx, |s, _| {
                    s.level = Some(d.level);
                    s.drag = Some((d.level, d.group.clone(), off, axis));
                });
                cx.refresh_windows();
            }
        });
        let (moved, drag) = (pick.clone(), ear.drag.clone());
        let levels: Vec<(f32, f64)> = dots
            .iter()
            .map(|d| (f32::from(d.0.x - b.origin.x), d.1.level))
            .collect();
        window.on_mouse_event(move |ev: &MouseMoveEvent, _, _, cx| {
            if let Some((level, group, off, (low, top, _))) = moved.read(cx).drag.clone() {
                if ev.pressed_button != Some(MouseButton::Left) {
                    moved.update(cx, |s, _| s.drag = None);
                    cx.refresh_windows();
                    return;
                }
                let per = (top - low) / f64::from(ph);
                let at = f32::from(ev.position.y - b.origin.y) + off;
                let v = top - f64::from(at - TOP) * per;
                // a little past both ends; the axis takes its next step when the dot is let go
                let past = f64::from(TOP - 8.0) * per;
                let v = ((v.clamp(low - past, top + past)) * 10.0).round() / 10.0;
                drag(level, &group, v, cx);
                return;
            }
            let at = f32::from(ev.position.x - b.origin.x);
            let new = b
                .contains(&ev.position)
                .then(|| {
                    levels
                        .iter()
                        .map(|l| ((l.0 - at).abs(), l.1))
                        .filter(|l| l.0 <= 18.0)
                        .min_by(|a, b| a.0.total_cmp(&b.0))
                        .map(|l| l.1)
                })
                .flatten();
            if moved.read(cx).level != new {
                moved.update(cx, |s, _| s.level = new);
                cx.refresh_windows();
            }
        });
        let up = pick.clone();
        window.on_mouse_event(move |_: &MouseUpEvent, _, _, cx| {
            if up.read(cx).drag.is_some() {
                up.update(cx, |s, _| s.drag = None);
                cx.refresh_windows();
            }
        });
    }
    // above the curves
    window.paint_layer(|window| {
        for (k, db, boost) in &c.rings {
            if *db >= lo && *db <= hi {
                dot(window, p(x(*db), y(*boost)), 7.0, color(*k));
                dot(window, p(x(*db), y(*boost)), 4.5, back);
            }
        }
        for k in &c.curves {
            dot(window, p(now_x, flat(k.now)), 6.0, back);
            dot(window, p(now_x, flat(k.now)), 4.0, color(k.color));
        }
        if let Some(ear) = &c.ear {
            // where another dot would help: dashed, with the plot showing through
            for (k, db, boost) in &ear.next {
                let at = p(x(*db), y(*boost));
                let (cx_, cy) = (at.x, at.y);
                let mut path = PathBuilder::stroke(px(1.5)).dash_array(&[px(3.0), px(3.0)]);
                for i in 0..=32 {
                    let a = std::f32::consts::TAU * i as f32 / 32.0;
                    let to = point(cx_ + px(6.0 * a.cos()), cy + px(6.0 * a.sin()));
                    if i == 0 {
                        path.move_to(to);
                    } else {
                        path.line_to(to);
                    }
                }
                if let Ok(path) = path.build() {
                    window.paint_path(path, color(*k));
                }
            }
            for (k, db, boost) in &ear.open {
                dot(window, p(x(*db), y(*boost)), 7.0, color(*k));
                dot(window, p(x(*db), y(*boost)), 4.5, back);
            }
            let selected = pick.read(cx).level;
            for d in &ear.plotted {
                let r = if selected == Some(d.level) { 9.0 } else { 8.0 };
                dot(window, p(x(d.level), y(d.boost)), r, back);
                dot(window, p(x(d.level), y(d.boost)), r - 2.0, color(d.color));
            }
            let picked: Vec<&EarDot> = ear
                .plotted
                .iter()
                .filter(|d| Some(d.level) == selected)
                .collect();
            if let (Some(level), false) = (selected, picked.is_empty()) {
                let px_ = x(level);
                let flip = px_ > PL + pw - 60.0;
                for d in &picked {
                    let (at, anchor) = if flip {
                        (px_ - 14.0, 1.0)
                    } else {
                        (px_ + 14.0, 0.0)
                    };
                    let value = format!("{} dB", boost_text(d.boost));
                    label(window, cx, value, text, p(at, y(d.boost) + 4.0), anchor);
                }
                if !ear.fixed && pick.read(cx).drag.is_none() {
                    let highest = picked.iter().map(|d| y(d.boost)).fold(f32::MAX, f32::min);
                    let cross = (px_, (highest - 27.0).max(TOP + 10.0));
                    dot(window, p(cross.0, cross.1), 10.0, rgb(0x303032).into());
                    label(
                        window,
                        cx,
                        "×",
                        rgb(0xf1f2f4).into(),
                        p(cross.0, cross.1 + 4.0),
                        0.5,
                    );
                }
            }
        }
        let Some(i) = hover else {
            return;
        };
        let hx = x(level_of(i));
        dashed(window, hx, rgb(0x7c7c8e).into(), 4.0, 4.0);
        for k in &c.curves {
            dot(window, p(hx, y(k.ys[i])), 4.0, color(k.color));
        }
        window.paint_layer(|window| {
            let left = if hx > width / 2.0 {
                hx - 200.0
            } else {
                hx + 12.0
            };
            let rows = c.curves.len() as f32;
            window.paint_quad(quad(
                Bounds::new(p(left, 14.0), size(px(188.0), px(34.0 + rows * 18.0))),
                px(8.0),
                card,
                px(1.0),
                rgba(0x8080_8050),
                Default::default(),
            ));
            label(
                window,
                cx,
                c.level_names[i].clone(),
                text,
                p(left + 10.0, 32.0),
                0.0,
            );
            for (n, k) in c.curves.iter().enumerate() {
                let row = 50.0 + n as f32 * 18.0;
                window.paint_quad(gpui::fill(
                    Bounds::new(p(left + 10.0, row - 10.0), size(px(4.0), px(12.0))),
                    color(k.color),
                ));
                label(window, cx, k.name.clone(), text, p(left + 20.0, row), 0.0);
                let value = format!("{} dB", boost_text(k.ys[i]));
                label(window, cx, value, text, p(left + 178.0, row), 1.0);
            }
        });
    });
}
