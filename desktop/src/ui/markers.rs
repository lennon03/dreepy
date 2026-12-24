//! The volume markers (`web/eq/Markers.svelte`): their names in their colors, their places in % or dB, and measuring one
//! with the volume.

use std::rc::Rc;

use dreepy_core::{Marker, Settings, db_to_pos, defaults::default_markers, sorted_markers};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, ParentElement, SharedString,
    StatefulInteractiveElement, Styled, div, prelude::FluentBuilder, px, rgba,
};

use crate::{
    dreepy::state::{self, View},
    ui::components::tooltip::build_tooltip,
};

use super::{
    eq_controls::{NameField, NumField},
    level_slider::LevelSlider,
    logic::{
        MAX_MARKERS, add_marker, level_range, level_text, marker_bounds, percent_of, remove_marker,
        round_to,
    },
    session::session,
    widgets::{
        LINE, btn, confirm, edit, hint, line, player_slider, primary, set_player_db,
        set_player_slider, text, trash,
    },
};

/// A measurement starts this quiet at the most.
const START_DB: f64 = -50.0;
/// The loudest marker's color; the others, quietest first, cycle through the rest.
const LOUDEST: u32 = 0xb977_7aff;
const OTHERS: [u32; 5] = [
    0x6f93_a8ff,
    0x7fa5_8cff,
    0xbfa2_6fff,
    0x8a8f_b5ff,
    0xb08f_a8ff,
];

/// Markers quietest first, each with its color.
pub fn marks_of(markers: &[Marker]) -> Vec<(Marker, u32)> {
    let sorted = sorted_markers(markers.to_vec());
    let n = sorted.len();
    sorted
        .into_iter()
        .enumerate()
        .map(|(i, m)| {
            let color = if i + 1 == n { LOUDEST } else { OTHERS[i % 5] };
            (m, color)
        })
        .collect()
}

fn start(cx: &mut App, id: String) {
    let before = player_slider(cx);
    session(cx).measuring = Some((id, before));
    state::set_no_cap(true);
    // never starts louder than it was
    if let Some(v) = state::view() {
        set_player_db(cx, v.volume_db.min(START_DB));
    }
    cx.refresh_windows();
}

/// Ends a measurement: the volume is as it was before.
pub fn stop(cx: &mut App) {
    let Some((_, before)) = session(cx).measuring.take() else {
        return;
    };
    state::set_no_cap(false);
    set_player_slider(cx, before);
}

fn set_marker(cx: &mut App, id: &str, db: f64) {
    edit(cx, |s| {
        if let Some(m) = s.markers.iter_mut().find(|m| m.id == id) {
            m.db = db;
        }
    });
}

fn card() -> gpui::Div {
    div()
        .flex()
        .flex_col()
        .w_full()
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(12.0))
}

fn set_row() -> gpui::Div {
    line()
        .px(px(16.0))
        .py(px(12.0))
        .border_b_1()
        .border_color(rgba(LINE))
}

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    let measuring = session(cx).measuring.clone();
    let body = match measuring.and_then(|(id, _)| v.settings.markers.iter().find(|m| m.id == id)) {
        Some(m) => measure(v, m),
        None => list(v, cx),
    };
    super::widgets::column()
        .child(super::widgets::title("Volume markers"))
        .child(hint("Quiet, normal and loud, as you hear them."))
        .child(body)
        .into_any_element()
}

/// A gap between two levels, in percent of the marker range; rounded up when it is a minimum to reach.
fn gap(s: &Settings, db: f64, up: bool) -> String {
    let (lo, hi) = level_range(s);
    let p = db.abs() / (hi - lo) * 100.0;
    let p = if up { (p - 1e-9).ceil() } else { p.round() };
    format!("{p}%")
}

fn measure(v: &View, mark: &Marker) -> AnyElement {
    let s = &v.settings;
    let (lo, hi) = marker_bounds(&s.markers, &mark.id);
    let sorted = sorted_markers(s.markers.clone());
    let is_top = sorted.last().is_some_and(|m| m.id == mark.id);
    let help = if is_top {
        "Raise it slowly to the loudest you still enjoy, not the loudest possible.".to_string()
    } else if mark.id == "zero" {
        "Turn it down to where you can only just hear it.".into()
    } else {
        format!("Set the volume to where you want \"{}\".", mark.name)
    };
    let level = v.result.level_db;
    let sounding = v.song.is_some();
    let volume = v.volume_db.round();
    let shown = if v.volume_db <= -60.0 {
        "Muted".to_string()
    } else {
        format!(
            "{}%",
            (db_to_pos(v.volume_db, -60.0, 0.0) * 100.0)
                .round()
                .max(1.0)
        )
    };
    let can = sounding && v.volume_db > -60.0 && level >= lo && level <= hi;
    let id = mark.id.clone();
    let take = format!("This is {}", mark.name);
    let take = if can {
        primary("dreepy-measure-take", take, move |_, cx| {
            if let Some(v) = state::view() {
                set_marker(cx, &id, v.result.level_db.round().clamp(lo, hi));
                stop(cx);
            }
        })
    } else {
        btn("dreepy-measure-take", take, |_, _| {})
    };
    card()
        .p(px(16.0))
        .gap(px(10.0))
        .child(text(format!("{}. {help}", mark.name)))
        .child(LevelSlider {
            id: "dreepy-measure-volume".into(),
            value: volume,
            min: -60.0,
            max: 0.0,
            step: 1.0,
            limit: 0.0,
            text: shown.into(),
            marks: Vec::new(),
            set: Rc::new(set_player_db_boxed),
        })
        .children((sounding && level < lo).then(|| {
            text(format!(
                "Raise it {} more: {}.",
                gap(s, lo - level, false),
                if is_top {
                    "the loudest marker has to stay above the other markers"
                } else {
                    "a marker cannot go any lower"
                }
            ))
        }))
        .children((sounding && level > hi).then(|| {
            text(format!(
                "Lower it {}: {}.",
                gap(s, level - hi, false),
                if is_top {
                    "a marker cannot go any higher"
                } else {
                    "it has to be below the loudest marker"
                }
            ))
        }))
        .children((!sounding).then(|| text("Play a song first.")))
        .child(
            line()
                .child(div().when(!can, |d| d.opacity(0.4)).child(take))
                .child(btn("dreepy-measure-cancel", "Cancel", |_, cx| {
                    stop(cx);
                    cx.refresh_windows();
                })),
        )
        .into_any_element()
}

fn set_player_db_boxed(db: f64, cx: &mut App) {
    set_player_db(cx, db);
}

fn list(v: &View, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let in_db = session(cx).markers_in_db;
    let sorted = marks_of(&s.markers);
    let flat_marker = s.gear.flat_at_marker.clone();
    let mut body = card();
    for (i, (m, color)) in sorted.iter().enumerate() {
        let (lo, hi) = marker_bounds(&s.markers, &m.id);
        let id = m.id.clone();
        // the quietest (0 %) and the one that sets flat (the top) are fixed in %: they are measured
        let fixed = if i == 0 {
            Some("The quietest marker is 0%. Press Measure to change it.")
        } else if flat_marker.as_ref() == Some(&m.id) {
            Some("This marker sets the top of the scale. Press Measure to change it.")
        } else {
            None
        };
        let field = |value: f64, min: f64, max: f64, set: Rc<dyn Fn(f64, &mut App)>| {
            div()
                .w(px(72.0))
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(NumField {
                    placeholder: "",
                    id: format!("dreepy-marker-{}-{}", m.id, in_db).into(),
                    value,
                    min,
                    max,
                    step: 1.0,
                    decimals: 0,
                    set,
                })
                .into_any_element()
        };
        let place: AnyElement = if in_db {
            let id = id.clone();
            field(
                m.db.round(),
                lo,
                hi,
                Rc::new(move |to, cx| set_marker(cx, &id, to.round())),
            )
        } else if let Some(why) = fixed {
            div()
                .id(SharedString::from(format!("dreepy-marker-fixed-{}", m.id)))
                .min_w(px(48.0))
                .flex()
                .justify_end()
                .text_sm()
                .child(level_text(m.db, s))
                .tooltip(build_tooltip(why))
                .into_any_element()
        } else {
            let id = id.clone();
            let (low, high) = level_range(s);
            field(
                percent_of(m.db, s).round(),
                percent_of(lo, s).ceil(),
                percent_of(hi, s).floor(),
                // stored to 0.1 dB, within what this marker may be
                Rc::new(move |to, cx| {
                    let db = round_to(low + to / 100.0 * (high - low), 1).clamp(lo, hi);
                    set_marker(cx, &id, db);
                }),
            )
        };
        let name = NameField {
            id: format!("dreepy-marker-name-{}-{}", s.profile_id, m.id).into(),
            value: m.name.clone().into(),
            boxed: true,
            color: Some(*color),
            set: Rc::new({
                let id = id.clone();
                move |new, cx| {
                    let new: String = new.chars().take(40).collect();
                    edit(cx, |s| {
                        if let Some(m) = s.markers.iter_mut().find(|m| m.id == id) {
                            m.name = new;
                        }
                    });
                }
            }),
        };
        let (measure_id, remove_id, remove_name) = (id.clone(), id.clone(), m.name.clone());
        body = body.child(
            set_row()
                .flex_nowrap()
                .child(
                    div()
                        .w(px(10.0))
                        .h(px(10.0))
                        .rounded(px(5.0))
                        .flex_shrink_0()
                        .bg(rgba(*color)),
                )
                .child(div().w(px(192.0)).child(name))
                .child(div().flex_1())
                .child(place)
                .child(hint(if in_db {
                    "dB"
                } else if fixed.is_some() {
                    ""
                } else {
                    "%"
                }))
                .child(btn(
                    SharedString::from(format!("dreepy-marker-measure-{id}")),
                    "Measure",
                    move |_, cx| start(cx, measure_id.clone()),
                ))
                .child(trash(
                    SharedString::from(format!("dreepy-marker-remove-{id}")),
                    move |_, cx| {
                        let id = remove_id.clone();
                        confirm(
                            cx,
                            "Remove marker",
                            format!("Remove the marker \"{remove_name}\"?"),
                            "Remove",
                            move |_, cx| edit(cx, |s| remove_marker(s, &id)),
                        );
                    },
                )),
        );
    }

    let buttons = set_row()
        .when(s.markers.len() < MAX_MARKERS, |d| {
            d.child(primary("dreepy-add-marker", "+ Add marker", |_, cx| {
                let id = state::new_id("m");
                edit(cx, |s| add_marker(&mut s.markers, id));
            }))
        })
        .child(btn("dreepy-default-markers", "Defaults", |_, cx| {
            confirm(
                cx,
                "Default markers",
                "Replace your markers with the defaults?",
                "Replace",
                |_, cx| {
                    edit(cx, |s| {
                        let keep = default_markers();
                        let gone: Vec<String> = s
                            .markers
                            .iter()
                            .filter(|m| !keep.iter().any(|k| k.id == m.id))
                            .map(|m| m.id.clone())
                            .collect();
                        for id in gone {
                            remove_marker(s, &id);
                        }
                        s.markers = keep;
                    });
                },
            );
        }))
        .child(btn(
            "dreepy-marker-unit",
            if in_db { "Edit in %" } else { "Edit in dB" },
            |_, cx| {
                let s = session(cx);
                s.markers_in_db = !s.markers_in_db;
                cx.refresh_windows();
            },
        ));

    // how far the graphs start below the quietest marker
    let (lo, hi) = level_range(s);
    let span = hi - lo;
    let margin = if in_db {
        (s.low_margin_db, 40.0, 1.0)
    } else {
        (
            (s.low_margin_db / span * 100.0).round(),
            (40.0 / span * 100.0).floor(),
            span / 100.0,
        )
    };
    let below = line()
        .px(px(16.0))
        .py(px(12.0))
        .child(text("Graphs start below the quietest marker by"))
        .child(
            div()
                .w(px(72.0))
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(NumField {
                    placeholder: "",
                    id: format!("dreepy-low-margin-{in_db}").into(),
                    value: margin.0,
                    min: 0.0,
                    max: margin.1,
                    step: 1.0,
                    decimals: 0,
                    set: Rc::new(move |to, cx| {
                        let db = round_to(to * margin.2, 1).clamp(0.0, 40.0);
                        edit(cx, |s| s.low_margin_db = db);
                    }),
                }),
        )
        .child(hint(if in_db { "dB" } else { "%" }));
    body.child(buttons).child(below).into_any_element()
}
