//! "Equalizer" (`web/eq/Peq.svelte`): the fixed filters laid out like a hardware PEQ, over the frequency response, with
//! undo, redo and the Equalizer APO text format in and out.

use std::{path::PathBuf, rc::Rc, time::Duration};

use dreepy_core::{
    Filter, builtin_curves, combined_response_db, format_peq, gear_name, interpolate_curve,
    log_freqs, parse_peq, target_shift,
};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, ParentElement, PathPromptOptions,
    SharedString, StatefulInteractiveElement, Styled, Window, div, prelude::FluentBuilder, px,
    rgba,
};

use crate::{
    dreepy::state::{self, View},
    ui::components::icons::{CIRCLE_PLUS, icon},
};

use super::{
    eq_controls::{Fader, NumField, TypeMenu, switch},
    eq_graph::{AREA, DIM, FreqGraph, Line, WARN},
    logic::EqSnapshot,
    session::session,
    sound::{self, MAX_FILTERS},
    widgets::{LINE, btn, card, column, confirm, edit, fold_cap, hint, line, message, title},
};

const RATE: f64 = 48_000.0;
/// The graphs draw the curves level with this: 60 dB at 500 Hz.
const NORM_DB: f64 = 60.0;
const NORM_HZ: f64 = 500.0;
const MAX_GAIN: f64 = 20.0;

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    watch_history(v, cx);
    let s = &v.settings;
    let header = line()
        .child(div().flex_1().child(title("Equalizer")))
        .child(switch("dreepy-eq-on", s.fixed_enabled, |on, cx| {
            eq_edit(cx, |s| s.fixed_enabled = on)
        }));

    let body = card()
        .child(header)
        .child(rule())
        .child(graph(v))
        .child(rule())
        .child(toolbar(v, cx))
        .child(rule())
        .child(bands(v))
        .children(session(cx).message.clone().map(hint));

    column()
        .child(sound::profiles(v, false, window, cx))
        .child(body)
        .into_any_element()
}

fn rule() -> impl IntoElement {
    div().h(px(1.0)).w_full().bg(rgba(LINE))
}

/// A change made on this page: the undo history goes on when the built-in profile moves to one of its own.
fn eq_edit(cx: &mut App, change: impl FnOnce(&mut dreepy_core::Settings)) {
    let before = state::view().map(|v| v.settings.profile_id);
    edit(cx, change);
    let after = state::view().map(|v| v.settings.profile_id);
    if before != after
        && before == session(cx).history.profile
        && let Some(after) = after
    {
        session(cx).history.profile = Some(after);
    }
}

// ---------- the graph ----------

fn graph(v: &View) -> FreqGraph {
    let s = &v.settings;
    let freqs = log_freqs(300, 20.0, 20000.0);
    let curves = builtin_curves();
    let points = |id: &str| curves.iter().find(|c| c.id == id).map(|c| c.points.clone());
    let iem = points(&s.gear.iem_curve_id);
    let target = points(&s.gear.target_curve_id);

    let mut heard: Vec<Filter> = v.result.fixed.clone();
    heard.extend(
        v.result
            .groups
            .iter()
            .flat_map(|g| g.filters.iter().copied()),
    );
    let eq = combined_response_db(heard, freqs.clone(), RATE);
    let offset = iem.as_ref().map_or(0.0, |p| {
        NORM_DB - interpolate_curve(p.clone(), vec![NORM_HZ])[0]
    });
    let gear: Vec<f64> = iem.as_ref().map_or_else(
        || vec![NORM_DB; freqs.len()],
        |p| {
            interpolate_curve(p.clone(), freqs.clone())
                .iter()
                .map(|v| v + offset)
                .collect()
        },
    );
    let with: Vec<f64> = gear.iter().zip(&eq).map(|(a, b)| a + b).collect();
    let boost_on = s.volume_eq_enabled && s.boost_amount >= 0.025;
    let added = match (s.fixed_enabled, boost_on) {
        (true, true) => Some("With EQ and boost"),
        (true, false) => Some("With EQ"),
        (false, true) => Some("With boost"),
        (false, false) => None,
    };

    let one = |name: &str, ys: Vec<f64>, color: Option<u32>, dashed: bool, thin: bool| Line {
        name: SharedString::from(name.to_string()),
        ys,
        color,
        dashed,
        thin,
    };
    let mut lines = Vec::new();
    if let Some(name) = added {
        lines.push(one(name, with.clone(), None, false, false));
    }
    lines.push(one(
        &gear_name(s.gear.kind),
        gear.clone(),
        Some(DIM),
        false,
        true,
    ));
    // while the equalizer is off, its bands get a line of their own
    if !s.fixed_enabled && !s.fixed_filters.is_empty() {
        let bands = combined_response_db(s.fixed_filters.clone(), freqs.clone(), RATE);
        let ys = gear.iter().zip(&bands).map(|(a, b)| a + b).collect();
        lines.push(one("With the equalizer on", ys, Some(WARN), true, false));
    }
    if let (Some(iem), Some(target)) = (iem, target) {
        let shift = target_shift(iem, target.clone()) + offset;
        let ys = interpolate_curve(target, freqs.clone())
            .iter()
            .map(|v| v + shift)
            .collect();
        lines.push(one("Target", ys, Some(DIM), true, true));
    }
    FreqGraph {
        freqs,
        lines,
        areas: added.map(|_| (AREA, gear, with)).into_iter().collect(),
        y_extra: Vec::new(),
        height: 220.0,
    }
}

// ---------- preamp, undo, files ----------

fn toolbar(v: &View, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let history = &session(cx).history;
    let (can_undo, can_redo) = (history.can_undo(), history.can_redo());
    let greyed = |on: bool, b: gpui::AnyElement| div().when(!on, |d| d.opacity(0.4)).child(b);
    let preamp = NumField {
        placeholder: "",
        id: "dreepy-eq-preamp".into(),
        value: s.preamp_db,
        min: -20.0,
        max: 20.0,
        step: 0.5,
        decimals: 1,
        set: Rc::new(|to, cx| {
            fold_cap(cx);
            eq_edit(cx, |s| s.preamp_db = to);
        }),
    };
    let clip = v.result.clip_cut_db;
    let bands = !s.fixed_filters.is_empty();
    line()
        .child(div().text_sm().child("Preamp"))
        .child(
            div()
                .w(px(64.0))
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(preamp),
        )
        .child(hint("dB"))
        .children((clip < -0.05).then(|| hint(format!("{clip:.1} dB more to avoid clipping"))))
        .child(div().flex_1())
        .child(greyed(
            can_undo,
            btn("dreepy-eq-undo", "↶ Undo", |_, cx| step(cx, false)).into_any_element(),
        ))
        .child(greyed(
            can_redo,
            btn("dreepy-eq-redo", "↷ Redo", |_, cx| step(cx, true)).into_any_element(),
        ))
        .child(btn("dreepy-eq-import", "Import", |_, cx| import(cx)))
        .child(btn("dreepy-eq-export", "Export", |_, cx| export(cx)))
        .child(greyed(
            bands,
            btn("dreepy-eq-reset", "Reset", move |_, cx| {
                if bands {
                    confirm(
                        cx,
                        "Reset bands",
                        "Remove all EQ bands from this profile?",
                        "Reset",
                        |_, cx| eq_edit(cx, |s| s.fixed_filters.clear()),
                    );
                }
            })
            .into_any_element(),
        ))
}

fn snapshot(s: &dreepy_core::Settings) -> EqSnapshot {
    EqSnapshot {
        groups: s.groups.clone(),
        fixed: s.fixed_filters.clone(),
        preamp_db: s.preamp_db,
    }
}

/// Another profile starts its own history. A change is recorded after a short pause, so that one drag is one step.
fn watch_history(v: &View, cx: &mut App) {
    let now = snapshot(&v.settings);
    let history = &mut session(cx).history;
    if history.profile.as_deref() != Some(v.settings.profile_id.as_str()) {
        history.restart(v.settings.profile_id.clone(), now);
        return;
    }
    if history.pending.as_ref() == Some(&now) || history.current() == Some(&now) {
        return;
    }
    history.pending = Some(now.clone());
    cx.spawn(async move |cx| {
        cx.background_executor()
            .timer(Duration::from_millis(400))
            .await;
        cx.update(|cx| {
            let history = &mut session(cx).history;
            if history.pending.as_ref() == Some(&now) {
                history.record(now);
                cx.refresh_windows();
            }
        });
    })
    .detach();
}

fn step(cx: &mut App, redo: bool) {
    let Some(v) = state::view() else {
        return;
    };
    let history = &mut session(cx).history;
    let to = if redo {
        history.redo()
    } else {
        history.undo(snapshot(&v.settings))
    };
    let Some(to) = to else {
        return;
    };
    if to.preamp_db > v.settings.preamp_db {
        fold_cap(cx);
    }
    eq_edit(cx, |s| {
        s.groups = to.groups;
        s.fixed_filters = to.fixed;
        s.preamp_db = to.preamp_db;
    });
}

// ---------- the bands ----------

/// Changes one band by its place.
fn band(cx: &mut App, i: usize, change: impl FnOnce(&mut Filter)) {
    eq_edit(cx, |s| {
        if let Some(f) = s.fixed_filters.get_mut(i) {
            change(f);
        }
    });
}

fn set_gain(cx: &mut App, i: usize, v: f64) {
    band(cx, i, |f| {
        f.gain_db = ((v * 10.0).round() / 10.0).clamp(-MAX_GAIN, MAX_GAIN)
    });
}

fn bands(v: &View) -> impl IntoElement {
    let s = &v.settings;
    let cell = |height: f32| div().h(px(height)).flex().items_center().justify_center();
    let names = [
        ("On", 20.0),
        ("Type", 32.0),
        ("Gain (dB)", 172.0),
        ("Freq (Hz)", 30.0),
        ("Q", 30.0),
    ]
    .into_iter()
    .fold(
        div()
            .flex()
            .flex_col()
            .gap(px(10.0))
            .w(px(70.0))
            .flex_shrink_0(),
        |d, (name, height)| d.child(div().h(px(height)).flex().items_center().child(hint(name))),
    );

    let mut strip = div()
        .id("dreepy-eq-bands")
        .flex()
        .items_start()
        .gap(px(16.0))
        .flex_1()
        .min_w_0()
        .overflow_x_scroll();
    for (i, f) in s.fixed_filters.iter().enumerate() {
        let id = |part: &str| SharedString::from(format!("dreepy-band-{i}-{part}"));
        let gain = f.gain_db;
        let stepper = |part: &str, name: &'static str, by: f64| {
            div()
                .id(id(part))
                .w(px(20.0))
                .h(px(28.0))
                .flex()
                .items_center()
                .justify_center()
                .flex_shrink_0()
                .rounded(px(6.0))
                .cursor_pointer()
                .hover(|d| d.bg(rgba(0x8080_8030)))
                .child(name)
                .on_click(move |_, _, cx| set_gain(cx, i, gain + by))
        };
        let boxed = |field: NumField| {
            div()
                .w_full()
                .h(px(30.0))
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .child(field)
        };
        let column = div()
            .flex()
            .flex_col()
            .gap(px(10.0))
            .w(px(88.0))
            .flex_shrink_0()
            .when(!f.enabled, |d| d.text_color(rgba(DIM)))
            .child(cell(20.0).child(switch(id("on"), f.enabled, move |on, cx| {
                band(cx, i, |f| f.enabled = on)
            })))
            .child(TypeMenu {
                id: id("type"),
                kind: f.kind,
                off: !f.enabled,
                remove_label: format!("Remove band {}", i + 1).into(),
                set: Rc::new(move |kind, cx| band(cx, i, |f| f.kind = kind)),
                remove: Rc::new(move |_, cx| {
                    confirm(
                        cx,
                        "Remove band",
                        format!("Remove band {} from this profile?", i + 1),
                        "Remove",
                        move |_, cx| {
                            eq_edit(cx, |s| {
                                if i < s.fixed_filters.len() {
                                    s.fixed_filters.remove(i);
                                }
                            })
                        },
                    );
                }),
            })
            .child(
                div()
                    .h(px(172.0))
                    .flex()
                    .flex_col()
                    .items_center()
                    .justify_between()
                    .child(Fader {
                        id: id("fader"),
                        value: gain,
                        min: -MAX_GAIN,
                        max: MAX_GAIN,
                        off: !f.enabled,
                        set: Rc::new(move |to, cx| set_gain(cx, i, to)),
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .w_full()
                            .child(stepper("down", "−", -0.1))
                            .child(div().flex_1().min_w_0().child(NumField {
                                placeholder: "",
                                id: id("gain"),
                                value: gain,
                                min: -MAX_GAIN,
                                max: MAX_GAIN,
                                step: 0.1,
                                decimals: 1,
                                set: Rc::new(move |to, cx| set_gain(cx, i, to)),
                            }))
                            .child(stepper("up", "+", 0.1)),
                    ),
            )
            .child(boxed(NumField {
                placeholder: "",
                id: id("freq"),
                value: f.freq,
                min: 20.0,
                max: 20000.0,
                step: 10.0,
                decimals: 0,
                set: Rc::new(move |to, cx| band(cx, i, |f| f.freq = to)),
            }))
            .child(NumField {
                placeholder: "",
                id: id("q"),
                value: f.q,
                min: 0.1,
                max: 20.0,
                step: 0.1,
                decimals: 2,
                set: Rc::new(move |to, cx| band(cx, i, |f| f.q = (to * 100.0).round() / 100.0)),
            });
        strip = strip.child(column);
    }
    if s.fixed_filters.len() < MAX_FILTERS {
        strip = strip.child(
            div()
                .id("dreepy-eq-add")
                .w(px(90.0))
                .h(px(324.0))
                .flex_shrink_0()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .gap(px(6.0))
                .text_sm()
                .border_1()
                .border_dashed()
                .border_color(rgba(LINE))
                .rounded(px(8.0))
                .cursor_pointer()
                .hover(|d| d.bg(rgba(0x8080_8028)))
                .child(icon(CIRCLE_PLUS).size(px(16.0)))
                .child("Add band")
                .on_click(|_, _, cx| {
                    eq_edit(cx, |s| {
                        let mut f = sound::new_filter();
                        f.gain_db = 0.0;
                        s.fixed_filters.push(f);
                    })
                }),
        );
    }
    div()
        .flex()
        .gap(px(16.0))
        .w_full()
        .min_w_0()
        // still editable
        .when(!s.fixed_enabled, |d| d.opacity(0.6))
        .child(names)
        .child(strip)
}

// ---------- files ----------

/// Takes a filter file's bands (and preamp) in place of the fixed filters.
pub fn import_text(text: &str, cx: &mut App) {
    let parsed = parse_peq(text.to_string(), MAX_FILTERS as u32);
    if parsed.filters.is_empty() {
        message(cx, "No peaking or shelf filters found in that file.");
        return;
    }
    let count = parsed.filters.len();
    if parsed.preamp_db.is_some() {
        fold_cap(cx);
    }
    eq_edit(cx, |s| {
        s.fixed_filters = parsed.filters;
        if let Some(preamp) = parsed.preamp_db {
            s.preamp_db = preamp.clamp(-20.0, 20.0);
        }
    });
    let skipped = if parsed.skipped > 0 {
        format!("; skipped {} that cannot be used here", parsed.skipped)
    } else {
        String::new()
    };
    message(cx, format!("Imported {count} bands{skipped}."));
}

fn import(cx: &mut App) {
    let path = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: Some("Choose an Equalizer APO or AutoEQ file".into()),
    });
    cx.spawn(async move |cx| {
        let picked = path.await;
        cx.update(|cx| match picked {
            Ok(Ok(Some(paths))) => match paths.first().map(std::fs::read_to_string) {
                Some(Ok(text)) => import_text(&text, cx),
                Some(Err(e)) => message(cx, format!("Could not read the file: {e}")),
                None => {}
            },
            Ok(Err(e)) => message(cx, format!("Could not open the file dialog: {e}")),
            _ => {}
        });
    })
    .detach();
}

fn export(cx: &mut App) {
    let Some(v) = state::view() else {
        return;
    };
    let s = v.settings;
    let name = s
        .profiles
        .iter()
        .find(|p| p.id == s.profile_id)
        .map_or("Fixed", |p| p.name.as_str());
    let name = format!("{name} EQ.txt").replace(['/', '\\'], "-");
    save_as(cx, &name, format_peq(s.fixed_filters, s.preamp_db));
}

/// Asks where to save, then writes `text` there.
pub fn save_as(cx: &mut App, name: &str, text: String) {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map_or_else(|| PathBuf::from("."), PathBuf::from);
    let path = cx.prompt_for_new_path(&home, Some(name));
    cx.spawn(async move |cx| {
        let picked = path.await;
        cx.update(|cx| match picked {
            Ok(Ok(Some(path))) => match std::fs::write(&path, text) {
                Ok(()) => message(cx, format!("Saved {}", path.display())),
                Err(e) => message(cx, format!("Could not save the file: {e}")),
            },
            Ok(Err(e)) => message(cx, format!("Could not open the file dialog: {e}")),
            _ => {}
        });
    })
    .detach();
}
