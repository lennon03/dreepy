//! "Tools": the Magic value finder, and all settings in and out.

use std::rc::Rc;

use dreepy_core::{
    MagicResult, MaxFrom, Settings, VolumeGroup, curve_shape, export_json, find_magic_values,
    flat_at_db, full_at_db, max_from_specs, read_export,
};
use gpui::{
    AnyElement, App, Bounds, IntoElement, ParentElement, PathBuilder, PathPromptOptions, Pixels,
    Styled, canvas, div, point, prelude::FluentBuilder, px, rgba,
};

use crate::{
    dreepy::{
        state::{self, VOLUME_LIMIT_PERCENT, View},
        tags,
    },
    ui::components::{button::ButtonIntent, segmented_control::segmented_control},
};

use super::{
    boost_chart::series,
    eq_controls::NumField,
    eq_graph::DIM,
    equalizer::save_as,
    logic::{Undo, level_text, low_db, round_to, signed_db},
    session::{MagicRun, session},
    widgets::{
        LINE, btn, check, column, confirm, eased, edit, edit_value, fold_cap, hint, line, message,
        primary, replace_settings, text, title,
    },
};

const MAGIC_DEFAULT_DB: f64 = 75.0;

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    column()
        .child(magic(v, cx))
        .child(files(cx))
        .child(gain_tags(v))
        .into_any_element()
}

/// Writing what was measured into the songs' tags: off unless switched on here.
fn gain_tags(v: &View) -> impl IntoElement {
    let now = tags::status();
    let mut out = column()
        .child(title("ReplayGain in your files"))
        .child(check(
            "dreepy-write-gain",
            "Write ReplayGain into music files",
            v.write_replay_gain,
            |on, cx| {
                state::set_write_gain(on);
                cx.refresh_windows();
            },
        ))
        .child(hint(
            "This changes your music files: the loudness measured here is added to their tags (FLAC, Ogg, Opus, \
             MP3, M4A). The audio stays as it is, and files with ReplayGain already are not touched. A synced phone \
             sees a written file as changed.",
        ));
    if now.written > 0 || now.waiting > 0 {
        out = out.child(hint(format!(
            "{} written, {} waiting (the song that plays waits for the next one).",
            now.written, now.waiting
        )));
    }
    if !now.left.is_empty() {
        out = out.child(text(format!("Not written: {}", now.left.len())));
        for (path, why) in now.left.iter().take(10) {
            let name = path.file_name().unwrap_or(path.as_os_str());
            out = out.child(hint(format!("{}: {why}", name.to_string_lossy())));
        }
    }
    out
}

/// Fits the groups of the active profile: the values, or why there are none.
pub fn find(s: &dreepy_core::Settings) -> Result<MagicResult, &'static str> {
    if s.gear.estimated {
        return Err("Needs exact specs: give them under Headphones.");
    }
    find_magic_values(
        s.groups.clone(),
        s.magic_ref_db.unwrap_or(MAGIC_DEFAULT_DB),
        flat_at_db(s.clone()),
        low_db(s),
    )
    .ok_or("No group to fit: turn on a group with a filter.")
}

fn run(cx: &mut App) {
    let Some(before) = state::view().map(|v| v.settings) else {
        return;
    };
    session(cx).magic_error = None;
    match find(&before) {
        Ok(result) => {
            eased(cx, |cx| {
                let new = state::new_id("p");
                let result = result.clone();
                session(cx).shares.clear();
                edit(cx, |s| {
                    *s = dreepy_core::apply_magic(s.clone(), result, new)
                });
            });
            if let Some(after) = state::view().map(|v| v.settings) {
                session(cx).magic = Some(MagicRun {
                    undo: Undo { before, after },
                    result,
                });
            }
            cx.refresh_windows();
        }
        Err(e) => {
            session(cx).magic_error = Some(e);
            cx.refresh_windows();
        }
    }
}

/// A number's place in the finder: its box, its name and unit.
fn field(
    v: &View,
    cx: &mut App,
    key: &'static str,
    name: &'static str,
    unit: &'static str,
    range: (f64, f64),
) -> impl IntoElement {
    let g = &v.settings.gear;
    // numbers somebody gave: exact gear
    let known = match key {
        _ if g.estimated => None,
        "sens" => g.sensitivity_db,
        "vrms" => g.amp_vrms,
        "max" => Some(g.starting_gain_db),
        _ => None,
    };
    let value = session(cx)
        .magic_fields
        .get(key)
        .copied()
        .or(known)
        .unwrap_or(f64::NAN);
    div()
        .flex()
        .flex_col()
        .gap(px(4.0))
        .child(hint(name).text_xs())
        .child(
            line()
                .w_auto()
                .gap(px(6.0))
                .child(
                    div()
                        .w(px(76.0))
                        .border_1()
                        .border_color(rgba(LINE))
                        .rounded(px(8.0))
                        .child(NumField {
                            placeholder: example(key),
                            id: format!("dreepy-magic-{key}-{}", v.settings.profile_id).into(),
                            value,
                            min: range.0,
                            max: range.1,
                            step: 0.5,
                            decimals: 2,
                            set: Rc::new(move |to, cx| {
                                session(cx).magic_fields.insert(key, to);
                                apply_specs(cx);
                            }),
                        }),
                )
                .child(hint(unit)),
        )
}

/// What each number usually is, as the web version writes it in the empty box.
fn example(key: &str) -> &'static str {
    match key {
        "max" => "e.g. 118",
        "sens" => "e.g. 121",
        "mw" => "e.g. 106",
        "ohm" => "e.g. 32",
        "vrms" => "e.g. 1",
        _ => "",
    }
}

/// dB/mW into an impedance, as dB/Vrms.
pub fn per_volt(db_mw: f64, ohm: f64) -> f64 {
    round_to(db_mw + 10.0 * (1000.0 / ohm).log10(), 1)
}

/// What the fields say, put into the profile's headphones once they are complete.
fn apply_specs(cx: &mut App) {
    let Some(v) = state::view() else {
        return;
    };
    let g = v.settings.gear.clone();
    let s = session(cx);
    let how = s.magic_how;
    let f = |k: &str| s.magic_fields.get(k).copied();
    let given = |k: &str, known: Option<f64>| f(k).or(known.filter(|_| !g.estimated));
    let typed = match how {
        2 => given("max", Some(g.starting_gain_db)).map(|max| (max, None)),
        _ => {
            let sens = if how == 1 {
                f("mw").zip(f("ohm")).map(|(mw, ohm)| per_volt(mw, ohm))
            } else {
                given("sens", g.sensitivity_db)
            };
            sens.zip(given("vrms", g.amp_vrms))
                .map(|(s, v)| (round_to(max_from_specs(s, v), 2), Some((s, v))))
        }
    };
    cx.refresh_windows();
    let Some((max, specs)) = typed else {
        return;
    };
    eased(cx, |cx| {
        fold_cap(cx);
        edit_value(cx, |s| {
            let mut s = if s.gear.estimated {
                dreepy_core::set_estimated(s, false)
            } else {
                s
            };
            s.gear.starting_gain_db = max;
            s.gear.max_from = if specs.is_some() {
                MaxFrom::Specs
            } else {
                MaxFrom::Db
            };
            if let Some((sens, vrms)) = specs {
                s.gear.sensitivity_db = Some(sens);
                s.gear.amp_vrms = Some(vrms);
            }
            s
        });
    });
}

fn step(number: &'static str, done: bool) -> impl IntoElement {
    div()
        .w(px(22.0))
        .h(px(22.0))
        .mt(px(3.0))
        .flex_shrink_0()
        .flex()
        .items_center()
        .justify_center()
        .rounded(px(11.0))
        .border_1()
        .border_color(rgba(0x8080_8090))
        .when(done, |d| d.bg(rgba(0x8080_8040)))
        .text_xs()
        .child(number)
}

fn part() -> gpui::Div {
    div()
        .flex()
        .gap(px(12.0))
        .px(px(16.0))
        .py(px(12.0))
        .border_t_1()
        .border_color(rgba(LINE))
}

/// A group's boost over the levels of a result: before in dashed grey, now in its color.
fn spark(was: Vec<f64>, is: Vec<f64>, span: f64, below: bool, color: u32) -> impl IntoElement {
    canvas(
        |_, _, _| {},
        move |b: Bounds<Pixels>, (), window, _| {
            let w = f32::from(b.size.width);
            let line_ = |ys: &[f64], dash: bool| {
                let mut path = PathBuilder::stroke(px(1.75));
                if dash {
                    path = path.dash_array(&[px(3.0), px(3.0)]);
                }
                for (i, v) in ys.iter().enumerate() {
                    let y = if below {
                        20.0 - (v / span) as f32 * 19.0
                    } else {
                        39.0 - (v / span) as f32 * 38.0
                    };
                    let x = i as f32 / (ys.len().saturating_sub(1).max(1)) as f32 * w;
                    let at = point(b.origin.x + px(x), b.origin.y + px(y));
                    if i == 0 {
                        path.move_to(at);
                    } else {
                        path.line_to(at);
                    }
                }
                path.build().ok()
            };
            if let Some(path) = line_(&was, true) {
                window.paint_path(path, rgba(DIM));
            }
            if let Some(path) = line_(&is, false) {
                window.paint_path(path, rgba(color));
            }
        },
    )
    .w(px(110.0))
    .h(px(40.0))
    .flex_shrink_0()
}

/// A group's boost at a level.
fn boost_at(s: &Settings, g: &VolumeGroup, level: f64, amount: f64) -> f64 {
    let below = flat_at_db(s.clone()) - level;
    let full = full_at_db(g.clone(), s.clone());
    let u = if below <= 0.0 {
        0.0
    } else if full > 0.0 {
        (below / full).min(1.0)
    } else {
        1.0
    };
    dreepy_core::largest_gain_db(g.clone())
        * amount
        * curve_shape(g.curve, g.power, u, g.params.clone())
}

fn magic(v: &View, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let how = session(cx).magic_how;
    let known = !s.gear.estimated;
    let numbers = segmented_control::<usize>("dreepy-magic-how")
        .option(0, "dB/Vrms")
        .option(1, "dB/mW")
        .option(2, "Max dB")
        .selected(how)
        .on_change(|to, _, cx| {
            session(cx).magic_how = *to;
            cx.refresh_windows();
        });
    let mut fields = div().flex().flex_wrap().gap(px(16.0));
    match how {
        2 => {
            fields = fields.child(field(v, cx, "max", "Loudest it plays", "dB", (60.0, 180.0)));
        }
        1 => {
            fields = fields
                .child(field(v, cx, "mw", "Sensitivity", "dB/mW", (50.0, 150.0)))
                .child(field(v, cx, "ohm", "Impedance", "Ω", (1.0, 2000.0)))
                .child(field(v, cx, "vrms", "Amp output", "Vrms", (0.05, 50.0)));
        }
        _ => {
            fields = fields
                .child(field(
                    v,
                    cx,
                    "sens",
                    "Sensitivity",
                    "dB/Vrms",
                    (60.0, 160.0),
                ))
                .child(field(v, cx, "vrms", "Amp output", "Vrms", (0.05, 50.0)));
        }
    }
    let loudest = if known {
        format!("Loudest: {} dB", round_to(s.gear.starting_gain_db, 1))
    } else {
        "From the spec sheets.".into()
    };
    let level = round_to(v.result.level_db, 0).clamp(30.0, 100.0);
    let ready = v.song.is_some();
    let reference = s.magic_ref_db.unwrap_or(MAGIC_DEFAULT_DB);
    let gear = match s.gear.kind {
        dreepy_core::GearKind::Iem => "IEM",
        dreepy_core::GearKind::Headphones => "headphones",
        dreepy_core::GearKind::Speakers => "speakers",
    };
    let column_ = || column().flex_1().min_w_0().gap(px(8.0));

    let mut body = div()
        .flex()
        .flex_col()
        .w_full()
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(12.0))
        .child(
            div()
                .px(px(16.0))
                .py(px(14.0))
                .child(hint("Fits the bass and treble to your gear.")),
        )
        .child(
            part().child(step("1", known)).child(
                column_()
                    .child(
                        line()
                            .child(div().flex_1().child(text(format!("Your {gear} and amp"))))
                            .child(div().w(px(230.0)).child(numbers)),
                    )
                    .child(fields)
                    .child(hint(loudest)),
            ),
        )
        .child(
            part().child(step("2", true)).child(
                column_()
                    .child(text("Computer volume"))
                    .child(hint("Keep it at 100 %: Dreepy does not read it.")),
            ),
        )
        .child(
            part().child(step("3", s.magic_ref_db.is_some())).child(
                column_()
                    .child(
                        line()
                            .child(
                                div()
                                    .flex_1()
                                    .child(text("The volume that sounds right to you")),
                            )
                            .child(
                                div()
                                    .w(px(76.0))
                                    .border_1()
                                    .border_color(rgba(LINE))
                                    .rounded(px(8.0))
                                    .child(NumField {
                                        placeholder: "",
                                        id: "dreepy-magic-ref".into(),
                                        value: reference,
                                        min: 30.0,
                                        max: 100.0,
                                        step: 1.0,
                                        decimals: 0,
                                        set: Rc::new(|to, cx| {
                                            edit(cx, |s| s.magic_ref_db = Some(to.round()))
                                        }),
                                    }),
                            )
                            .child(hint("dB")),
                    )
                    .child(
                        line()
                            .child(
                                div()
                                    .flex_1()
                                    .child(hint("Play music, set it, then take it.")),
                            )
                            .child(div().when(!ready, |d| d.opacity(0.4)).child(btn(
                                "dreepy-magic-now",
                                "Use the volume now",
                                move |_, cx| {
                                    if ready {
                                        edit(cx, |s| s.magic_ref_db = Some(level));
                                    }
                                },
                            ))),
                    ),
            ),
        )
        .child(
            column()
                .px(px(16.0))
                .pb(px(12.0))
                .child(
                    div().when(!known, |d| d.opacity(0.4)).child(
                        primary("dreepy-magic-find", "Find my values", move |_, cx| {
                            if known {
                                run(cx);
                            }
                        })
                        .justify_center(),
                    ),
                )
                .children((!known).then(|| hint("Needs step 1.")))
                .children(session(cx).magic_error.map(text)),
        );

    if let Some(last) = &session(cx).magic {
        let possible = last.undo.possible(s);
        let (lo, hi) = (last.result.low_db, last.result.flat_db);
        let levels: Vec<f64> = (0..25)
            .map(|i| lo + (hi - lo) * f64::from(i) / 24.0)
            .collect();
        let before = last.undo.before.clone();
        let rows: Vec<(usize, String, Vec<f64>, Vec<f64>)> = last
            .result
            .groups
            .iter()
            .filter_map(|m| {
                let index = s.groups.iter().position(|g| g.id == m.id)?;
                let now = &s.groups[index];
                let was = before
                    .groups
                    .iter()
                    .find(|g| g.id == m.id)
                    .map_or_else(Vec::new, |g| {
                        levels
                            .iter()
                            .map(|&l| boost_at(&before, g, l, before.boost_amount))
                            .collect()
                    });
                let is = levels.iter().map(|&l| boost_at(s, now, l, 1.0)).collect();
                Some((index, now.name.clone(), was, is))
            })
            .collect();
        let all = || rows.iter().flat_map(|r| r.2.iter().chain(&r.3));
        let span = all().fold(1.0_f64, |m, v| m.max(v.abs()));
        let below = all().any(|v| *v < 0.0);
        let saved = s
            .profiles
            .iter()
            .find(|p| p.id == last.undo.after.profile_id)
            .map_or_else(String::new, |p| p.name.clone());
        let mut result = column()
            .px(px(16.0))
            .py(px(12.0))
            .border_t_1()
            .border_color(rgba(LINE))
            .child(
                line()
                    .child(div().flex_1().child(text(if possible {
                        format!("Saved in {saved}")
                    } else {
                        "Last result".into()
                    })))
                    .child(div().when(!possible, |d| d.opacity(0.4)).child(btn(
                        "dreepy-magic-undo",
                        "↶ Undo",
                        move |_, cx| {
                            if possible {
                                undo(cx);
                            }
                        },
                    ))),
            );
        for (index, name, was, is) in rows {
            let first = |v: &[f64]| v.first().copied().unwrap_or(0.0);
            let flat = is.last().copied().unwrap_or(0.0);
            let mut words = format!("Up to {} as you turn down", signed_db(first(&is)));
            if flat.abs() >= 0.05 {
                words += &format!(", {} already at {}", signed_db(flat), level_text(hi, s));
            }
            result = result.child(
                line()
                    .flex_nowrap()
                    .gap(px(16.0))
                    .child(
                        column()
                            .flex_1()
                            .gap(px(2.0))
                            .child(
                                line()
                                    .gap(px(6.0))
                                    .child(
                                        div()
                                            .w(px(8.0))
                                            .h(px(8.0))
                                            .rounded(px(4.0))
                                            .bg(rgba(series(index))),
                                    )
                                    .child(text(name)),
                            )
                            .child(text(words))
                            .child(hint(format!("Before: up to {}", signed_db(first(&was))))),
                    )
                    .child(spark(was, is, span, below, series(index))),
            );
        }
        body = body.child(
            result
                .child(hint("Curves: quiet to loud, grey is before."))
                .children(
                    (!s.volume_eq_enabled)
                        .then(|| hint("Volume boost is off, so you do not hear it yet.")),
                ),
        );
    }
    column()
        .child(title("Magic value finder"))
        .child(body)
        .child(hint("An estimate, it may be inaccurate. Your ears decide."))
}

fn undo(cx: &mut App) {
    let Some(run) = session(cx).magic.take() else {
        return;
    };
    session(cx).shares.clear();
    eased(cx, |cx| edit(cx, |s| *s = run.undo.apply(s)));
}

/// The defaults are the built-in profile; the others and the Set by ear results stay (`web/eq/ExportReset.svelte`).
pub fn defaults(s: &Settings) -> Settings {
    let d = dreepy_core::default_settings(Some(VOLUME_LIMIT_PERCENT));
    let mut s = dreepy_core::switch_profile(s.clone(), dreepy_core::builtin_profile_id());
    s.fixed_enabled = d.fixed_enabled;
    s.volume_eq_enabled = d.volume_eq_enabled;
    s.boost_amount = d.boost_amount;
    s.gear = d.gear;
    s.markers = d.markers;
    s.volume_warn_percent = d.volume_warn_percent;
    s.preamp_db = d.preamp_db;
    s.loudness_lab = None;
    s
}

fn files(cx: &mut App) -> impl IntoElement {
    let said = session(cx).message.clone();
    let row_ = || {
        div()
            .flex()
            .items_center()
            .gap(px(8.0))
            .px(px(16.0))
            .py(px(12.0))
    };
    column()
        .child(title("Export and reset"))
        .child(
            div()
                .flex()
                .flex_col()
                .w_full()
                .border_1()
                .border_color(rgba(LINE))
                .rounded(px(12.0))
                .child(
                    row_()
                        .border_b_1()
                        .border_color(rgba(LINE))
                        .child(div().flex_1().child(text("All settings")))
                        .child(btn("dreepy-import", "Import", |_, cx| import(cx)))
                        .child(btn("dreepy-export", "Export", |_, cx| {
                            if let Some(v) = state::view() {
                                let json = export_json(v.settings, Vec::new());
                                save_as(cx, "dreepy-settings.json", json);
                            }
                        })),
                )
                .child(
                    row_()
                        .child(div().flex_1().child(text("Defaults")))
                        .child(
                            btn("dreepy-reset", "Reset to defaults", |_, cx| {
                                confirm(
                                    cx,
                                    "Reset to defaults",
                                    "Go back to the built-in profile with default headphones, markers, gain and boost amount? Your other profiles and Set by ear results stay.",
                                    "Reset",
                                    |_, cx| {
                                        if let Some(v) = state::view() {
                                            replace_settings(cx, defaults(&v.settings));
                                        }
                                    },
                                );
                            })
                            .intent(ButtonIntent::Danger),
                        ),
                ),
        )
        .children(said.map(hint))
}

/// Reads an export file and asks before it replaces everything.
pub fn import_text(text: String, cx: &mut App) {
    let Some(file) = read_export(text, Some(VOLUME_LIMIT_PERCENT)) else {
        message(
            cx,
            "Import failed: this is not a Dreepy settings file, or it is damaged.",
        );
        return;
    };
    confirm(
        cx,
        "Import settings",
        "Replace all your settings and profiles with the ones in this file?",
        "Replace",
        move |_, cx| {
            replace_settings(cx, file.settings.clone());
            message(cx, "Imported.");
        },
    );
}

fn import(cx: &mut App) {
    let path = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: Some("Choose a Dreepy settings file".into()),
    });
    cx.spawn(async move |cx| {
        let picked = path.await;
        cx.update(|cx| match picked {
            Ok(Ok(Some(paths))) => match paths.first().map(std::fs::read_to_string) {
                Some(Ok(text)) => import_text(text, cx),
                Some(Err(e)) => message(cx, format!("Could not read the file: {e}")),
                None => {}
            },
            Ok(Err(e)) => message(cx, format!("Could not open the file dialog: {e}")),
            _ => {}
        });
    })
    .detach();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reset_keeps_other_profiles() {
        let s = dreepy_core::default_settings(Some(VOLUME_LIMIT_PERCENT));
        let mut s = dreepy_core::duplicate_profile(s, "p1".into());
        s.preamp_db = -6.0;
        let back = defaults(&s);
        assert_eq!(back.profile_id, dreepy_core::builtin_profile_id());
        assert_eq!(back.preamp_db, 0.0);
        assert!(back.profiles.iter().any(|p| p.id == "p1"));
        assert_eq!(per_volt(106.0, 32.0), 120.9);
    }

    #[test]
    fn the_magic_finder_needs_exact_specs() {
        let s = dreepy_core::default_settings(Some(VOLUME_LIMIT_PERCENT));
        assert!(find(&s).is_err());
        let exact = dreepy_core::set_estimated(s, false);
        assert_eq!(find(&exact).unwrap().groups.len(), 2);
    }
}
