//! The bottom of upstream's sidebar (`web/player/SidebarVisual.svelte`, `BoostGraph.svelte`): what the volume boost adds or
//! takes away over the frequencies, with each group's colour and amount. A click opens the Dreepy page.

use std::time::Duration;

use gpui::{
    AnyElement, App, Context, Hsla, InteractiveElement, IntoElement, ParentElement, PathBuilder,
    Pixels, Point, SharedString, StatefulInteractiveElement, Styled, Task, Window, canvas, div,
    point, prelude::FluentBuilder, px, rgb, rgba,
};

use crate::{
    dreepy::{
        state::{self, View},
        wishlist,
    },
    ui::models::{Models, PlaybackInfo},
};

use super::{
    boost_chart::series,
    logic::{graph_span, group_mix, signed_amount},
    session::{Tab, session},
};

/// The line of no change and the top of the scale, % from the top.
const BASE: f32 = 68.0;
const TOP: f32 = 4.0;
/// 20 Hz to 20 kHz, evenly on a logarithmic scale.
const POINTS: usize = 91;

pub struct SidebarGraph {
    /// The dB between the line and the top: grows at once, goes back only after a while.
    span: f64,
    shrink: Option<Task<()>>,
}

impl SidebarGraph {
    fn new(cx: &mut Context<Self>) -> Self {
        let info = cx.global::<PlaybackInfo>();
        let (volume, track) = (info.volume.clone(), info.current_track.clone());
        cx.observe(&volume, |_, _, cx| cx.notify()).detach();
        cx.observe(&track, |_, _, cx| cx.notify()).detach();
        SidebarGraph {
            span: 0.0,
            shrink: None,
        }
    }

    fn span_for(&mut self, need: f64, cx: &mut Context<Self>) -> f64 {
        if need >= self.span {
            self.span = need;
            self.shrink = None;
        } else if self.shrink.is_none() {
            self.shrink = Some(cx.spawn(async move |this, cx| {
                cx.background_executor().timer(Duration::from_secs(4)).await;
                let _ = this.update(cx, |this, cx| {
                    this.span = 0.0;
                    this.shrink = None;
                    cx.notify();
                });
            }));
        }
        self.span
    }
}

/// Why the line is flat.
fn off_text(v: &View) -> Option<&'static str> {
    if !v.settings.volume_eq_enabled || v.settings.boost_amount < 0.025 {
        Some("Volume boost is off")
    } else if v.volume_db <= -120.0 {
        Some("Muted")
    } else if v.result.silent {
        Some("Silent")
    } else {
        None
    }
}

/// The wishlist's way in and the boost picture. None when there is neither, or the sidebar is collapsed: the app then
/// looks as it does without Dreepy. `open`: shows the settings window at the Dreepy page.
pub fn sidebar_graph(window: &mut Window, cx: &mut App, open: fn(&mut App)) -> Option<AnyElement> {
    let wishes = (wishlist::enabled() && !*cx.global::<Models>().sidebar_collapsed.read(cx)).then(|| {
        div()
            .id("dreepy-sidebar-wishlist")
            .w_full()
            .flex_shrink_0()
            .px(px(6.0))
            .py(px(5.0))
            .rounded(px(6.0))
            .text_sm()
            .cursor_pointer()
            .hover(|d| d.bg(rgba(0x8080_8018)))
            .on_click(move |_, _, cx| {
                session(cx).tab = Tab::Wishlist;
                open(cx);
            })
            .child("Wishlist")
    });
    let graph = boost(window, cx, open);
    if wishes.is_none() {
        return graph;
    }
    Some(div().w_full().flex().flex_col().flex_shrink_0().children(wishes).children(graph).into_any_element())
}

/// None while Dreepy is off or the sidebar is collapsed.
fn boost(window: &mut Window, cx: &mut App, open: fn(&mut App)) -> Option<AnyElement> {
    let collapsed = *cx.global::<Models>().sidebar_collapsed.read(cx);
    let v = state::view().filter(|v| v.enabled)?;
    if collapsed {
        return None;
    }
    let entity = window.use_keyed_state("dreepy-sidebar-graph", cx, |_, cx| SidebarGraph::new(cx));
    let off = off_text(&v);
    // per enabled group: its colour and what it does at each frequency
    let hz: Vec<f64> = (0..POINTS)
        .map(|i| 20.0 * 1000f64.powf(i as f64 / (POINTS - 1) as f64))
        .collect();
    let mut curves: Vec<(u32, Vec<f64>)> = Vec::new();
    let mut key: Vec<(u32, SharedString, String)> = Vec::new();
    for (i, g) in v.settings.groups.iter().enumerate() {
        if !g.enabled {
            continue;
        }
        let now = v.result.groups.iter().find(|r| r.id == g.id);
        let db = if off.is_some() {
            0.0
        } else {
            now.map_or(0.0, |r| r.boost_db)
        };
        key.push((series(i), g.name.clone().into(), signed_amount(db)));
        if off.is_none() {
            let filters = now.map(|r| r.filters.clone()).unwrap_or_default();
            curves.push((
                series(i),
                dreepy_core::combined_response_db(filters, hz.clone(), 48_000.0),
            ));
        }
    }
    let total: Vec<f64> = (0..if curves.is_empty() { 0 } else { POINTS })
        .map(|i| curves.iter().map(|c| c.1[i]).sum())
        .collect();
    let need = graph_span(&total, f64::from(BASE), f64::from(TOP));
    let span = entity.update(cx, |this, cx| this.span_for(need, cx));
    let colors: Vec<Hsla> = (0..total.len().saturating_sub(1))
        .map(|i| {
            let at: Vec<(u32, f64)> = curves
                .iter()
                .map(|c| (c.0 >> 8, (c.1[i] + c.1[i + 1]) / 2.0))
                .collect();
            // coarse steps, so that neighbours mostly share one
            let mut color: Hsla = rgb(group_mix(&at) & 0xf0f0f0).into();
            color.a = 0.75;
            color
        })
        .collect();

    let height = (f32::from(window.viewport_size().height) * 0.14).clamp(68.0, 108.0);
    let text_color = window.text_style().color;
    let graph = canvas(
        |_, _, _| (),
        move |b, (), window, _| {
            let base = b.origin.y + b.size.height * (BASE / 100.0);
            let n = total.len();
            let at = |i: usize| -> Point<Pixels> {
                let share = (total[i] / span.max(1e-9)) as f32 * (BASE - TOP) / 100.0;
                point(
                    b.origin.x + b.size.width * (i as f32 / (n - 1) as f32),
                    base - b.size.height * share,
                )
            };
            // one shape for each run of a colour: shapes side by side would show their edges
            let mut start = 0;
            while start < colors.len() {
                let color = colors[start];
                let end = (start..colors.len())
                    .find(|&i| colors[i] != color)
                    .unwrap_or(colors.len());
                let mut path = PathBuilder::fill();
                path.move_to(point(at(start).x, base));
                for i in start..=end {
                    path.line_to(at(i));
                }
                path.line_to(point(at(end).x, base));
                path.close();
                if let Ok(path) = path.build() {
                    window.paint_path(path, color);
                }
                start = end;
            }
            let zero =
                gpui::Bounds::new(point(b.origin.x, base), gpui::size(b.size.width, px(1.0)));
            window.paint_quad(gpui::fill(zero, rgba(0xffff_ff40)));
            let mut line = PathBuilder::stroke(px(1.5));
            if n > 1 {
                line.move_to(at(0));
                for i in 1..n {
                    line.line_to(at(i));
                }
            } else {
                line.move_to(point(b.origin.x, base));
                line.line_to(point(b.origin.x + b.size.width, base));
            }
            if let Ok(line) = line.build() {
                window.paint_path(line, text_color);
            }
        },
    )
    .w_full()
    .h(px(height));

    let columns = key.len().clamp(1, 3);
    Some(
        div()
            .id("dreepy-sidebar")
            .w_full()
            .flex_shrink_0()
            .mt(px(6.0))
            .px(px(6.0))
            .pt(px(6.0))
            .pb(px(8.0))
            .rounded(px(6.0))
            .cursor_pointer()
            .hover(|d| d.bg(rgba(0x8080_8018)))
            .on_click(move |_, _, cx| {
                session(cx).tab = Tab::Sound;
                open(cx);
            })
            .child(div().relative().child(graph).when_some(off, |d, why| {
                d.child(
                    div()
                        .absolute()
                        .left_0()
                        .right_0()
                        .bottom(gpui::relative(0.4))
                        .flex()
                        .justify_center()
                        .text_xs()
                        .opacity(0.7)
                        .child(why),
                )
            }))
            .child(
                div()
                    .grid()
                    .grid_cols(columns as u16)
                    .gap(px(6.0))
                    .mt(px(4.0))
                    .text_xs()
                    .children(key.into_iter().map(|(color, name, amount)| {
                        div()
                            .min_w_0()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(6.0))
                                    .opacity(0.7)
                                    .child(
                                        div()
                                            .w(px(7.0))
                                            .h(px(7.0))
                                            .flex_shrink_0()
                                            .rounded(px(4.0))
                                            .bg(rgba(color)),
                                    )
                                    .child(div().truncate().child(name)),
                            )
                            .child(div().ml(px(13.0)).child(amount))
                    })),
            )
            .into_any_element(),
    )
}
