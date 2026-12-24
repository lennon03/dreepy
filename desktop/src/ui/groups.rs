//! The volume boost's groups (`web/eq/Groups.svelte`, `GroupSlider.svelte`, `fullAt.ts`): one card per group with its
//! boost, and opened up its "Full below", curve and filters.

use std::rc::Rc;

use dreepy_core::{
    BoostCurveInfo, CurveKind, CurveParams, ParamSpec, VolumeGroup, boost_curves, flat_at_db,
    full_at_db,
};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, ParentElement, SharedString,
    StatefulInteractiveElement, Styled, Window, div, prelude::FluentBuilder, px, rgba,
};

use crate::{
    dreepy::state::{self, View},
    ui::components::icons::{CROSS, icon},
};

use super::{
    boost_chart::series,
    eq_controls::{NameField, NumField, TypeMenu, switch},
    eq_graph::DIM,
    logic::{
        level_range, level_text, percent_of, round_to, set_group_boost, signed_db, snap_mark,
        strongest_gain,
    },
    session::{Shares, session},
    sound::{MAX_FILTERS, new_filter},
    track::Track,
    widgets::{LINE, btn, confirm, edit, hint, line, pick, trash},
};

const MAX_GROUPS: usize = 20;
const MAX_GAIN: f64 = 20.0;

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let curves = boost_curves();
    let cards: Vec<AnyElement> = s
        .groups
        .iter()
        .enumerate()
        .map(|(i, g)| card(v, i, g, &curves, cx))
        .collect();
    let header = line()
        .child(div().flex_1().child(super::widgets::title("Volume boost")))
        .child(hint("By volume"))
        .child(switch("dreepy-boost-on", s.volume_eq_enabled, |on, cx| {
            edit(cx, |s| s.volume_eq_enabled = on)
        }));
    super::widgets::column()
        .child(header)
        .child(hint(
            "More bass and treble as you turn the player's volume down.",
        ))
        .child(
            div()
                .flex()
                .flex_wrap()
                .items_start()
                .gap(px(16.0))
                .w_full()
                .children(cards),
        )
        .when(s.groups.len() < MAX_GROUPS, |this| {
            this.child(
                line().child(btn("dreepy-add-group", "+ Add group", |_, cx| {
                    let id = state::new_id("g");
                    session(cx).open_groups.insert(id.clone());
                    edit(cx, |s| {
                        s.groups.push(VolumeGroup {
                            name: format!("Group {}", s.groups.len() + 1),
                            id,
                            curve: CurveKind::Steady,
                            power: 1.0,
                            params: None,
                            full_at_db: 18.0,
                            full_at_level_db: None,
                            full_at_marker: None,
                            filters: vec![new_filter()],
                            enabled: true,
                        });
                    });
                })),
            )
        })
        .into_any_element()
}

/// Changes one group by its id.
fn change(cx: &mut App, id: &str, f: impl FnOnce(&mut VolumeGroup)) {
    edit(cx, |s| {
        if let Some(g) = s.groups.iter_mut().find(|g| g.id == id) {
            f(g);
        }
    });
}

/// A name on the left, the slider, then what it says.
fn amount(
    name: impl Into<SharedString>,
    control: impl IntoElement,
    value: impl IntoElement,
) -> gpui::Div {
    div()
        .flex()
        .items_center()
        .gap(px(12.0))
        .w_full()
        .min_h(px(32.0))
        .child(div().w(px(68.0)).flex_shrink_0().child(hint(name)))
        .child(div().flex_1().min_w_0().child(control))
        .child(
            div()
                .w(px(72.0))
                .flex_shrink_0()
                .flex()
                .flex_col()
                .items_end()
                .text_sm()
                .child(value),
        )
}

fn card(
    v: &View,
    index: usize,
    g: &VolumeGroup,
    curves: &[BoostCurveInfo],
    cx: &mut App,
) -> AnyElement {
    let s = &v.settings;
    let id = g.id.clone();
    let open = session(cx).open_groups.contains(&id);
    // off: dimmed, still editable
    let still = !g.enabled || !s.volume_eq_enabled;

    let name = {
        let id = id.clone();
        NameField {
            id: format!("dreepy-group-name-{}-{}", s.profile_id, g.id).into(),
            value: g.name.clone().into(),
            boxed: false,
            color: None,
            set: Rc::new(move |new, cx| {
                let new = new.to_string();
                change(cx, &id, |g| g.name = new);
            }),
        }
    };
    let color = if g.enabled { series(index) } else { DIM };
    let toggle = id.clone();
    let title = line()
        .flex_nowrap()
        .child(
            div()
                .w(px(10.0))
                .h(px(10.0))
                .rounded(px(5.0))
                .flex_shrink_0()
                .bg(rgba(color)),
        )
        .child(div().flex_1().min_w_0().child(name))
        .when(open && s.groups.len() > 1, |this| {
            let id = id.clone();
            let name = g.name.clone();
            this.child(trash(
                SharedString::from(format!("dreepy-group-remove-{id}")),
                move |_, cx| {
                    let id = id.clone();
                    confirm(
                        cx,
                        "Remove group",
                        format!("Remove the group \"{name}\" and its filters?"),
                        "Remove",
                        move |_, cx| edit(cx, |s| s.groups.retain(|g| g.id != id)),
                    );
                },
            ))
        })
        .child({
            let id = id.clone();
            btn(
                SharedString::from(format!("dreepy-group-open-{id}")),
                if open { "Done" } else { "Edit" },
                move |_, cx| {
                    let set = &mut session(cx).open_groups;
                    if !set.remove(&id) {
                        set.insert(id.clone());
                    }
                    cx.refresh_windows();
                },
            )
        })
        .child(switch(
            format!("dreepy-group-on-{id}"),
            g.enabled,
            move |on, cx| change(cx, &toggle, |g| g.enabled = on),
        ));

    let mut body = div()
        .flex()
        .flex_col()
        .gap(px(14.0))
        .p(px(16.0))
        .flex_1()
        .min_w(px(330.0))
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(12.0))
        .child(title)
        .child(boost(v, g, open, still, cx));
    if !open {
        return body.into_any_element();
    }

    body = body.child(full_below(v, g, still));
    let kind = {
        let id = id.clone();
        pick(
            format!("dreepy-curve-{id}"),
            g.curve,
            curves
                .iter()
                .map(|c| (c.kind, SharedString::from(c.label.clone()))),
            move |to, cx| {
                let to = *to;
                change(cx, &id, |g| g.curve = to);
            },
        )
        .full_width()
    };
    body = body.child(
        div()
            .flex()
            .items_center()
            .gap(px(12.0))
            .child(div().w(px(68.0)).flex_shrink_0().child(hint("Curve")))
            .child(div().flex_1().child(kind)),
    );
    if let Some(info) = curves.iter().find(|c| c.kind == g.curve) {
        // the curve's values, the exponent first
        let mut params: Vec<&ParamSpec> = info.params.iter().collect();
        params.sort_by_key(|p| p.key != "exponent");
        for p in params {
            body = body.child(param(g, p, still));
        }
    }
    if g.curve == CurveKind::Lut {
        let n = g
            .params
            .as_ref()
            .and_then(|p| p.lut.as_ref())
            .map_or(0, Vec::len);
        body = body.child(hint(if n > 0 {
            format!("Table of {n} points from Set by ear")
        } else {
            "No table yet. Make one with Set by ear.".into()
        }));
    }
    body.child(filters(g, true)).into_any_element()
}

/// One slider for the strongest filter; the others keep their share of it.
fn boost(v: &View, g: &VolumeGroup, open: bool, still: bool, cx: &mut App) -> impl IntoElement {
    let id = g.id.clone();
    // what is heard: an amount an older version left in effect counts, until the first move folds it in
    let value = round_to(
        strongest_gain(g) * v.settings.boost_amount.clamp(0.0, 2.0),
        1,
    );
    let cut = session(cx)
        .shares
        .get(&id)
        .map_or(value < 0.0, |k| k.sign < 0.0);
    let (min, max) = if cut {
        (-MAX_GAIN, 0.0)
    } else {
        (0.0, MAX_GAIN)
    };
    let track = Track {
        id: format!("dreepy-boost-{id}").into(),
        value,
        min,
        max,
        step: 0.1,
        log: false,
        disabled: still || g.filters.is_empty(),
        set: Rc::new(move |to, _, cx| {
            let Some(v) = state::view() else {
                return;
            };
            let had: Option<Shares> = session(cx).shares.get(&id).cloned();
            let mut settings = v.settings;
            if let Some(shares) = set_group_boost(&mut settings, &id, to, had) {
                session(cx).shares.insert(id.clone(), shares);
            }
            edit(cx, |s| *s = settings);
        }),
    };
    let row = if open {
        amount("Boost", track, signed_db(value))
    } else {
        div()
            .flex()
            .items_center()
            .gap(px(12.0))
            .w_full()
            .child(div().flex_1().min_w_0().child(track))
            .child(
                div()
                    .w(px(72.0))
                    .flex_shrink_0()
                    .flex()
                    .justify_end()
                    .text_sm()
                    .child(signed_db(value)),
            )
    };
    row.when(still, |d| d.opacity(0.5))
}

/// The level at and below which the boost is full: one slider of the volume, which takes a marker it comes near.
fn full_below(v: &View, g: &VolumeGroup, still: bool) -> impl IntoElement {
    let s = &v.settings;
    let flat = flat_at_db(s.clone());
    let level = flat - full_at_db(g.clone(), s.clone());
    let value = percent_of(level, s);
    let mark = s
        .markers
        .iter()
        .find(|m| g.full_at_marker.as_ref() == Some(&m.id) && m.db < flat);
    let marks: Vec<(String, f64)> = s
        .markers
        .iter()
        .filter(|m| m.db < flat)
        .map(|m| (m.id.clone(), percent_of(m.db, s)))
        .collect();
    let min = value.floor().min(0.0);
    let max = marks
        .iter()
        .map(|m| m.1.ceil())
        .fold(percent_of(flat - 1.0, s).floor(), f64::max);
    let text = if value.round() < 0.0 {
        format!("−{}%", -value.round())
    } else {
        level_text(level, s)
    };
    let id = g.id.clone();
    let settings = s.clone();
    let track = Track {
        id: format!("dreepy-full-{id}").into(),
        value,
        min,
        max,
        step: 1.0,
        log: false,
        disabled: false,
        set: Rc::new(move |to, by_key, cx| {
            let (lo, hi) = level_range(&settings);
            if let Some(marker) = snap_mark(value, to, &marks, by_key) {
                let Some(at) = settings
                    .markers
                    .iter()
                    .find(|m| m.id == marker)
                    .map(|m| m.db)
                else {
                    return;
                };
                change(cx, &id, |g| {
                    // the distance stays as the fallback
                    g.full_at_db = flat - at;
                    g.full_at_level_db = None;
                    g.full_at_marker = Some(marker);
                });
            } else if (to - value).abs() > 1e-6 {
                let at = round_to(lo + to / 100.0 * (hi - lo), 2);
                change(cx, &id, |g| {
                    g.full_at_marker = None;
                    g.full_at_level_db = Some(at);
                });
            }
        }),
    };
    let readout = div()
        .flex()
        .flex_col()
        .items_end()
        .child(text)
        .children(mark.map(|m| hint(m.name.clone()).text_xs().truncate()));
    amount("Full below", track, readout).when(still, |d| d.opacity(0.5))
}

fn param(g: &VolumeGroup, p: &ParamSpec, still: bool) -> impl IntoElement {
    let value = if p.key == "exponent" {
        g.power
    } else {
        g.params
            .as_ref()
            .and_then(|x| param_field(&mut x.clone(), &p.key).and_then(|f| *f))
            .unwrap_or(p.def)
    };
    let (id, key) = (g.id.clone(), p.key.clone());
    let set: Rc<dyn Fn(f64, &mut App)> = Rc::new(move |to, cx| {
        let to = round_to(to, 4);
        change(cx, &id, |g| {
            if key == "exponent" {
                g.power = to;
            } else {
                let mut params = g.params.clone().unwrap_or_default();
                if let Some(field) = param_field(&mut params, &key) {
                    *field = Some(to);
                }
                g.params = Some(params);
            }
        });
    });
    let name = format!("dreepy-param-{}-{}", g.id, p.key);
    let dragged = set.clone();
    let track = Track {
        id: name.clone().into(),
        value,
        min: p.min,
        max: p.max,
        step: p.step,
        log: p.max > 1.0 && p.min > 0.0 && p.max / p.min >= 10.0,
        disabled: still,
        set: Rc::new(move |to, _, cx| dragged(to, cx)),
    };
    let exact = NumField {
        placeholder: "",
        id: format!("{name}-exact").into(),
        value,
        min: p.min,
        max: p.max,
        step: p.step,
        decimals: 4,
        set,
    };
    amount(
        p.label.clone(),
        track,
        div()
            .w(px(72.0))
            .border_1()
            .border_color(rgba(LINE))
            .rounded(px(8.0))
            .child(exact),
    )
    .when(still, |d| d.opacity(0.5))
}

fn param_field<'a>(params: &'a mut CurveParams, key: &str) -> Option<&'a mut Option<f64>> {
    Some(match key {
        "exponent" => &mut params.exponent,
        "offset" => &mut params.offset,
        "out_offset" => &mut params.out_offset,
        "decay" => &mut params.decay,
        "center" => &mut params.center,
        "gamma" => &mut params.gamma,
        "smooth" => &mut params.smooth,
        "threshold" => &mut params.threshold,
        _ => return None,
    })
}

/// One row per filter, with the names of the columns above.
/// Inside Set by ear, which has the gains itself: each group's switch and filters, without the gains and the curves.
pub fn by_ear(v: &View) -> impl IntoElement {
    let mut all = super::widgets::column();
    for (i, g) in v.settings.groups.iter().enumerate() {
        let id = g.id.clone();
        let color = if g.enabled { series(i) } else { DIM };
        all = all.child(
            div()
                .flex()
                .flex_col()
                .gap(px(10.0))
                .p(px(12.0))
                .w_full()
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(12.0))
                .child(
                    line()
                        .child(
                            div()
                                .w(px(10.0))
                                .h(px(10.0))
                                .rounded(px(5.0))
                                .bg(rgba(color)),
                        )
                        .child(div().flex_1().child(g.name.clone()))
                        .child(switch(
                            format!("dreepy-ear-group-on-{id}"),
                            g.enabled,
                            move |on, cx| change(cx, &id, |g| g.enabled = on),
                        )),
                )
                .child(filters(g, false)),
        );
    }
    all
}

fn filters(g: &VolumeGroup, gains: bool) -> impl IntoElement {
    let columns = move |type_: AnyElement,
                        freq: AnyElement,
                        q: AnyElement,
                        gain: AnyElement,
                        on: AnyElement,
                        gone: AnyElement| {
        let cell = |c: AnyElement| div().flex_1().min_w_0().child(c);
        div()
            .flex()
            .items_center()
            .gap(px(8.0))
            .w_full()
            .child(div().w(px(56.0)).flex_shrink_0().child(type_))
            .child(cell(freq))
            .child(cell(q))
            .children(gains.then(|| cell(gain)))
            .child(div().w(px(32.0)).flex_shrink_0().child(on))
            .child(div().w(px(28.0)).flex_shrink_0().child(gone))
    };
    let empty = || div().into_any_element();
    let name = |t: &'static str| hint(t).text_xs().into_any_element();
    let mut list = div()
        .flex()
        .flex_col()
        .gap(px(6.0))
        .pt(px(14.0))
        .border_t_1()
        .border_color(rgba(LINE))
        .child(columns(
            name("Type"),
            name("Freq (Hz)"),
            name("Q"),
            name("Gain (dB)"),
            empty(),
            empty(),
        ));
    for (i, f) in g.filters.iter().enumerate() {
        let gid = g.id.clone();
        let key = |part: &str| SharedString::from(format!("dreepy-{gid}-{i}-{part}"));
        let set = |apply: fn(&mut dreepy_core::Filter, f64)| -> Rc<dyn Fn(f64, &mut App)> {
            let gid = gid.clone();
            Rc::new(move |to, cx| {
                change(cx, &gid, |g| {
                    if let Some(f) = g.filters.get_mut(i) {
                        apply(f, to);
                    }
                })
            })
        };
        let boxed = |field: NumField| {
            div()
                .w_full()
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(field)
                .into_any_element()
        };
        let ask = {
            let gid = gid.clone();
            let group = g.name.clone();
            Rc::new(move |_: &mut Window, cx: &mut App| {
                let gid = gid.clone();
                confirm(
                    cx,
                    "Remove filter",
                    format!("Remove filter {} from the group \"{group}\"?", i + 1),
                    "Remove",
                    move |_, cx| {
                        change(cx, &gid, |g| {
                            if i < g.filters.len() {
                                g.filters.remove(i);
                            }
                        })
                    },
                );
            })
        };
        let kind_id = gid.clone();
        let kind = TypeMenu {
            id: key("type"),
            kind: f.kind,
            off: !f.enabled,
            remove_label: format!("Remove filter {}", i + 1).into(),
            set: Rc::new(move |kind, cx| {
                change(cx, &kind_id, |g| {
                    if let Some(f) = g.filters.get_mut(i) {
                        f.kind = kind;
                    }
                })
            }),
            remove: ask.clone(),
        };
        let on_id = gid.clone();
        let remove = div()
            .id(key("remove"))
            .h(px(28.0))
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(6.0))
            .cursor_pointer()
            .hover(|d| d.bg(rgba(0x8080_8030)))
            .child(icon(CROSS).size(px(14.0)))
            .on_click(move |_, window, cx| ask(window, cx));
        let row = columns(
            kind.into_any_element(),
            boxed(NumField {
                placeholder: "",
                id: key("freq"),
                value: f.freq,
                min: 10.0,
                max: 22000.0,
                step: 1.0,
                decimals: 0,
                set: set(|f, v| f.freq = v),
            }),
            boxed(NumField {
                placeholder: "",
                id: key("q"),
                value: f.q,
                min: 0.1,
                max: 20.0,
                step: 0.01,
                decimals: 2,
                set: set(|f, v| f.q = v),
            }),
            boxed(NumField {
                placeholder: "",
                id: key("gain"),
                value: f.gain_db,
                min: -MAX_GAIN,
                max: MAX_GAIN,
                step: 0.1,
                decimals: 1,
                set: set(|f, v| f.gain_db = v),
            }),
            switch(key("on"), f.enabled, move |on, cx| {
                change(cx, &on_id, |g| {
                    if let Some(f) = g.filters.get_mut(i) {
                        f.enabled = on;
                    }
                })
            })
            .into_any_element(),
            remove.into_any_element(),
        );
        list = list.child(row.when(!f.enabled, |d| d.text_color(rgba(DIM))));
    }
    if g.filters.len() < MAX_FILTERS {
        let id = g.id.clone();
        list = list.child(line().child(btn(
            SharedString::from(format!("dreepy-add-filter-{id}")),
            "+ Add filter",
            move |_, cx| change(cx, &id, |g| g.filters.push(new_filter())),
        )));
    }
    list
}
