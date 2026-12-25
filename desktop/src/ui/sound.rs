//! "Sound": the profile, what is heard now, and the volume boost with its groups.

use dreepy_core::{Filter, builtin_profile_id, can_add_profile};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, MouseButton, ParentElement, SharedString,
    Styled, Window, div, prelude::FluentBuilder,
};

use crate::{
    dreepy::{
        library_mode,
        state::{self, View},
    },
    ui::components::{callout::callout, icons::ALERT_CIRCLE},
};

use super::{
    groups,
    logic::signed_db,
    preview,
    session::session,
    widgets::{
        btn, card, check, column, confirm, edit_value, hint, line, pick, replace_settings, row, text,
        text_field,
    },
};

pub const MAX_FILTERS: usize = 32;

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    column()
        .child(library(v))
        .child(preview::render(v, window, cx))
        .child(now(v))
        .child(profiles(v, true, window, cx))
        .child(groups::render(v, cx))
        .into_any_element()
}

// ---------- Library mode ----------

fn library(v: &View) -> impl IntoElement {
    card()
        .child(check("dreepy-library-mode", "Library mode", v.library_mode, |on, cx| {
            state::set_library_mode(on);
            cx.refresh_windows();
        }))
        .child(hint("Never plays out of speakers: only headphones over Bluetooth, a cable or USB."))
        .children(library_mode::playing_to().map(|name| hint(format!("Allowed now: {name}"))))
        .children(
            library_mode::refused()
                .map(|(name, why)| callout(format!("Refused: {name}, {why}.")).icon(ALERT_CIRCLE)),
        )
}

// ---------- profiles ----------

pub(super) fn profiles(
    v: &View,
    explain: bool,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let s = &v.settings;
    let id = s.profile_id.clone();
    let builtin = id == builtin_profile_id();
    let name = s
        .profiles
        .iter()
        .find(|p| p.id == id)
        .map(|p| p.name.clone())
        .unwrap_or_default();
    let renaming = session(cx).renaming.as_deref() == Some(id.as_str());

    let picker = pick(
        "dreepy-profile",
        id.clone(),
        s.profiles
            .iter()
            .map(|p| (p.id.clone(), SharedString::from(p.name.clone()))),
        |to, cx| {
            let Some(v) = state::view() else {
                return;
            };
            session(cx).renaming = None;
            replace_settings(cx, dreepy_core::switch_profile(v.settings, to.clone()));
        },
    )
    .full_width();

    let can_add = can_add_profile(s.clone());
    let remove_name = name.clone();
    let rename_id = id.clone();

    card()
        .child(row("Listening on", picker))
        .when(renaming, |this| {
            let to = id.clone();
            let field = text_field(format!("dreepy-name-{id}"), &name, window, cx, move |new, cx| {
                let (to, new) = (to.clone(), new.to_string());
                session(cx).renaming = None;
                edit_value(cx, |s| dreepy_core::rename_profile(s, to, new));
            });
            this.child(row(
                "Name",
                line()
                    .child(div().flex_1().child(field))
                    .child(hint("Enter saves")),
            ))
        })
        .child(
            line()
                .when(can_add, |this| {
                    this.child(btn("dreepy-add", "Add", |_, cx| {
                        let Some(v) = state::view() else {
                            return;
                        };
                        let new = state::new_id("p");
                        replace_settings(cx, dreepy_core::add_profile(v.settings, new.clone()));
                        session(cx).renaming = Some(new);
                    }))
                    .child(btn("dreepy-duplicate", "Duplicate", |_, cx| {
                        let new = state::new_id("p");
                        edit_value(cx, |s| dreepy_core::duplicate_profile(s, new.clone()));
                        session(cx).renaming = Some(new);
                    }))
                })
                .when(!builtin, |this| {
                    this.child(btn("dreepy-rename", "Rename", move |_, cx| {
                        session(cx).renaming = Some(rename_id.clone());
                        cx.refresh_windows();
                    }))
                    .child(btn("dreepy-remove", "Remove", move |_, cx| {
                        confirm(
                            cx,
                            "Remove profile",
                            format!("Remove the profile \"{remove_name}\"?"),
                            "Remove",
                            |_, cx| {
                                let Some(v) = state::view() else {
                                    return;
                                };
                                replace_settings(cx, dreepy_core::remove_profile(v.settings));
                            },
                        );
                    }))
                }),
        )
        .when(explain, |this| {
            this.child(hint(
                "A profile holds the equalizer, the volume boost and the headphones with their markers and limit. \
                 A change to the built-in sound is saved in a profile of its own.",
            ))
        })
}

// ---------- now ----------

fn now(v: &View) -> impl IntoElement {
    let r = &v.result;
    let mut cuts = Vec::new();
    if r.cap_cut_db < -0.05 {
        cuts.push(format!("Volume limit {}", signed_db(r.cap_cut_db)));
    }
    if r.clip_cut_db < -0.05 {
        cuts.push(format!("Cut so nothing clips {}", signed_db(r.clip_cut_db)));
    }

    column()
        .children((!cuts.is_empty()).then(|| text(cuts.join(" · "))))
        .child(
            line()
                .child(
                    div()
                        .id("dreepy-hold-area")
                        .on_mouse_up(MouseButton::Left, |_, _, cx| hold(cx, false))
                        .on_mouse_up_out(MouseButton::Left, |_, _, cx| hold(cx, false))
                        .child(
                            btn("dreepy-hold", "Hold for original", |_, _| {})
                                .on_mouse_down(MouseButton::Left, |_, _, cx| hold(cx, true)),
                        ),
                )
                .child(hint(if v.hold_original {
                    "Original: no boost, no equalizer."
                } else {
                    "Keep it pressed to hear the song without boost and equalizer."
                })),
        )
}

fn hold(cx: &mut App, on: bool) {
    if state::view().is_some_and(|v| v.hold_original != on) {
        state::set_hold_original(on);
        cx.refresh_windows();
    }
}

pub fn new_filter() -> Filter {
    Filter {
        freq: 1000.0,
        q: 1.0,
        gain_db: 3.0,
        kind: None,
        enabled: true,
    }
}
