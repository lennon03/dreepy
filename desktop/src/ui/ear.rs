//! "Set by ear" (`web/eq/SetByEar.svelte`, without its graphs): pick a volume, set each group's boost there, plot it, and do
//! the same at other volumes; a curve is fitted through the dots.

use std::collections::HashMap;

use dreepy_core::{
    CurveKind, EarResult, Settings, boost_curves, ear_groups, ear_rows, flat_at_db, sorted_markers,
    volume_cap_db,
};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, MouseButton, ParentElement, SharedString,
    Styled, div, prelude::FluentBuilder, px,
};

use crate::{
    dreepy::state::{self, View},
    ui::components::{callout::callout, icons::ALERT_CIRCLE},
};

use super::{
    logic::{
        Draft, MAX_DOTS, Undo, ear_names, ear_range, level_text, low_db, result_label, round_to,
        signed_db,
    },
    session::session,
    widgets::{
        btn, card, column, confirm, eased, edit, group_names, hint, line, pick, player_slider,
        primary, row, set_player_db, set_player_slider, slider, text, title, trash,
    },
};

/// Leaves the flow, not the draft: nothing of it is heard any more, and the volume is never left louder than it was.
pub fn close(cx: &mut App) {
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

fn song_label(v: &View) -> String {
    v.song
        .as_ref()
        .and_then(|s| s.path.file_stem())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// The dots made so far with the curve fitted through them.
fn curve_at(s: &Settings, draft: &Draft, kind: CurveKind, level: f64) -> HashMap<String, f64> {
    let mut at = state::boosts_at(level);
    if !draft.points.is_empty() {
        for row in ear_rows(s.clone(), draft.points.clone(), ear_names(s), kind) {
            if row.fit.is_some() {
                let id = row.id.clone();
                at.insert(id, dreepy_core::ear_fit_at(s.clone(), row, level));
            }
        }
    }
    at
}

/// What the page needs of the draft together with the state.
struct Flow {
    view: View,
    draft: Draft,
    kind: CurveKind,
}

impl Flow {
    /// The boosts heard at `level`.
    fn sound_at(&self, level: f64) -> HashMap<String, f64> {
        let curve = curve_at(&self.view.settings, &self.draft, self.kind, level);
        self.draft
            .sound_at(level, &ear_groups(self.view.settings.clone()), |id| {
                curve.get(id).copied().unwrap_or(0.0)
            })
    }
}

/// The level the sliders act at.
fn level_now(v: &View) -> f64 {
    round_to(v.result.level_db, 1)
}

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    let ear = &session(cx).ear;
    let (active, draft) = (ear.active, ear.draft.clone());
    let off = !v.settings.volume_eq_enabled;
    if !active || draft.is_none() || !v.enabled || off {
        state::set_boost_override(None);
    }
    let mut body = column()
        .child(title("Set by ear"))
        .child(hint("Set the bass and treble that sound right at a few volumes. Dreepy draws the curve through them.",
        ))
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

    match draft {
        Some(draft) if active && v.enabled && !off => body = body.child(flow(v, draft, cx)),
        Some(draft) => {
            let n = draft.points.len();
            let ready = v.song.is_some() && v.enabled && !off;
            body = body.child(
                card()
                    .child(text(format!(
                        "Unfinished{}, {n} {}",
                        if draft.song.is_empty() {
                            String::new()
                        } else {
                            format!(": {}", draft.song)
                        },
                        if n == 1 { "dot" } else { "dots" }
                    )))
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
            body = body.child(if v.song.is_some() && v.enabled && !off {
                line().child(primary("dreepy-ear-start", "Start Set by ear", |_, cx| {
                    let Some(v) = state::view() else {
                        return;
                    };
                    session(cx).ear.draft = Some(Draft {
                        song: song_label(&v),
                        ..Draft::default()
                    });
                    open(cx);
                }))
            } else {
                line().child(hint("Play a song first."))
            });
        }
    }
    body.child(results(v, cx)).into_any_element()
}

fn flow(v: &View, draft: Draft, cx: &mut App) -> impl IntoElement {
    let kind = session(cx).ear.kind;
    let bare = session(cx).ear.bare;
    let flow = Flow {
        view: v.clone(),
        draft: draft.clone(),
        kind,
    };
    let s = &v.settings;
    let level = level_now(v);
    let groups = ear_groups(s.clone());
    let sound = flow.sound_at(level);
    // heard while the flow is open: the sliders, or nothing while "No boost" is held
    state::set_boost_override(Some(if bare {
        groups.iter().map(|id| (id.clone(), 0.0)).collect()
    } else {
        sound.clone()
    }));
    let names = group_names(v);

    // the player volume reaches from almost muted to full, at most the volume limit
    let at0 = v.result.level_db - v.result.cap_cut_db - v.volume_db;
    let reach = (at0 - 59.0, at0.min(volume_cap_db(s.clone())));
    let scale = (
        (low_db(s).floor() - 10.0).max(reach.0).min(reach.1 - 1.0),
        reach.1,
    );
    let settings = s.clone();
    let volume = slider(
        "dreepy-ear-volume",
        level,
        scale,
        1,
        move |db| format!("{} · {db:.1} dB", level_text(db, &settings)),
        |db, cx| go(cx, db),
    );

    let mut body = card().child(row("Volume", volume));
    if v.song.is_none() {
        body = body.child(hint("Play a song."));
    }
    let markers: Vec<_> = sorted_markers(s.markers.clone())
        .into_iter()
        .filter(|m| m.db >= scale.0 && m.db <= scale.1 + 0.05)
        .collect();
    if !markers.is_empty() {
        body = body.child(markers.into_iter().fold(line(), |this, m| {
            let db = m.db;
            this.child(btn(
                SharedString::from(format!("dreepy-ear-marker-{}", m.id)),
                format!("{} {}", m.name, level_text(db, s)),
                move |_, cx| go(cx, db),
            ))
        }));
    }

    if groups.is_empty() {
        body = body.child(hint("No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.",
        ));
    }
    for id in &groups {
        let Some(g) = s.groups.iter().find(|g| &g.id == id) else {
            continue;
        };
        let value = sound.get(id).copied().unwrap_or(0.0);
        let range = ear_range(g);
        let range = (range.0.min(value), range.1.max(value));
        let group = id.clone();
        let heard = sound.clone();
        body = body.child(row(
            names.get(id).cloned().unwrap_or_default(),
            slider(
                format!("dreepy-ear-{id}"),
                value,
                range,
                1,
                signed_db,
                move |to, cx| {
                    let mut boosts = heard.clone();
                    boosts.insert(group.clone(), to);
                    if let Some(draft) = &mut session(cx).ear.draft {
                        draft.touched = Some((level, boosts));
                    }
                    cx.refresh_windows();
                },
            ),
        ));
    }

    let moved = draft.moved(level);
    let dot = draft.dot_at(level).is_some();
    let can_plot = !(dot && !moved) && (dot || draft.points.len() < MAX_DOTS) && !groups.is_empty();
    let plot_sound = sound.clone();
    body = body.child(
        line()
            .child(if can_plot {
                primary("dreepy-ear-plot", "Plot values", move |_, cx| {
                    plot(cx, level, plot_sound.clone())
                })
            } else {
                btn(
                    "dreepy-ear-plot",
                    if dot { "Plotted" } else { "Plot values" },
                    |_, _| {},
                )
            })
            .child(
                div()
                    .id("dreepy-ear-bare-area")
                    .on_mouse_up(MouseButton::Left, |_, _, cx| set_bare(cx, false))
                    .on_mouse_up_out(MouseButton::Left, |_, _, cx| set_bare(cx, false))
                    .child(
                        btn("dreepy-ear-bare", "Hold: no boost", |_, _| {})
                            .on_mouse_down(MouseButton::Left, |_, _, cx| set_bare(cx, true)),
                    ),
            ),
    );

    // the dots
    for p in &draft.points {
        let at = p.level_db;
        let here = (level - at).abs() < 0.5;
        let values = groups
            .iter()
            .filter_map(|id| {
                p.boosts.get(id).map(|b| {
                    format!(
                        "{} {}",
                        names.get(id).cloned().unwrap_or_default(),
                        signed_db(*b)
                    )
                })
            })
            .collect::<Vec<_>>()
            .join(" · ");
        body = body.child(
            line()
                .flex_nowrap()
                .child(div().w(px(130.0)).flex_shrink_0().child(text(format!(
                    "{} {}",
                    if p.marker.is_some() {
                        p.name.clone()
                    } else {
                        String::new()
                    },
                    level_text(at, s)
                ))))
                .child(div().flex_1().min_w_0().child(text(values)))
                .child(if here {
                    btn(
                        SharedString::from(format!("dreepy-ear-go-{at}")),
                        "Here",
                        |_, _| {},
                    )
                } else {
                    btn(
                        SharedString::from(format!("dreepy-ear-go-{at}")),
                        "Go to",
                        move |_, cx| go(cx, at),
                    )
                })
                .child(trash(
                    SharedString::from(format!("dreepy-ear-drop-{at}")),
                    move |_, cx| {
                        if let Some(draft) = &mut session(cx).ear.draft {
                            draft.points.retain(|p| p.level_db != at);
                        }
                        cx.refresh_windows();
                    },
                )),
        );
    }

    // finishing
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
    )
    .full_width();
    body = body.child(row("Curve to fit", kinds));
    let use_sound = sound.clone();
    let ready = missing.is_none();
    body.child(
        line()
            .when(ready, |this| {
                this.child(primary("dreepy-ear-use", "Use this sound", move |_, cx| {
                    finish(cx, level, use_sound.clone())
                }))
            })
            .child(btn("dreepy-ear-stop", "Stop for now", |_, cx| {
                close(cx);
                cx.refresh_windows();
            }))
            .children(missing.map(hint)),
    )
}

fn set_bare(cx: &mut App, on: bool) {
    if session(cx).ear.bare != on {
        session(cx).ear.bare = on;
        cx.refresh_windows();
    }
}

/// Moves the player volume (never the computer's) so that the level at the ear is `db`, as far as it goes.
fn go(cx: &mut App, db: f64) {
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
    edit(cx, |s| {
        *s = dreepy_core::keep_ear_result(s.clone(), result.clone())
    });
    apply(cx, result);
}

/// Puts a result in the groups of the active profile.
fn apply(cx: &mut App, result: EarResult) {
    let Some(before) = state::view().map(|v| v.settings) else {
        return;
    };
    let kind = session(cx).ear.kind;
    let id = result.id.clone();
    eased(cx, |cx| {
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

fn results(v: &View, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let mut body = column().child(title("Saved results"));
    if s.ear_results.is_empty() {
        return body.child(hint("No results yet."));
    }
    let kind = session(cx).ear.kind;
    for r in &s.ear_results {
        let used = dreepy_core::ear_result_in_use(s.clone(), r.clone(), kind);
        let undo = session(cx)
            .ear
            .undo
            .as_ref()
            .filter(|(id, u)| id == &r.id && u.possible(s))
            .is_some();
        let id = r.id.clone();
        let points = r
            .points
            .iter()
            .map(|p| {
                let mut groups: Vec<_> = p.boosts.iter().collect();
                groups.sort_by_key(|(id, _)| s.groups.iter().position(|g| &g.id == *id));
                let values = groups
                    .into_iter()
                    .map(|(id, b)| format!("{} {}", r.names.get(id).unwrap_or(id), signed_db(*b)))
                    .collect::<Vec<_>>()
                    .join(" · ");
                format!("{}: {values}", level_text(p.level_db, s))
            })
            .collect::<Vec<_>>();
        let (apply_r, edit_r) = (r.clone(), r.clone());
        let label = result_label(r);
        let remove_label = label.clone();
        let mut card = card()
            .child(text(label))
            .children(points.into_iter().map(hint));
        card = card.child(
            line()
                .child(if used {
                    text("In use")
                } else {
                    div().child(primary(
                        SharedString::from(format!("dreepy-result-use-{id}")),
                        "Use this sound",
                        move |_, cx| {
                            close(cx);
                            apply(cx, apply_r.clone());
                        },
                    ))
                })
                .when(undo, |this| {
                    this.child(btn(
                        SharedString::from(format!("dreepy-result-undo-{id}")),
                        "Undo",
                        |_, cx| {
                            let Some((_, undo)) = session(cx).ear.undo.take() else {
                                return;
                            };
                            eased(cx, |cx| edit(cx, |s| *s = undo.apply(s)));
                        },
                    ))
                })
                .child(btn(
                    SharedString::from(format!("dreepy-result-edit-{id}")),
                    "Edit",
                    move |_, cx| {
                        close(cx);
                        session(cx).ear.draft = Some(Draft {
                            editing: Some(edit_r.id.clone()),
                            song: edit_r.song.clone(),
                            points: edit_r.points.clone(),
                            touched: None,
                        });
                        if state::view().is_some_and(|v| v.song.is_some() && v.enabled) {
                            open(cx);
                        }
                        cx.refresh_windows();
                    },
                ))
                .child(trash(
                    SharedString::from(format!("dreepy-result-remove-{id}")),
                    move |_, cx| {
                        let id = id.clone();
                        confirm(
                            cx,
                            "Delete result",
                            format!("Delete \"{remove_label}\"? The sound in use stays."),
                            "Delete",
                            move |_, cx| edit(cx, |s| s.ear_results.retain(|r| r.id != id)),
                        );
                    },
                )),
        );
        body = body.child(card);
    }
    body
}
