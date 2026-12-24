//! "Tools": the Magic value finder, and all settings in and out.

use dreepy_core::{MagicResult, export_json, find_magic_values, flat_at_db, read_export};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, PathPromptOptions, prelude::FluentBuilder,
};

use crate::dreepy::state::{self, VOLUME_LIMIT_PERCENT, View};

use super::{
    equalizer::save_as,
    logic::{Undo, level_text, low_db, round_to, signed_db},
    session::{MagicRun, session},
    widgets::{
        btn, card, column, confirm, eased, edit, hint, line, message, primary, replace_settings,
        row, slider, text, title,
    },
};

const MAGIC_DEFAULT_DB: f64 = 75.0;

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    column()
        .child(magic(v, cx))
        .child(files(cx))
        .into_any_element()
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

fn magic(v: &View, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let level = round_to(v.result.level_db, 0).clamp(30.0, 100.0);
    let mut body = card()
        .child(title("Magic value finder"))
        .child(hint("Fits the bass and treble to your gear, so that they sound the same when you turn down. An estimate: your ears decide.",
        ))
        .child(row(
            "Sounds right at",
            slider(
                "dreepy-magic-ref",
                s.magic_ref_db.unwrap_or(MAGIC_DEFAULT_DB),
                (30.0, 100.0),
                0,
                |v| format!("{v:.0} dB"),
                |to, cx| edit(cx, |s| s.magic_ref_db = Some(to)),
            ),
        ))
        .child(
            line()
                .child(btn(
                    "dreepy-magic-now",
                    format!("Use the volume now ({level:.0} dB)"),
                    move |_, cx| edit(cx, |s| s.magic_ref_db = Some(level)),
                ))
                .child(primary("dreepy-magic-find", "Find my values", |_, cx| run(cx))),
        );
    if s.gear.estimated {
        body = body.child(hint("Needs exact specs: give them under Headphones."));
    } else {
        body = body.child(hint("Keep the computer's volume at 100 %."));
    }
    body = body.children(session(cx).magic_error.map(text));

    let Some(last) = &session(cx).magic else {
        return body;
    };
    let possible = last.undo.possible(s);
    let lines: Vec<String> = last
        .result
        .groups
        .iter()
        .map(|g| {
            format!(
                "{}: up to {}, full below {}",
                g.name,
                signed_db(g.gain_db),
                level_text(g.full_at_level_db, s)
            )
        })
        .collect();
    body.child(text(if possible {
        "Saved in the profile:"
    } else {
        "Last result:"
    }))
    .children(lines.into_iter().map(text))
    .when(possible, |this| {
        this.child(line().child(btn("dreepy-magic-undo", "Undo", |_, cx| {
            let Some(run) = session(cx).magic.take() else {
                return;
            };
            session(cx).shares.clear();
            eased(cx, |cx| edit(cx, |s| *s = run.undo.apply(s)));
        })))
    })
    .when(!s.volume_eq_enabled, |this| {
        this.child(hint("Volume boost is off, so you do not hear it yet."))
    })
}

fn files(cx: &mut App) -> impl IntoElement {
    let said = session(cx).message.clone();
    card()
        .child(title("All settings"))
        .child(hint("Profiles, headphones, markers and results, in one file. The web version's export files can be read.",
        ))
        .child(
            line()
                .child(btn("dreepy-import", "Import", |_, cx| import(cx)))
                .child(btn("dreepy-export", "Export", |_, cx| {
                    if let Some(v) = state::view() {
                        save_as(cx, "dreepy-settings.json", export_json(v.settings, Vec::new()));
                    }
                })),
        )
        .children(said.map(text))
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
    fn the_magic_finder_needs_exact_specs() {
        let s = dreepy_core::default_settings(Some(VOLUME_LIMIT_PERCENT));
        assert!(find(&s).is_err());
        let exact = dreepy_core::set_estimated(s, false);
        assert_eq!(find(&exact).unwrap().groups.len(), 2);
    }
}
