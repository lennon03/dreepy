//! "Headphones" (`web/eq/Loudness.svelte`, `LoudWhy.svelte`, `Gear.svelte`): why it is this loud, what the headphones
//! are and how loud they can play, the volume limit and preamp, and the volume markers.

use std::rc::Rc;

use dreepy_core::{
    GearKind, MaxFrom, builtin_curves, flat_at_db, gear_name, loud_path, max_from_specs,
    unread_system_db,
};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, SharedString, Styled, div, prelude::FluentBuilder,
    px, rgb, rgba,
};

use crate::{
    dreepy::state::View,
    ui::components::{callout::callout, icons::ALERT_CIRCLE, segmented_control::segmented_control},
};

use super::{
    eq_controls::NumField,
    logic::round_to,
    markers,
    widgets::{LINE, column, edit, edit_value, fold_cap, hint, line, pick, text, title},
};

#[derive(Clone, Copy, PartialEq)]
enum From {
    Specs,
    Db,
    Unknown,
}

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    column()
        .child(title("Why this loud"))
        .child(why(v))
        .child(title("Headphones"))
        .child(headphones(v))
        .child(title("Limit and preamp"))
        .child(limit(v))
        .child(markers::render(v, cx))
        .into_any_element()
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

/// A row of the card: what it is and a line about it, the control at the right.
fn set_row(
    name: impl Into<SharedString>,
    sub: impl Into<SharedString>,
    control: impl IntoElement,
) -> gpui::Div {
    let sub: SharedString = sub.into();
    div()
        .flex()
        .items_center()
        .gap(px(12.0))
        .px(px(16.0))
        .py(px(12.0))
        .border_b_1()
        .border_color(rgba(LINE))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(text(name))
                .when(!sub.is_empty(), |d| d.child(hint(sub).text_xs())),
        )
        .child(control)
}

fn number(
    id: &'static str,
    value: f64,
    (min, max): (f64, f64),
    step: f64,
    unit: &'static str,
    set: impl Fn(f64, &mut App) + 'static,
) -> impl IntoElement {
    let decimals = if step < 0.1 {
        2
    } else if step < 1.0 {
        1
    } else {
        0
    };
    line()
        .w_auto()
        .child(
            div()
                .w(px(80.0))
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(NumField {
                    placeholder: "",
                    id: id.into(),
                    value,
                    min,
                    max,
                    step,
                    decimals,
                    set: Rc::new(set),
                }),
        )
        .child(div().w(px(56.0)).child(hint(unit)))
}

/// Each step from the song to the ear, against the level where the boost ends. The numbers add up to "You hear".
fn why(v: &View) -> impl IntoElement {
    if v.song.is_none() {
        return card().p(px(16.0)).child(hint("Play a song to see why."));
    }
    let s = &v.settings;
    let path = loud_path(
        s.clone(),
        v.result.clone(),
        Some(unread_system_db(s.clone())),
    );
    const LO: f64 = -30.0;
    const HI: f64 = 20.0;
    let x = |v: f64| ((v.clamp(LO, HI) - LO) / (HI - LO)) as f32;
    let shown = |v: f64| {
        if v.abs() < 0.05 {
            "0 dB".to_string()
        } else {
            format!("{}{:.1} dB", if v > 0.0 { "+" } else { "−" }, v.abs())
        }
    };
    let lane = move |bar: Option<(f64, f64)>, mark: f64| {
        div()
            .relative()
            .flex_1()
            .h(px(18.0))
            // the line where the boost ends
            .child(
                div()
                    .absolute()
                    .left(gpui::relative(x(0.0)))
                    .top(px(0.0))
                    .w(px(1.0))
                    .h_full()
                    .bg(rgba(0x8080_8060)),
            )
            .children(bar.map(|(a, b)| {
                div()
                    .absolute()
                    .left(gpui::relative(x(a.min(b))))
                    .w(gpui::relative((x(b) - x(a)).abs()))
                    .top(px(6.0))
                    .h(px(6.0))
                    .rounded(px(3.0))
                    .bg(rgb(0x3766ad))
            }))
            .child(
                div()
                    .absolute()
                    .left(gpui::relative(x(mark)))
                    .top(px(3.0))
                    .w(px(2.0))
                    .h(px(12.0))
                    .bg(rgb(0xf1f2f4)),
            )
    };
    let row = |name: SharedString, lane: gpui::Div, value: String| {
        div()
            .flex()
            .items_center()
            .gap(px(12.0))
            .child(div().w(px(130.0)).flex_shrink_0().child(text(name)))
            .child(lane)
            .child(
                div()
                    .w(px(72.0))
                    .flex_shrink_0()
                    .flex()
                    .justify_end()
                    .child(text(value)),
            )
    };
    let mut body = card()
        .p(px(16.0))
        .gap(px(6.0))
        .child(hint("The line: no boost from here up"));
    for p in &path.steps {
        let name = match p.id.as_str() {
            "song" => "The song",
            "even" => "Evened out",
            "loud" => "Preamp",
            "system" => "Computer volume",
            "volume" => "Volume",
            "limit" => "Volume limit",
            _ => "Song's limit",
        };
        let bar = (p.id != "song").then_some((p.from, p.to));
        body = body.child(row(name.into(), lane(bar, p.to), shown(p.db)));
    }
    body.child(row(
        "You hear".into(),
        lane(None, path.heard),
        shown(path.heard),
    ))
}

fn headphones(v: &View) -> impl IntoElement {
    let g = v.settings.gear.clone();
    let name = gear_name(g.kind);
    let kind = segmented_control::<GearKind>("dreepy-gear-kind")
        .option(GearKind::Iem, "IEM")
        .option(GearKind::Headphones, "Headphones")
        .option(GearKind::Speakers, "Speakers")
        .selected(g.kind)
        .on_change(|to, _, cx| {
            let to = *to;
            edit(cx, |s| s.gear.kind = to);
        });
    let curves = builtin_curves();
    let choose = |id: &'static str, kind: &'static str, now: &str, target: bool| {
        let mut options: Vec<(String, SharedString)> = curves
            .iter()
            .filter(|c| c.kind == kind)
            .map(|c| (c.id.clone(), c.name.clone().into()))
            .collect();
        if !options.iter().any(|o| o.0 == now) {
            options.push((now.to_string(), now.to_string().into()));
        }
        div().w(px(300.0)).child(
            pick(id, now.to_string(), options, move |to: &String, cx| {
                let to = to.clone();
                edit(cx, |s| {
                    if target {
                        s.gear.target_curve_id = to;
                    } else {
                        s.gear.iem_curve_id = to;
                    }
                });
            })
            .full_width(),
        )
    };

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
                            s.gear.starting_gain_db =
                                round_to(max_from_specs(sensitivity, vrms), 2);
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
            s.gear.starting_gain_db = round_to(max_from_specs(sensitivity, vrms), 2);
        });
    };

    let mut body = card()
        .child(set_row("Type", "", div().w(px(300.0)).child(kind)))
        .child(set_row(
            name.clone(),
            "",
            choose("dreepy-gear-curve", "iem", &g.iem_curve_id, false),
        ))
        .child(set_row(
            "Target",
            "",
            choose("dreepy-target-curve", "target", &g.target_curve_id, true),
        ))
        .child(set_row(
            "Max volume",
            "The loudest your gear can play",
            div().w(px(300.0)).child(choice),
        ));
    match from {
        From::Unknown => {
            body = body.child(set_row(
                "Not exact",
                "90 dB at your volume limit is assumed",
                div(),
            ));
        }
        From::Specs => {
            body = body
                .child(set_row(
                    format!("{name} sensitivity"),
                    "dB/Vrms, from the spec sheet (Kasier: 121).",
                    number(
                        "dreepy-sensitivity",
                        sensitivity,
                        (0.0, 200.0),
                        0.5,
                        "",
                        move |to, cx| set_specs(to, vrms, cx),
                    ),
                ))
                .child(set_row(
                    "Amp output",
                    "Vrms at full volume (Dawn Pro 2, 4.4 mm: 4.1). Max volume = sensitivity + 20 log10(Vrms).",
                    number("dreepy-vrms", vrms, (0.01, 100.0), 0.01, "", move |to, cx| {
                        set_specs(sensitivity, to, cx)
                    }),
                ))
                .child(set_row(
                    "Max volume",
                    "",
                    text(format!("{} dB", round_to(g.starting_gain_db, 1))),
                ));
        }
        From::Db => {
            body = body.child(set_row(
                "Max volume",
                "dB SPL, the most the gear can reach at full volume.",
                number(
                    "dreepy-max-db",
                    g.starting_gain_db,
                    (0.0, 300.0),
                    0.5,
                    "dB",
                    |to, cx| {
                        fold_cap(cx);
                        edit(cx, |s| s.gear.starting_gain_db = to);
                    },
                ),
            ));
        }
    }
    body.when(from != From::Unknown, |d| {
        d.child(
            callout("Keep the computer's volume at 100 %. Dreepy does not read it, and these values count from there.")
                .icon(ALERT_CIRCLE),
        )
    })
}

fn limit(v: &View) -> impl IntoElement {
    let s = &v.settings;
    let flat = flat_at_db(s.clone());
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
    let from = pick("dreepy-flat", marker.clone(), options, move |to, cx| {
        let to = to.clone();
        edit(cx, |s| {
            if to.is_none() {
                s.gear.flat_at_db = round_to(flat, 1);
            }
            s.gear.flat_at_marker = to;
        });
    })
    .full_width();
    card()
        .child(set_row(
            "Volume limit",
            "Louder than this, the sound is cut",
            number(
                "dreepy-limit",
                s.volume_warn_percent,
                (1.0, 100.0),
                1.0,
                "%",
                |to, cx| edit(cx, |s| s.volume_warn_percent = to),
            ),
        ))
        .child(set_row(
            "Preamp",
            "Turns all sound up or down",
            number(
                "dreepy-preamp",
                s.preamp_db,
                (-30.0, 6.0),
                0.5,
                "dB",
                |to, cx| {
                    fold_cap(cx);
                    edit(cx, |s| s.preamp_db = to);
                },
            ),
        ))
        .child(set_row(
            "No boost from",
            "At this level and above nothing is boosted",
            div().w(px(300.0)).child(from),
        ))
        .children(marker.is_none().then(|| {
            set_row(
                "Flat at",
                "",
                number(
                    "dreepy-flat-db",
                    flat,
                    (-100.0, 300.0),
                    0.5,
                    "dB",
                    |to, cx| edit(cx, |s| s.gear.flat_at_db = to),
                ),
            )
        }))
}
