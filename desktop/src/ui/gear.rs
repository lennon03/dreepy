//! "Headphones": what they are, how loud they can play, the volume limit and preamp, and the volume markers.

use dreepy_core::{
    GearKind, Marker, MaxFrom, defaults::default_markers, flat_at_db, gear_name, max_from_specs,
    sorted_markers,
};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, SharedString, Styled, Window, div,
    prelude::FluentBuilder, px,
};

use crate::{
    dreepy::state::{self, View},
    ui::components::{callout::callout, icons::ALERT_CIRCLE, segmented_control::segmented_control},
};

use super::{
    logic::{
        MAX_MARKERS, add_marker, level_range, level_text, marker_bounds, remove_marker, round_to,
        signed_db,
    },
    widgets::{
        btn, card, column, confirm, edit, edit_value, fold_cap, hint, line, log_slider, pick, row,
        slider, text, text_field, title, trash,
    },
};

#[derive(Clone, Copy, PartialEq)]
enum From {
    Specs,
    Db,
    Unknown,
}

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    column()
        .child(headphones(v))
        .child(why(v))
        .child(limit(v))
        .child(markers(v, window, cx))
        .into_any_element()
}

fn headphones(v: &View) -> impl IntoElement {
    let g = v.settings.gear.clone();
    let name = gear_name(g.kind);
    let kind = pick(
        "dreepy-gear-kind",
        g.kind,
        [
            (GearKind::Iem, "IEM".into()),
            (GearKind::Headphones, "Headphones".into()),
            (GearKind::Speakers, "Speakers".into()),
        ],
        |to, cx| {
            let to = *to;
            edit(cx, |s| s.gear.kind = to);
        },
    )
    .full_width();

    let from = if g.estimated {
        From::Unknown
    } else if g.max_from == MaxFrom::Specs {
        From::Specs
    } else {
        From::Db
    };
    let sensitivity = g.sensitivity_db.unwrap_or(112.0);
    let vrms = g.amp_vrms.unwrap_or(1.0);
    let choice = segmented_control::<From>("dreepy-max-from")
        .option(From::Specs, "Specs")
        .option(From::Db, "dB")
        .option(From::Unknown, "Don't know")
        .selected(from)
        .on_change(move |to, _, cx| {
            // what the limit cuts now goes into the volume first, so nothing jumps louder
            fold_cap(cx);
            match to {
                From::Unknown => edit_value(cx, |mut s| {
                    s.gear.exact_later = false;
                    dreepy_core::set_estimated(s, true)
                }),
                _ => {
                    let max_from = if *to == From::Specs {
                        MaxFrom::Specs
                    } else {
                        MaxFrom::Db
                    };
                    edit_value(cx, |s| {
                        let mut s = if s.gear.estimated {
                            dreepy_core::set_estimated(s, false)
                        } else {
                            s
                        };
                        s.gear.max_from = max_from;
                        if max_from == MaxFrom::Specs {
                            s.gear.sensitivity_db = Some(sensitivity);
                            s.gear.amp_vrms = Some(vrms);
                            s.gear.starting_gain_db = max_from_specs(sensitivity, vrms);
                        }
                        s
                    });
                }
            }
        });

    let set_specs = |sensitivity: f64, vrms: f64, cx: &mut App| {
        fold_cap(cx);
        edit(cx, |s| {
            s.gear.sensitivity_db = Some(sensitivity);
            s.gear.amp_vrms = Some(vrms);
            s.gear.starting_gain_db = max_from_specs(sensitivity, vrms);
        });
    };

    let mut body = card()
        .child(title("Headphones"))
        .child(row("Type", kind))
        .child(row("Max volume", choice));
    match from {
        From::Unknown => {
            body = body.child(hint("Not exact: 90 dB at your volume limit is assumed. The markers are then how it sounds to you, not measured levels.",
            ));
        }
        From::Specs => {
            body = body
                .child(row(
                    format!("{name} sensitivity"),
                    slider(
                        "dreepy-sensitivity",
                        sensitivity,
                        (60.0, 160.0),
                        1,
                        |v| format!("{v:.1} dB/Vrms"),
                        move |to, cx| set_specs(to, vrms, cx),
                    ),
                ))
                .child(row(
                    "Amp output",
                    log_slider(
                        "dreepy-vrms",
                        vrms,
                        (0.05, 50.0),
                        2,
                        |v| format!("{v:.2} Vrms"),
                        move |to, cx| set_specs(sensitivity, to, cx),
                    ),
                ))
                .child(text(format!(
                    "Max volume {:.1} dB (sensitivity + 20 log10 of the amp's Vrms at full volume)",
                    g.starting_gain_db
                )));
        }
        From::Db => {
            body = body
                .child(row(
                    "Loudest it plays",
                    slider(
                        "dreepy-max-db",
                        g.starting_gain_db,
                        (60.0, 180.0),
                        1,
                        |v| format!("{v:.1} dB"),
                        |to, cx| {
                            fold_cap(cx);
                            edit(cx, |s| s.gear.starting_gain_db = to);
                        },
                    ),
                ))
                .child(hint("dB SPL, the most the gear can reach at full volume."));
        }
    }
    if from != From::Unknown {
        body = body.child(
            callout("Keep the computer's volume at 100 %. Dreepy does not read it, and these values count from there.")
                .icon(ALERT_CIRCLE),
        );
    }
    body
}

fn why(v: &View) -> impl IntoElement {
    let mut body = card().child(title("Why this loud"));
    for r in &v.result.rows {
        body = body.child(
            line()
                .flex_nowrap()
                .child(div().flex_1().child(text(r.label.clone())))
                .child(text(signed_db(r.db))),
        );
    }
    body.child(
        line()
            .flex_nowrap()
            .child(div().flex_1().child(text("Level at your ear")))
            .child(text(format!("{:.1} dB", v.result.level_db))),
    )
}

fn limit(v: &View) -> impl IntoElement {
    let s = &v.settings;
    card()
        .child(title("Limit and preamp"))
        .child(row(
            "Volume limit",
            slider(
                "dreepy-limit",
                s.volume_warn_percent,
                (1.0, 100.0),
                0,
                |v| format!("{v:.0} %"),
                |to, cx| edit(cx, |s| s.volume_warn_percent = to),
            ),
        ))
        .child(hint("Louder than this, the sound is cut. 100 %: no limit."))
        .child(row(
            "Preamp",
            slider(
                "dreepy-preamp",
                s.preamp_db,
                (-30.0, 6.0),
                1,
                signed_db,
                |to, cx| {
                    fold_cap(cx);
                    edit(cx, |s| s.preamp_db = to);
                },
            ),
        ))
        .child(hint("Turns all sound up or down."))
}

fn markers(v: &View, window: &mut Window, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let flat = flat_at_db(s.clone());
    let level = round_to(v.result.level_db, 1);
    let mut body = card()
        .child(title("Volume markers"))
        .child(hint("Quiet, normal and loud, as you hear them. The quietest is 0 %, the one that sets flat is 100 %."));

    // flat: a marker, or a level of its own
    let marker = s
        .gear
        .flat_at_marker
        .clone()
        .filter(|m| s.markers.iter().any(|x| &x.id == m));
    let mut options: Vec<(Option<String>, SharedString)> = vec![(None, "A level".into())];
    options.extend(
        s.markers
            .iter()
            .map(|m| (Some(m.id.clone()), format!("Marker: {}", m.name).into())),
    );
    body = body.child(row(
        "No boost from",
        pick("dreepy-flat", marker.clone(), options, move |to, cx| {
            let to = to.clone();
            edit(cx, |s| {
                if to.is_none() {
                    s.gear.flat_at_db = round_to(flat, 1);
                }
                s.gear.flat_at_marker = to;
            });
        })
        .full_width(),
    ));
    if marker.is_none() {
        body = body.child(row(
            "Flat at",
            slider(
                "dreepy-flat-db",
                flat,
                (20.0_f64.min(flat), 130.0_f64.max(flat)),
                1,
                |v| format!("{v:.1} dB"),
                |to, cx| edit(cx, |s| s.gear.flat_at_db = to),
            ),
        ));
    }

    let settings = s.clone();
    for m in sorted_markers(s.markers.clone()) {
        body = body.child(marker_row(v, &m, &settings, level, window, cx));
    }

    let (lo, hi) = level_range(s);
    body.child(
        line()
            .when(s.markers.len() < MAX_MARKERS, |this| {
                this.child(btn("dreepy-add-marker", "Add marker", |_, cx| {
                    let id = state::new_id("m");
                    edit(cx, |s| add_marker(&mut s.markers, id));
                }))
            })
            .child(btn("dreepy-default-markers", "Default markers", |_, cx| {
                confirm(
                    cx,
                    "Default markers",
                    "Replace your markers with the defaults?",
                    "Replace",
                    |_, cx| {
                        edit(cx, |s| {
                            let ids: Vec<String> = s.markers.iter().map(|m| m.id.clone()).collect();
                            let keep = default_markers();
                            for id in ids {
                                if !keep.iter().any(|m| m.id == id) {
                                    remove_marker(s, &id);
                                }
                            }
                            s.markers = keep;
                        });
                    },
                );
            })),
    )
    .child(row(
        "Below quietest",
        slider(
            "dreepy-low-margin",
            s.low_margin_db,
            (0.0, 40.0),
            0,
            |v| format!("{v:.0} dB"),
            |to, cx| edit(cx, |s| s.low_margin_db = to),
        ),
    ))
    .child(hint(format!(
            "How far below the quietest marker the Magic finder and Set by ear go. Percentages run from {lo:.0} to {hi:.0} dB."
        ),
    ))
}

fn marker_row(
    v: &View,
    m: &Marker,
    s: &dreepy_core::Settings,
    level: f64,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let id = m.id.clone();
    let (lo, hi) = marker_bounds(&s.markers, &id);
    let name = {
        let id = id.clone();
        text_field(
            format!("dreepy-marker-name-{}-{}", s.profile_id, m.id),
            &m.name,
            window,
            cx,
            move |new, cx| {
                if !new.is_empty() {
                    edit(cx, |s| {
                        if let Some(m) = s.markers.iter_mut().find(|m| m.id == id) {
                            m.name = new.into();
                        }
                    });
                }
            },
        )
    };
    let settings = s.clone();
    let set_id = id.clone();
    let db = slider(
        format!("dreepy-marker-{}", m.id),
        m.db,
        (lo.min(m.db), hi.max(m.db)),
        0,
        move |db| format!("{db:.0} dB · {}", level_text(db, &settings)),
        move |to, cx| {
            edit(cx, |s| {
                if let Some(m) = s.markers.iter_mut().find(|m| m.id == set_id) {
                    m.db = to;
                }
            })
        },
    );
    let can_set = v.song.is_some() && level >= lo && level <= hi;
    let now_id = id.clone();
    let remove_name = m.name.clone();
    line()
        .flex_nowrap()
        .items_end()
        .child(div().w(px(170.0)).flex_shrink_0().child(name))
        .child(div().flex_1().min_w_0().child(db))
        .child(
            // nothing to mark in silence, or where the marker may not go
            div()
                .flex_shrink_0()
                .when(!can_set, |this| this.opacity(0.4))
                .child(btn(
                    SharedString::from(format!("dreepy-marker-now-{id}")),
                    "Set to level now",
                    move |_, cx| {
                        if can_set {
                            edit(cx, |s| {
                                if let Some(m) = s.markers.iter_mut().find(|m| m.id == now_id) {
                                    m.db = level;
                                }
                            });
                        }
                    },
                )),
        )
        .child(trash(
            SharedString::from(format!("dreepy-marker-remove-{id}")),
            move |_, cx| {
                let id = id.clone();
                confirm(
                    cx,
                    "Remove marker",
                    format!("Remove the marker \"{remove_name}\"?"),
                    "Remove",
                    move |_, cx| edit(cx, |s| remove_marker(s, &id)),
                );
            },
        ))
}
