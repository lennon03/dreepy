//! "Equalizer": the fixed filters, and the Equalizer APO text format in and out.

use std::path::PathBuf;

use dreepy_core::{format_peq, parse_peq};
use gpui::{AnyElement, App, IntoElement, ParentElement, PathPromptOptions};

use crate::dreepy::state::{self, View};

use super::{
    session::session,
    sound::{MAX_FILTERS, filter_rows, new_filter},
    widgets::{btn, card, check, column, edit, fold_cap, hint, line, message, title},
};

pub fn render(v: &View, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let mut body = card()
        .child(
            check("dreepy-eq-on", "Equalizer", s.fixed_enabled, |on, cx| {
                edit(cx, |s| s.fixed_enabled = on)
            })
            .subtext("Filters that are the same at every volume. Hummingbird's own equalizer stays separate."),
        )
        .child(
            line()
                .child(btn("dreepy-eq-import", "Import", |_, cx| import(cx)))
                .child(btn("dreepy-eq-export", "Export", |_, cx| export(cx))),
        );
    body = body.children(session(cx).message.clone().map(hint));
    for (i, f) in s.fixed_filters.iter().enumerate() {
        body = body.child(filter_rows(
            format!("dreepy-fixed-{i}"),
            i,
            f,
            Some(()),
            move |cx, change| edit(cx, |s| change(&mut s.fixed_filters, i)),
        ));
    }
    if s.fixed_filters.len() < MAX_FILTERS {
        body = body.child(line().child(btn("dreepy-eq-add", "Add filter", |_, cx| {
            edit(cx, |s| s.fixed_filters.push(new_filter()))
        })));
    }
    column()
        .child(title("Fixed filters"))
        .child(body)
        .into_any_element()
}

/// Takes a filter file's bands (and preamp) in place of the fixed filters.
pub fn import_text(text: &str, cx: &mut App) {
    let parsed = parse_peq(text.to_string(), MAX_FILTERS as u32);
    if parsed.filters.is_empty() {
        message(cx, "There are no filters in that file.");
        return;
    }
    let count = parsed.filters.len();
    if parsed.preamp_db.is_some() {
        fold_cap(cx);
    }
    edit(cx, |s| {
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
    let text = format_peq(v.settings.fixed_filters, v.settings.preamp_db);
    save_as(cx, "dreepy-eq.txt", text);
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
