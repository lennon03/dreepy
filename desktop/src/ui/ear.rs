//! "Set by ear" (`web/eq/SetByEar.svelte`, without its graphs): pick a volume, set each group's boost there, plot it, and do
//! the same at other volumes; a curve is fitted through the dots.

use std::{collections::HashMap, rc::Rc};

use dreepy_core::{
    CurveKind, EarResult, EarRow, Settings, boost_curves, ear_groups, ear_rows, flat_at_db,
    sorted_markers, volume_cap_db,
};
use gpui::{
    AnyElement, App, FontWeight, InteractiveElement, IntoElement, MouseButton, ParentElement,
    SharedString, Styled, Window, div, prelude::FluentBuilder, px, rgb, rgba,
};

use crate::{
    dreepy::state::{self, View},
    settings::SettingsGlobal,
    ui::components::{callout::callout, icons::ALERT_CIRCLE, segmented_control::segmented_control},
};

use super::{
    boost_chart::{BoostChart, Curve, EarDot, EarLayer, POINTS, eased, percent_ticks, series},
    compare,
    eq_controls::NumField,
    eq_graph::DIM,
    groups::by_ear,
    level_slider::LevelSlider,
    logic::{
        Draft, MAX_DOTS, Undo, boost_text, chart_range, ear_names, ear_range, grown_range,
        level_range, level_text, marker_bounds, result_label, round_to,
    },
    markers::marks_of,
    preview::frequencies,
    session::session,
    track::Track,
    widgets::{
        LINE, btn, column, confirm, eased as eased_change, edit, group_names, hint, line, pick,
        player_slider, primary, set_player_db, set_player_slider, text, text_field, title, trash,
    },
};

/// The next dot is suggested in a gap wider than this.
const NEXT_GAP_DB: f64 = 10.0;

pub(super) fn card() -> gpui::Div {
    column()
        .p(px(16.0))
        .gap(px(12.0))
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(12.0))
}

/// Leaves the flow, not the draft: nothing of it is heard any more, and the volume is never left louder than it was.
pub fn close(cx: &mut App) {
    compare::end(cx);
    let ear = &mut session(cx).ear;
    ear.bare = false;
    let was_active = std::mem::take(&mut ear.active);
    let start = ear.start_volume.take();
    if !was_active {
        return;
    }
    state::set_boost_override(None);
    if let Some(start) = start
        && player_slider(cx) > start
    {
        set_player_slider(cx, start);
    }
}

fn open(cx: &mut App) {
    let volume = player_slider(cx);
    let ear = &mut session(cx).ear;
    ear.active = true;
    ear.start_volume = Some(volume);
    cx.refresh_windows();
}

pub(super) fn song_label(v: &View) -> String {
    v.song
        .as_ref()
        .and_then(|s| s.path.file_stem())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let ear = &session(cx).ear;
    let (active, draft, comparing) = (ear.active, ear.draft.clone(), ear.comparing);
    let off = !v.settings.volume_eq_enabled;
    if comparing {
        compare::keep_valid(v, cx);
    } else if !active || draft.is_none() || !v.enabled || off {
        state::set_boost_override(None);
    }
    let way = segmented_control::<bool>("dreepy-ear-way")
        .option(false, "Plot")
        .option(true, "Compare")
        .selected(comparing)
        .on_change(|to, _, cx| {
            close(cx);
            session(cx).ear.comparing = *to;
            cx.refresh_windows();
        });
    let mut body = column()
        .child(title("Set by ear"))
        .child(hint(if comparing {
            "Dreepy plays a song at a loud volume, then two versions at a quiet one. Press the one that sounds closer."
        } else {
            "Set the bass and treble that sound right at a few volumes. Dreepy draws the curve through them."
        }))
        .child(div().w(px(180.0)).child(way))
        .when(!v.enabled, |this| {
            this.child(callout("Dreepy is off. Switch it on to use this.").icon(ALERT_CIRCLE))
        })
        .when(off, |this| {
            this.child(
                line()
                    .child(text("Volume boost is off."))
                    .child(btn("dreepy-ear-boost-on", "Switch on", |_, cx| {
                        edit(cx, |s| s.volume_eq_enabled = true)
                    })),
            )
        });
    let ready = v.song.is_some() && v.enabled && !off;
    if comparing {
        let running = compare::running(cx);
        return body
            .child(compare::render(v, window, cx))
            .when(!running, |d| d.child(results(v, window, cx)))
            .into_any_element();
    }
    let mut flowing = false;
    match draft {
        Some(draft) if active && v.enabled && !off => {
            flowing = true;
            body = body.child(flow(v, draft, window, cx));
        }
        Some(draft) => {
            let n = draft.points.len();
            let song = if draft.song.is_empty() {
                String::new()
            } else {
                format!(": {}", draft.song)
            };
            let dots = if n == 1 { "dot" } else { "dots" };
            body = body.child(
                card()
                    .child(text(format!("Unfinished{song}, {n} {dots}")))
                    .child(
                        line()
                            .when(ready, |this| {
                                this.child(primary("dreepy-ear-continue", "Continue", |_, cx| {
                                    open(cx)
                                }))
                            })
                            .child(btn("dreepy-ear-discard", "Start over", |_, cx| {
                                confirm(
                                    cx,
                                    "Start over",
                                    "Throw away the unfinished Set by ear? Its dots are not saved.",
                                    "Start over",
                                    |_, cx| {
                                        close(cx);
                                        session(cx).ear.draft = None;
                                        cx.refresh_windows();
                                    },
                                );
                            })),
                    )
                    .when(v.song.is_none(), |this| {
                        this.child(hint("Play a song first."))
                    }),
            );
        }
        None => {
            body = body.child(if ready {
                line().child(primary("dreepy-ear-start", "Start Set by ear", |_, cx| {
                    let Some(v) = state::view() else {
                        return;
                    };
                    let ear = &mut session(cx).ear;
                    ear.draft = Some(Draft {
                        song: song_label(&v),
                        ..Draft::default()
                    });
                    // the markers are asked for once: they stay
                    ear.marking = v.settings.markers == dreepy_core::defaults::default_markers();
                    open(cx);
                }))
            } else {
                line().child(hint("Play a song first."))
            });
        }
    }
    body.when(!flowing, |d| d.child(results(v, window, cx)))
        .into_any_element()
}

fn set_bare(cx: &mut App, on: bool) {
    if session(cx).ear.bare != on {
        session(cx).ear.bare = on;
        cx.refresh_windows();
    }
}

/// The curve through the dots of each group, else the boost in use: at each of `levels`.
fn curves_at(
    s: &Settings,
    draft: &Draft,
    kind: CurveKind,
    levels: &[f64],
) -> Vec<HashMap<String, f64>> {
    // one fit for all the levels
    let fits: Vec<_> = if draft.points.is_empty() {
        Vec::new()
    } else {
        ear_rows(s.clone(), draft.points.clone(), ear_names(s), kind)
            .into_iter()
            .filter(|row| row.fit.is_some())
            .collect()
    };
    levels
        .iter()
        .map(|&level| {
            let mut at = state::boosts_at(level);
            for row in &fits {
                let v = dreepy_core::ear_fit_at(s.clone(), row.clone(), level);
                at.insert(row.id.clone(), v);
            }
            at
        })
        .collect()
}

/// The level the sliders act at.
fn level_now(v: &View) -> f64 {
    round_to(v.result.level_db, 1)
}

/// The levels the player volume alone reaches now: from almost muted to full, at most the volume limit.
pub(super) fn reach(v: &View) -> (f64, f64) {
    let at0 = v.result.level_db - v.result.cap_cut_db - v.volume_db;
    (at0 - 59.0, at0.min(volume_cap_db(v.settings.clone())))
}

pub(super) fn markers_under(s: &Settings) -> Vec<(SharedString, f64, u32)> {
    marks_of(&s.markers)
        .into_iter()
        .map(|(m, color)| (m.name.into(), m.db, color))
        .collect()
}

fn volume(v: &View, scale: (f64, f64)) -> LevelSlider {
    let s = &v.settings;
    let level = level_now(v);
    LevelSlider {
        id: "dreepy-ear-volume".into(),
        value: level,
        min: scale.0,
        max: scale.1,
        step: 1.0,
        limit: reach(v).1,
        text: level_text(level, s).into(),
        marks: markers_under(s),
        set: Rc::new(|db, cx| {
            session(cx).ear.back = None;
            go(cx, db);
        }),
    }
}

fn flow(v: &View, draft: Draft, window: &mut Window, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let ear = &session(cx).ear;
    let (marking, bare) = (ear.marking, ear.bare);
    let level = level_now(v);
    let groups = ear_groups(s.clone());
    let curve_now = curves_at(s, &draft, ear.kind, &[level])
        .pop()
        .unwrap_or_default();
    let sound = draft.sound_at(level, &groups, |id| {
        curve_now.get(id).copied().unwrap_or(0.0)
    });
    // heard while the flow is open: the sliders, or nothing while "No boost" is held
    state::set_boost_override(Some(if bare {
        groups.iter().map(|id| (id.clone(), 0.0)).collect()
    } else {
        sound.clone()
    }));

    let steps = segmented_control::<bool>("dreepy-ear-steps")
        .option(true, "Markers")
        .option(false, "Map")
        .selected(marking)
        .on_change(|to, _, cx| {
            session(cx).ear.marking = *to;
            cx.refresh_windows();
        });
    let (lo, hi) = chart_range(s);
    let scale = if marking {
        (lo.floor() - 10.0, hi.max(reach(v).1))
    } else {
        (lo, hi)
    };
    let mut body = card()
        .child(volume(v, scale))
        .children(v.song.is_none().then(|| hint("Play a song.")));
    if groups.is_empty() {
        body = body.child(hint(
            "No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.",
        ));
    }
    body = if marking {
        body.child(marker_step(v, level))
    } else {
        body.child(map_step(v, draft, sound, groups, level, window, cx))
    };
    column()
        .child(div().w(px(180.0)).child(steps))
        .child(body)
        .into_any_element()
}

fn stop_button() -> impl IntoElement {
    btn("dreepy-ear-stop", "Stop for now", |_, cx| {
        close(cx);
        cx.refresh_windows();
    })
}

/// The markers, set by moving the volume until it fits each name.
fn marker_step(v: &View, level: f64) -> impl IntoElement {
    let s = &v.settings;
    let sorted = marks_of(&s.markers);
    let top = sorted.last().map(|m| m.0.name.clone()).unwrap_or_default();
    let second = sorted
        .len()
        .checked_sub(2)
        .map(|i| sorted[i].0.name.clone())
        .unwrap_or_default();
    let mut body = column().child(text(
        "For each marker, move the volume until it fits the name, then press Set.",
    ));
    for (m, color) in &sorted {
        let (lo, hi) = marker_bounds(&s.markers, &m.id);
        let why = if level < lo {
            Some(format!("Must be louder than {second}"))
        } else if level > hi {
            Some(format!("Must be quieter than {top}"))
        } else {
            None
        };
        let id = m.id.clone();
        let can = v.song.is_some() && m.db != level;
        let action = match why {
            Some(why) => hint(why).text_xs().into_any_element(),
            None => div()
                .when(!can, |d| d.opacity(0.4))
                .child(btn(
                    SharedString::from(format!("dreepy-ear-set-{id}")),
                    format!("Set to {}", level_text(level, s)),
                    move |_, cx| {
                        if can {
                            edit(cx, |s| {
                                if let Some(m) = s.markers.iter_mut().find(|m| m.id == id) {
                                    m.db = level;
                                }
                            });
                        }
                    },
                ))
                .into_any_element(),
        };
        body = body.child(
            line()
                .flex_nowrap()
                .min_h(px(40.0))
                .child(dot(*color))
                .child(
                    div()
                        .w(px(150.0))
                        .truncate()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(rgba(*color))
                        .child(m.name.clone()),
                )
                .child(div().w(px(60.0)).child(text(level_text(m.db, s))))
                .child(action),
        );
    }
    body.child(
        line()
            .child(primary(
                "dreepy-ear-next",
                "Next: map the sound",
                |_, cx| {
                    session(cx).ear.marking = false;
                    cx.refresh_windows();
                },
            ))
            .child(stop_button()),
    )
}

pub(super) fn dot(color: u32) -> gpui::Div {
    div()
        .w(px(10.0))
        .h(px(10.0))
        .rounded(px(5.0))
        .flex_shrink_0()
        .bg(rgba(color))
}

/// Sets one group's boost at this level.
fn touch(cx: &mut App, level: f64, mut sound: HashMap<String, f64>, group: &str, to: f64) {
    sound.insert(group.to_string(), to);
    if let Some(draft) = &mut session(cx).ear.draft {
        draft.touched = Some((level, sound));
    }
    cx.refresh_windows();
}

#[allow(clippy::too_many_arguments)]
fn map_step(
    v: &View,
    draft: Draft,
    sound: HashMap<String, f64>,
    groups: Vec<String>,
    level: f64,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let s = &v.settings;
    let names = group_names(v);
    let color_of = |id: &str| series(s.groups.iter().position(|g| g.id == id).unwrap_or(0));
    let mut body = column();
    for id in &groups {
        let Some(g) = s.groups.iter().find(|g| &g.id == id) else {
            continue;
        };
        let value = sound.get(id).copied().unwrap_or(0.0);
        let range = ear_range(g);
        let (min, max) = (range.0.min(value), range.1.max(value));
        let heard = sound.clone();
        let group = id.clone();
        let set: Rc<dyn Fn(f64, &mut App)> =
            Rc::new(move |to, cx| touch(cx, level, heard.clone(), &group, round_to(to, 1)));
        let dragged = set.clone();
        body = body.child(
            line()
                .flex_nowrap()
                .child(dot(color_of(id)))
                .child(
                    div()
                        .w(px(96.0))
                        .truncate()
                        .child(text(names.get(id).cloned().unwrap_or_default())),
                )
                .child(
                    div()
                        .relative()
                        .flex_1()
                        .min_w(px(80.0))
                        .child(Track {
                            id: format!("dreepy-ear-{id}").into(),
                            value,
                            min,
                            max,
                            step: 0.1,
                            log: false,
                            disabled: false,
                            set: Rc::new(move |to, _, cx| dragged(to, cx)),
                        })
                        // where 0 dB is
                        .child(
                            div()
                                .absolute()
                                .left(gpui::relative(((0.0 - min) / (max - min)) as f32))
                                .top(px(1.0))
                                .w(px(1.0))
                                .h(px(12.0))
                                .bg(rgba(0xb1b3_b9ff)),
                        ),
                )
                .child(
                    div()
                        .w(px(72.0))
                        .border_1()
                        .border_color(rgba(LINE))
                        .rounded(px(8.0))
                        .child(NumField {
                            placeholder: "",
                            id: format!("dreepy-ear-exact-{id}").into(),
                            value,
                            min: range.0 - 6.0,
                            max: range.1 + 6.0,
                            step: 0.1,
                            decimals: 1,
                            set,
                        }),
                )
                .child(hint("dB")),
        );
    }

    // ----- plotting, listening -----
    let moved = draft.moved(level);
    let here = draft.dot_at(level).is_some();
    let can_plot =
        !(here && !moved) && (here || draft.points.len() < MAX_DOTS) && !groups.is_empty();
    let plot_sound = sound.clone();
    let plot_button = if can_plot {
        primary("dreepy-ear-plot", "Plot values", move |_, cx| {
            plot(cx, level, plot_sound.clone())
        })
    } else {
        btn(
            "dreepy-ear-plot",
            if here { "Plotted" } else { "Plot values" },
            |_, _| {},
        )
    };
    // the loud volume to compare with: the loudest marker but one, as far as the player reaches
    let sorted = marks_of(&s.markers);
    let loud = if sorted.len() > 2 {
        sorted.get(sorted.len() - 2)
    } else {
        sorted.last()
    }
    .map_or(chart_range(s).1, |m| m.0.db)
    .min(reach(v).1);
    let back = session(cx).ear.back;
    let compare = match back {
        Some(back) => Some(btn("dreepy-ear-back", "Turn back down", move |_, cx| {
            session(cx).ear.back = None;
            let now = player_slider(cx);
            set_player_slider(cx, back.min(now));
        })),
        None => (loud - level >= 1.0).then(|| {
            let name = turn(s, level, loud);
            btn("dreepy-ear-loud", name, move |_, cx| {
                session(cx).ear.back = Some(player_slider(cx));
                go(cx, loud);
            })
        }),
    };
    body = body.child(
        line()
            .child(div().when(!can_plot, |d| d.opacity(0.4)).child(plot_button))
            .child(
                div()
                    .id("dreepy-ear-bare-area")
                    .on_mouse_up(MouseButton::Left, |_, _, cx| set_bare(cx, false))
                    .on_mouse_up_out(MouseButton::Left, |_, _, cx| set_bare(cx, false))
                    .child(
                        btn("dreepy-ear-bare", "Hold: no boost", |_, _| {})
                            .on_mouse_down(MouseButton::Left, |_, _, cx| set_bare(cx, true)),
                    ),
            )
            .children(compare),
    );

    // ----- the graph -----
    let response = session(cx).ear.response;
    let graph = segmented_control::<bool>("dreepy-ear-graph")
        .option(false, "Volume change")
        .option(true, "Frequency response")
        .selected(response)
        .on_change(|to, _, cx| {
            session(cx).ear.response = *to;
            cx.refresh_windows();
        });
    // where the second or third dot would help most
    let next = (!draft.points.is_empty() && draft.points.len() <= 2)
        .then(|| {
            let (lo, hi) = chart_range(s);
            let dots: Vec<f64> = draft.points.iter().map(|p| p.level_db).collect();
            let mid = dreepy_core::widest_gap(dots.clone(), lo, hi, NEXT_GAP_DB)?;
            let mark = sorted
                .iter()
                .map(|m| m.0.db)
                .filter(|m| (m - mid).abs() <= 4.0 && dots.iter().all(|l| (l - m).abs() > 3.0))
                .min_by(|a, b| (a - mid).abs().total_cmp(&(b - mid).abs()));
            let l = mark.unwrap_or(mid.round()).min(reach(v).1.floor());
            dots.iter().all(|d| (d - l).abs() > 3.0).then_some(l)
        })
        .flatten();
    let next_button = next.filter(|n| (n - level).abs() >= 1.0).map(|n| {
        line().w_auto().child(hint("Next dot")).child(btn(
            "dreepy-ear-next-dot",
            turn(s, level, n),
            move |_, cx| go(cx, n),
        ))
    });
    body = body.child(
        line()
            .child(div().w(px(300.0)).child(graph))
            .child(div().flex_1())
            .children(next_button),
    );
    let numbers = line()
        .gap(px(16.0))
        .child(
            div()
                .text_size(px(16.0))
                .font_weight(FontWeight::SEMIBOLD)
                .child(format!("Volume now {}", level_text(level, s))),
        )
        .children(groups.iter().map(|id| {
            line()
                .w_auto()
                .gap(px(6.0))
                .child(dot(color_of(id)))
                .child(hint(names.get(id).cloned().unwrap_or_default()))
                .child(text(format!(
                    "{} dB",
                    boost_text(sound.get(id).copied().unwrap_or(0.0))
                )))
        }));
    body = body.child(numbers);
    body = body.child(if response {
        frequencies(v, level, false).into_any_element()
    } else {
        chart(v, &draft, &sound, &groups, level, next, window, cx).into_any_element()
    });

    // ----- the dots -----
    if !draft.points.is_empty() {
        let cell = |t: String| div().w(px(90.0)).flex_shrink_0().child(text(t));
        let mut table = div().flex().flex_col().w_full().child(
            line()
                .flex_nowrap()
                .py(px(4.0))
                .child(div().w(px(130.0)).child(hint("Volume")))
                .children(groups.iter().map(|id| {
                    div()
                        .w(px(90.0))
                        .flex_shrink_0()
                        .child(hint(names.get(id).cloned().unwrap_or_default()))
                })),
        );
        for p in &draft.points {
            let at = p.level_db;
            let here = (level - at).abs() < 0.5;
            let name = level_text(at, s);
            let name = if p.marker.is_some() {
                format!("{} {name}", p.name)
            } else {
                name
            };
            let turn_name = if here {
                "Here"
            } else if at > level {
                "Turn up"
            } else {
                "Turn down"
            };
            table = table.child(
                line()
                    .flex_nowrap()
                    .py(px(4.0))
                    .border_t_1()
                    .border_color(rgba(LINE))
                    .when(here, |d| d.bg(rgba(0x8080_8018)))
                    .child(div().w(px(130.0)).flex_shrink_0().child(text(name)))
                    .children(groups.iter().map(|id| {
                        cell(
                            p.boosts
                                .get(id)
                                .map_or_else(String::new, |b| format!("{} dB", boost_text(*b))),
                        )
                    }))
                    .child(div().flex_1())
                    .child(div().when(here, |d| d.opacity(0.4)).child(btn(
                        SharedString::from(format!("dreepy-ear-go-{at}")),
                        turn_name,
                        move |_, cx| go(cx, at),
                    )))
                    .child(trash(
                        SharedString::from(format!("dreepy-ear-drop-{at}")),
                        move |_, cx| drop_dot(cx, at),
                    )),
            );
        }
        body = body.child(table);
    }

    let open_filters = session(cx).ear.filters;
    body = body.child(line().child(btn(
        "dreepy-ear-filters",
        if open_filters {
            "▾ Filters"
        } else {
            "▸ Filters"
        },
        |_, cx| {
            let ear = &mut session(cx).ear;
            ear.filters = !ear.filters;
            cx.refresh_windows();
        },
    )));
    if open_filters {
        body = body.child(by_ear(v));
    }

    // ----- finishing -----
    let kind = session(cx).ear.kind;
    let count = draft.count(level);
    let missing = if count < 2 {
        Some(if count == 1 {
            "1 more dot".to_string()
        } else {
            "2 dots needed".to_string()
        })
    } else {
        let mut all = draft.clone();
        if moved {
            all.plot(level, sound.clone(), String::new(), None);
        }
        let sendable = ear_rows(s.clone(), all.points, ear_names(s), kind)
            .iter()
            .any(|r| r.sendable);
        (!sendable).then(|| {
            format!(
                "A dot below {} is needed",
                level_text(flat_at_db(s.clone()), s)
            )
        })
    };
    let ready = missing.is_none();
    let use_sound = sound.clone();
    body.child(
        line()
            .child(if ready {
                primary("dreepy-ear-use", "Use this sound", move |_, cx| {
                    finish(cx, level, use_sound.clone())
                })
            } else {
                btn("dreepy-ear-use", "Use this sound", |_, _| {})
            })
            .child(stop_button())
            .children(missing.map(hint)),
    )
}

fn turn(s: &Settings, from: f64, to: f64) -> String {
    if to > from {
        format!("Turn up to {}", level_text(to, s))
    } else {
        format!("Turn down to {}", level_text(to, s))
    }
}

fn drop_dot(cx: &mut App, at: f64) {
    if let Some(draft) = &mut session(cx).ear.draft {
        draft.points.retain(|p| p.level_db != at);
    }
    cx.refresh_windows();
}

/// The plot by volume with the dots: they can be dragged up and down and removed.
#[allow(clippy::too_many_arguments)]
fn chart(
    v: &View,
    draft: &Draft,
    sound: &HashMap<String, f64>,
    groups: &[String],
    level: f64,
    next: Option<f64>,
    window: &mut Window,
    cx: &mut App,
) -> BoostChart {
    let s = &v.settings;
    let wanted = grown_range(
        chart_range(s),
        std::iter::once(level).chain(draft.points.iter().map(|p| p.level_db)),
    );
    let still = reduced_motion(cx);
    let range = eased("dreepy-ear-range", wanted, still, window, cx);
    let levels: Vec<f64> = (0..POINTS)
        .map(|i| range.0 + (range.1 - range.0) * i as f64 / (POINTS - 1) as f64)
        .collect();
    let kind = session(cx).ear.kind;
    let at = curves_at(s, draft, kind, &levels);
    let next_at = next.map(|n| (n, curves_at(s, draft, kind, &[n]).pop().unwrap_or_default()));
    let tuned: Vec<(usize, &dreepy_core::VolumeGroup)> = s
        .groups
        .iter()
        .enumerate()
        .filter(|(_, g)| groups.contains(&g.id))
        .collect();
    let curves = tuned
        .iter()
        .map(|(i, g)| Curve {
            name: g.name.clone().into(),
            color: series(*i),
            ys: at
                .iter()
                .map(|m| m.get(&g.id).copied().unwrap_or(0.0))
                .collect(),
            now: sound.get(&g.id).copied().unwrap_or(0.0),
        })
        .collect();
    let mut plotted = Vec::new();
    let mut open = Vec::new();
    let mut ahead = Vec::new();
    for (i, g) in &tuned {
        plotted.extend(draft.points.iter().filter_map(|p| {
            p.boosts.get(&g.id).map(|b| EarDot {
                group: g.id.clone(),
                color: series(*i),
                level: p.level_db,
                boost: *b,
            })
        }));
        if let Some((l, boosts)) = &draft.touched
            && let Some(b) = boosts.get(&g.id)
        {
            open.push((series(*i), *l, *b));
        }
        if let Some((l, boosts)) = &next_at
            && let Some(b) = boosts.get(&g.id)
        {
            ahead.push((series(*i), *l, *b));
        }
    }
    BoostChart {
        id: "dreepy-ear-chart",
        names: Vec::new(),
        ear: Some(EarLayer {
            plotted,
            open,
            next: ahead,
            faint: draft.points.is_empty(),
            fixed: false,
            drag: Rc::new(|at, group, to, cx| {
                if let Some(draft) = &mut session(cx).ear.draft {
                    if let Some(p) = draft.points.iter_mut().find(|p| p.level_db == at) {
                        p.boosts.insert(group.to_string(), to);
                    }
                    if draft.touched.as_ref().is_some_and(|t| t.0 == at) {
                        draft.touched = None;
                    }
                }
                cx.refresh_windows();
            }),
            remove: Rc::new(|at, cx| drop_dot(cx, at)),
        }),
        range,
        curves,
        level,
        marks: marks_in(s, range),
        ticks: percent_ticks(range, level_range(s)),
        rings: Vec::new(),
        fits: Vec::new(),
        level_names: levels.iter().map(|&l| level_text(l, s)).collect(),
        off: false,
        held: false,
        height: 260.0,
    }
}

pub(super) fn marks_in(s: &Settings, range: (f64, f64)) -> Vec<f64> {
    s.markers
        .iter()
        .map(|m| m.db)
        .filter(|db| *db >= range.0 && *db <= range.1)
        .collect()
}

pub(super) fn reduced_motion(cx: &App) -> bool {
    cx.global::<SettingsGlobal>()
        .model
        .read(cx)
        .interface
        .reduced_motion
}

/// Moves the player volume (never the computer's) so that the level at the ear is `db`, as far as it goes.
pub(super) fn go(cx: &mut App, db: f64) {
    let Some(v) = state::view() else {
        return;
    };
    let at0 = v.result.level_db - v.result.cap_cut_db - v.volume_db;
    set_player_db(
        cx,
        (db.min(volume_cap_db(v.settings)) - at0).clamp(-60.0, 0.0),
    );
}

fn plot(cx: &mut App, level: f64, sound: HashMap<String, f64>) {
    let Some(v) = state::view() else {
        return;
    };
    let marker = sorted_markers(v.settings.markers.clone())
        .into_iter()
        .find(|m| (m.db - level).abs() < 0.5);
    let name = marker
        .as_ref()
        .map_or_else(|| level_text(level, &v.settings), |m| m.name.clone());
    if let Some(draft) = &mut session(cx).ear.draft {
        draft.plot(level, sound, name, marker.map(|m| m.id));
    }
    cx.refresh_windows();
}

/// Saves the dots, puts the curve through them in the profile and closes the flow. Undo is on the result then.
fn finish(cx: &mut App, level: f64, sound: HashMap<String, f64>) {
    let Some(v) = state::view() else {
        return;
    };
    if session(cx)
        .ear
        .draft
        .as_ref()
        .is_some_and(|d| d.moved(level))
    {
        plot(cx, level, sound); // what is heard now is part of it
    }
    let Some(draft) = session(cx).ear.draft.clone() else {
        return;
    };
    if draft.points.len() < 2 {
        return;
    }
    let old = draft
        .editing
        .as_ref()
        .and_then(|id| v.settings.ear_results.iter().find(|r| &r.id == id));
    let mut names = old.map(|r| r.names.clone()).unwrap_or_default();
    names.extend(ear_names(&v.settings));
    let result = EarResult {
        id: old.map_or_else(|| state::new_id("e"), |r| r.id.clone()),
        name: old.and_then(|r| r.name.clone()),
        at: chrono::Utc::now().timestamp_millis() as f64,
        song: draft.song,
        names,
        points: draft.points,
    };
    close(cx);
    session(cx).ear.draft = None;
    session(cx).ear.shown = Some(result.id.clone());
    edit(cx, |s| {
        *s = dreepy_core::keep_ear_result(s.clone(), result.clone())
    });
    apply(cx, result);
}

/// Puts a result in the groups of the active profile.
pub(super) fn apply(cx: &mut App, result: EarResult) {
    let Some(before) = state::view().map(|v| v.settings) else {
        return;
    };
    let kind = session(cx).ear.kind;
    let id = result.id.clone();
    eased_change(cx, |cx| {
        let new = state::new_id("p");
        session(cx).shares.clear();
        edit(cx, |s| {
            *s = dreepy_core::apply_ear_result(s.clone(), result, kind, new)
        });
    });
    if let Some(after) = state::view().map(|v| v.settings) {
        session(cx).ear.undo = Some((id, Undo { before, after }));
    }
    cx.refresh_windows();
}

// ----- the saved results -----

/// What the fit of a row is, in words.
fn fit_words(s: &Settings, kind: CurveKind, row: &EarRow) -> String {
    let Some(fit) = &row.fit else {
        return "No curve: the quietest volume is not below full".into();
    };
    let mut parts = vec![format!(
        "{} dB at {}",
        boost_text(fit.gain_db),
        level_text(flat_at_db(s.clone()) - fit.span_db, s)
    )];
    if let Some(info) = boost_curves().into_iter().find(|c| c.kind == kind) {
        for p in info.params {
            let value = fit.params.as_ref().map(|x| match p.key.as_str() {
                "exponent" => fit.power.or(x.exponent),
                "offset" => x.offset,
                "out_offset" => x.out_offset,
                "decay" => x.decay,
                "center" => x.center,
                "gamma" => x.gamma,
                "smooth" => x.smooth,
                _ => x.threshold,
            });
            parts.push(match value {
                Some(v) => format!("{} {:.2}", p.label, v.unwrap_or(p.def)),
                None => format!("{} as it is", p.label),
            });
        }
    }
    if !fit.exact {
        parts.push(format!("up to {:.1} dB off the dots", fit.miss_db));
    }
    parts.join(", ")
}

fn results(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    if s.ear_results.is_empty() {
        return column().into_any_element();
    }
    let ear = &session(cx).ear;
    let shown = ear
        .shown
        .as_ref()
        .and_then(|id| s.ear_results.iter().find(|r| &r.id == id))
        .unwrap_or(&s.ear_results[0])
        .clone();
    let (renaming, details, kind) = (ear.renaming, ear.details, ear.kind);
    let id = shown.id.clone();
    let label = result_label(&shown);

    let picker = pick(
        "dreepy-results",
        id.clone(),
        s.ear_results
            .iter()
            .map(|r| (r.id.clone(), SharedString::from(result_label(r)))),
        |to, cx| {
            let ear = &mut session(cx).ear;
            ear.shown = Some(to.clone());
            ear.renaming = false;
            cx.refresh_windows();
        },
    )
    .full_width();
    let copy = shown.clone();
    let remove_id = id.clone();
    let remove_label = label.clone();
    let actions = line()
        .child(div().flex_1().min_w(px(240.0)).child(picker))
        .child(btn("dreepy-result-rename", "Rename", |_, cx| {
            session(cx).ear.renaming = true;
            cx.refresh_windows();
        }))
        .when(s.ear_results.len() < 30, |d| {
            d.child(btn("dreepy-result-copy", "Duplicate", move |_, cx| {
                let mut new = copy.clone();
                new.id = state::new_id("e");
                new.name = Some(
                    format!("{} copy", result_label(&copy))
                        .chars()
                        .take(100)
                        .collect(),
                );
                new.at = chrono::Utc::now().timestamp_millis() as f64;
                session(cx).ear.shown = Some(new.id.clone());
                edit(cx, |s| {
                    s.ear_results.insert(0, new);
                });
            }))
        })
        .child(trash("dreepy-result-remove", move |_, cx| {
            let id = remove_id.clone();
            confirm(
                cx,
                "Delete result",
                format!("Delete \"{remove_label}\"? The sound in use stays."),
                "Delete",
                move |_, cx| {
                    session(cx).ear.shown = None;
                    edit(cx, |s| s.ear_results.retain(|r| r.id != id));
                },
            );
        }));

    let used = dreepy_core::ear_result_in_use(s.clone(), shown.clone(), kind);
    let undo = session(cx)
        .ear
        .undo
        .as_ref()
        .is_some_and(|(of, u)| of == &id && u.possible(s));
    let date = chrono::DateTime::from_timestamp_millis(shown.at as i64)
        .map(|d| {
            d.with_timezone(&chrono::Local)
                .format("%-d %b %Y %H:%M")
                .to_string()
        })
        .unwrap_or_default();
    let (apply_r, edit_r) = (shown.clone(), shown.clone());
    let top = line()
        .child(
            div()
                .flex_1()
                .min_w(px(200.0))
                .child(
                    div().font_weight(FontWeight::SEMIBOLD).truncate().child(
                        shown
                            .name
                            .clone()
                            .filter(|n| !n.is_empty())
                            .unwrap_or_else(|| shown.song.clone()),
                    ),
                )
                .child(hint(date).text_xs()),
        )
        .child(if used {
            div().text_color(rgb(0x63c58d)).child(text("✓ In use"))
        } else {
            div().child(primary(
                "dreepy-result-use",
                "Use this sound",
                move |_, cx| {
                    close(cx);
                    apply(cx, apply_r.clone());
                },
            ))
        })
        .when(undo, |d| {
            d.child(btn("dreepy-result-undo", "Undo", |_, cx| {
                let Some((_, undo)) = session(cx).ear.undo.take() else {
                    return;
                };
                eased_change(cx, |cx| edit(cx, |s| *s = undo.apply(s)));
            }))
        })
        .child(btn("dreepy-result-edit", "Edit", move |_, cx| {
            close(cx);
            let ear = &mut session(cx).ear;
            ear.marking = false;
            ear.draft = Some(Draft {
                editing: Some(edit_r.id.clone()),
                song: edit_r.song.clone(),
                points: edit_r.points.clone(),
                touched: None,
            });
            if state::view().is_some_and(|v| v.song.is_some() && v.enabled) {
                open(cx);
            }
            cx.refresh_windows();
        }));

    let mut body = card().child(top);
    if renaming {
        let id = id.clone();
        let field = text_field(
            format!("dreepy-result-name-{id}"),
            shown.name.as_deref().unwrap_or(""),
            window,
            cx,
            move |new, cx| {
                session(cx).ear.renaming = false;
                let new: String = new.chars().take(100).collect();
                edit(cx, |s| {
                    if let Some(r) = s.ear_results.iter_mut().find(|r| r.id == id) {
                        r.name = (!new.is_empty()).then_some(new);
                    }
                });
            },
        );
        body = body.child(
            line()
                .child(div().w(px(280.0)).child(field))
                .child(hint("Enter saves")),
        );
    }

    // the dots of the result and the curve through them
    let rows = ear_rows(s.clone(), shown.points.clone(), shown.names.clone(), kind);
    let (lo, hi) = chart_range(s);
    let range = grown_range((lo, hi), shown.points.iter().map(|p| p.level_db));
    let levels: Vec<f64> = (0..POINTS)
        .map(|i| range.0 + (range.1 - range.0) * i as f64 / (POINTS - 1) as f64)
        .collect();
    let level = level_now(v);
    let index = |id: &str| s.groups.iter().position(|g| g.id == id);
    let curves: Vec<Curve> = rows
        .iter()
        .filter_map(|row| {
            let i = index(&row.id)?;
            row.fit.as_ref()?;
            let at = |l: f64| dreepy_core::ear_fit_at(s.clone(), row.clone(), l);
            Some(Curve {
                name: row.name.clone().into(),
                color: series(i),
                ys: levels.iter().map(|&l| at(l)).collect(),
                now: at(level),
            })
        })
        .collect();
    let plotted = rows
        .iter()
        .filter_map(|row| index(&row.id).map(|i| (i, row)))
        .flat_map(|(i, row)| {
            shown
                .points
                .iter()
                .zip(&row.boosts)
                .map(move |(p, b)| EarDot {
                    group: row.id.clone(),
                    color: series(i),
                    level: p.level_db,
                    boost: *b,
                })
        })
        .collect();
    body = body.child(
        line()
            .gap(px(16.0))
            .child(
                div()
                    .text_size(px(16.0))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(format!("Volume now {}", level_text(level, s))),
            )
            .children(curves.iter().map(|c| {
                line()
                    .w_auto()
                    .gap(px(6.0))
                    .child(dot(c.color))
                    .child(hint(c.name.clone()))
                    .child(text(format!("{} dB", boost_text(c.now))))
            })),
    );
    body = body.child(BoostChart {
        id: "dreepy-card-chart",
        names: marks_of(&s.markers)
            .into_iter()
            .map(|(m, _)| (m.name, m.db))
            .filter(|m| m.1 >= range.0 && m.1 <= range.1)
            .collect(),
        ear: Some(EarLayer {
            plotted,
            open: Vec::new(),
            next: Vec::new(),
            faint: false,
            fixed: true,
            drag: Rc::new(|_, _, _, _| {}),
            remove: Rc::new(|_, _| {}),
        }),
        range,
        curves,
        level,
        marks: marks_in(s, range),
        ticks: percent_ticks(range, level_range(s)),
        rings: Vec::new(),
        fits: Vec::new(),
        level_names: levels.iter().map(|&l| level_text(l, s)).collect(),
        off: false,
        held: false,
        height: 240.0,
    });

    let cell = |t: String| div().w(px(96.0)).flex_shrink_0().child(text(t));
    let mut table =
        column()
            .gap(px(4.0))
            .child(line().flex_nowrap().child(div().w(px(120.0))).children(
                shown.points.iter().map(|p| {
                    let at = level_text(p.level_db, s);
                    let name = if p.marker.is_some() {
                        format!("{} {at}", p.name)
                    } else {
                        at
                    };
                    div()
                        .w(px(96.0))
                        .flex_shrink_0()
                        .child(hint(name).text_xs())
                }),
            ));
    for row in &rows {
        let color = index(&row.id).map_or(DIM, series);
        table = table.child(
            line()
                .flex_nowrap()
                .child(
                    line()
                        .w(px(120.0))
                        .flex_shrink_0()
                        .child(dot(color))
                        .child(text(row.name.clone())),
                )
                .children(
                    row.boosts
                        .iter()
                        .map(|b| cell(format!("{} dB", boost_text(*b)))),
                ),
        );
    }
    body = body.child(table);
    body = body.child(line().child(btn(
        "dreepy-result-curve",
        if details { "▾ Curve" } else { "▸ Curve" },
        |_, cx| {
            let ear = &mut session(cx).ear;
            ear.details = !ear.details;
            cx.refresh_windows();
        },
    )));
    if details {
        let kinds = pick(
            "dreepy-ear-kind",
            kind,
            boost_curves()
                .into_iter()
                .map(|c| (c.kind, SharedString::from(c.label))),
            |to, cx| {
                session(cx).ear.kind = *to;
                cx.refresh_windows();
            },
        );
        body = body.child(
            line().items_start().child(kinds).child(
                column().flex_1().min_w(px(240.0)).gap(px(2.0)).children(
                    rows.iter()
                        .map(|row| hint(format!("{}: {}", row.name, fit_words(s, kind, row)))),
                ),
            ),
        );
    }
    column().child(actions).child(body).into_any_element()
}
