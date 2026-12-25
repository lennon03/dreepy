//! The "Sync" sub page: the web version's sync dialog (connect, look at what would happen, answer the conflicts, copy), with
//! the choice of the main library and compressed copies.

use std::path::{Path, PathBuf};

use dreepy_sync::{
    client::parse_address,
    encode::{MAX_KBPS, MIN_KBPS},
    paths::{Kind, family, kind_of},
    plan::{Actions, Choice, Conflict, ListOp, Side, SyncFile},
};
use gpui::{
    AnyElement, App, Div, Entity, FontWeight, IntoElement, ParentElement, SharedString,
    StyleRefinement, Styled, Window, div, px, relative, rgba,
};

use crate::{
    dreepy::sync::{self, Done, Job, Prefs, Review},
    settings::SettingsGlobal,
    ui::components::{segmented_control::segmented_control, textbox::Textbox},
};

use super::widgets::{LINE, btn, card, check, column, hint, line, pick, primary, row, text, title};

/// More conflicts than this are not listed one by one.
const LISTED: usize = 100;

pub fn render(window: &mut Window, cx: &mut App) -> AnyElement {
    let prefs = sync::prefs();
    let address = field("dreepy-sync-address", &prefs.address, window, cx);
    let code = field("dreepy-sync-code", "", window, cx);
    let folders: Vec<PathBuf> = cx
        .global::<SettingsGlobal>()
        .model
        .read(cx)
        .scanning
        .paths
        .iter()
        .map(|p| p.as_std_path().to_path_buf())
        .collect();

    let job = sync::job();
    let body = match &*job {
        Job::Idle(error) => connect(&prefs, &folders, error.as_deref(), address, code),
        Job::Busy { step, progress, .. } => {
            let (what, share) = match progress {
                Some(p) if !p.file.is_empty() => (
                    format!(
                        "{} of {}: {}{}",
                        p.done + 1,
                        p.total,
                        if p.encoding { "compressing " } else { "" },
                        p.file
                    ),
                    Some(p.bytes as f32 / p.total_bytes.max(1) as f32),
                ),
                _ => (step.clone(), None),
            };
            column()
                .child(text(what))
                .children(share.map(bar))
                .child(hint("Keep the phone's Sync screen open."))
                .child(line().child(btn("dreepy-sync-cancel", "Cancel", |_, cx| {
                    sync::cancel();
                    cx.refresh_windows();
                })))
        }
        Job::Arrived(_) => column().child(text("Finishing…")),
        Job::Review(review) => preview(review),
        Job::Done(done) => summary(done),
    };
    drop(job);

    column()
        .child(title("Sync with phone"))
        .child(hint(
            "Songs, lyrics, covers, playlists and likes, both ways, with Dreepy on Android over your Wi-Fi. Nothing is \
             replaced unless you say so.",
        ))
        .child(body)
        .child(title("Playlist files"))
        .child(hint(
            "M3U or M3U8 playlists made elsewhere, such as ones exported from Mornye. Each becomes a playlist of the songs \
             your library has; one of the same name gets what it lacks. A sync then takes them to the phone.",
        ))
        .child(line().child(btn("dreepy-playlists-import", "Import playlists…", |_, cx| {
            sync::import_playlists(cx)
        })))
        .children(sync::imported().map(text))
        .into_any_element()
}

/// A text box that keeps what is typed while the page is open.
pub(super) fn field(id: &'static str, first: &str, window: &mut Window, cx: &mut App) -> Entity<Textbox> {
    let first: SharedString = first.to_string().into();
    window
        .use_keyed_state(id, cx, move |_, cx| {
            let input = Textbox::new_with_submit(cx, StyleRefinement::default(), |_| {});
            input.update(cx, |input, cx| input.set_value(cx, first));
            input
        })
        .read(cx)
        .clone()
}

fn connect(
    prefs: &Prefs,
    folders: &[PathBuf],
    error: Option<&str>,
    address: Entity<Textbox>,
    code: Entity<Textbox>,
) -> Div {
    let folder = prefs
        .folder
        .clone()
        .filter(|f| folders.contains(f))
        .or_else(|| folders.first().cloned());

    let main = segmented_control::<Side>("dreepy-sync-main")
        .option(Side::Computer, "This computer")
        .option(Side::Phone, "Phone")
        .selected(prefs.main)
        .on_change(|side, _, cx| {
            let side = *side;
            sync::set_prefs(|p| p.main = side);
            cx.refresh_windows();
        });
    let (other, kbps) = (
        match prefs.main {
            Side::Computer => "The phone",
            Side::Phone => "This computer",
        },
        prefs.kbps,
    );
    let settings = card()
        .child(row("Main library", main))
        .child(check(
            "dreepy-sync-compress",
            "Compressed copies",
            prefs.compress,
            |on, cx| {
                sync::set_prefs(|p| p.compress = on);
                cx.refresh_windows();
            },
        ))
        .child(hint(format!(
            "{other} gets Opus copies of lossless songs. Songs that are compressed already, Atmos and surround songs are \
             copied as they are, and so are songs only {} has. The main library's files are never changed.",
            match prefs.main {
                Side::Computer => "the phone",
                Side::Phone => "this computer",
            }
        )))
        .children(prefs.compress.then(|| {
            row(
                "Bitrate",
                line()
                    .child(btn("dreepy-sync-less", "−", move |_, cx| bitrate(cx, -32)))
                    .child(text(format!("{kbps} kb/s")))
                    .child(btn("dreepy-sync-more", "+", move |_, cx| bitrate(cx, 32))),
            )
        }));

    let Some(folder) = folder else {
        return column().child(settings).child(hint(
            "A sync copies into a folder of your library, and there is none yet. Add one under Library (an empty folder \
             is fine).",
        ));
    };
    let choose = (folders.len() > 1).then(|| {
        row(
            "Folder",
            pick(
                "dreepy-sync-folder",
                folder.clone(),
                folders.iter().map(|f| (f.clone(), name_of(f))),
                |f: &PathBuf, cx| {
                    let f = f.clone();
                    sync::set_prefs(|p| p.folder = Some(f));
                    cx.refresh_windows();
                },
            ),
        )
    });
    let start = folder.clone();
    let (address_box, code_box) = (address.clone(), code.clone());
    column()
        .child(settings)
        .child(hint(
            "On the phone: Settings, Library, Sync with a computer. Type what it shows.",
        ))
        .children(choose)
        .child(row("Phone's address", address))
        .child(row("Code", code))
        .children(error.map(|e| text(e.to_string()).text_color(gpui::rgb(0xd0605e))))
        .child(
            line().child(primary("dreepy-sync-connect", "Connect", move |_, cx| {
                let address = address_box.read(cx).value(cx).trim().to_string();
                let code = code_box.read(cx).value(cx).trim().to_string();
                sync::set_prefs(|p| {
                    p.address = address.clone();
                    p.folder = Some(start.clone());
                });
                if parse_address(&address).is_none() {
                    *sync::job() = Job::Idle(Some(
                        "That is not an address of your network. It looks like 192.168.1.20."
                            .into(),
                    ));
                } else if code.is_empty() {
                    *sync::job() = Job::Idle(Some("Type the code the phone shows.".into()));
                } else {
                    sync::compare(cx, start.clone(), code);
                }
                cx.refresh_windows();
            })),
        )
}

fn bitrate(cx: &mut App, by: i32) {
    sync::set_prefs(|p| {
        p.kbps = p.kbps.saturating_add_signed(by).clamp(MIN_KBPS, MAX_KBPS);
    });
    cx.refresh_windows();
}

fn name_of(folder: &Path) -> SharedString {
    folder.display().to_string().into()
}

fn bar(share: f32) -> Div {
    div()
        .w_full()
        .h(px(6.0))
        .rounded(px(3.0))
        .bg(rgba(LINE))
        .child(
            div()
                .h_full()
                .rounded(px(3.0))
                .bg(gpui::rgb(0x507fc4))
                .w(relative(share.clamp(0.0, 1.0))),
        )
}

fn plural(n: usize, what: &str) -> String {
    format!("{n} {what}{}", if n == 1 { "" } else { "s" })
}

fn size(n: u64) -> String {
    let n = n as f64;
    if n < 1e6 {
        format!("{} KB", (n / 1e3).round().max(1.0))
    } else if n < 1e9 {
        format!("{:.1} MB", n / 1e6)
    } else {
        format!("{:.2} GB", n / 1e9)
    }
}

fn length(sec: Option<f64>) -> String {
    sec.map_or_else(String::new, |s| {
        let s = s.round() as u64;
        format!("{}:{:02}", s / 60, s % 60)
    })
}

fn date(ms: u64) -> String {
    i64::try_from(ms)
        .ok()
        .filter(|&ms| ms > 0)
        .and_then(chrono::DateTime::from_timestamp_millis)
        .map_or_else(String::new, |d| {
            d.with_timezone(&chrono::Local)
                .format("%-d %b %Y")
                .to_string()
        })
}

/// What goes to a side.
fn about(actions: &Actions, to: Side) -> String {
    let moving: Vec<_> = actions.transfers.iter().filter(|t| t.from != to).collect();
    let songs = moving
        .iter()
        .filter(|t| kind_of(&t.to) == Some(Kind::Song))
        .count();
    let copies = moving.iter().filter(|t| t.opus.is_some()).count();
    let lists = actions.lists(to).len();
    let mut parts = Vec::new();
    if songs > 0 {
        let compressed = if copies > 0 {
            format!(" ({copies} as Opus)")
        } else {
            String::new()
        };
        parts.push(format!("{}{compressed}", plural(songs, "song")));
    }
    if moving.len() > songs {
        parts.push(plural(moving.len() - songs, "lyric or cover file"));
    }
    if lists > 0 {
        parts.push(plural(lists, "playlist change"));
    }
    if parts.is_empty() {
        return "Nothing".into();
    }
    let bytes: u64 = moving.iter().map(|t| t.size).sum();
    let before = if copies > 0 {
        " before compressing"
    } else {
        ""
    };
    let total = if moving.is_empty() {
        String::new()
    } else {
        format!(", {}{before}", size(bytes))
    };
    format!("{}{total}", parts.join(", "))
}

fn who(side: Side) -> &'static str {
    match side {
        Side::Computer => "This computer",
        Side::Phone => "Phone",
    }
}

/// What the answers would replace.
fn replaced(actions: &Actions) -> Vec<String> {
    let on = |side: Side| match side {
        Side::Computer => "this computer",
        Side::Phone => "the phone",
    };
    let files = actions
        .transfers
        .iter()
        .filter(|t| t.replace)
        .map(|t| format!("{} on {}", t.to, on(t.from.other())));
    let lists = Side::BOTH.into_iter().flat_map(|side| {
        actions
            .lists(side)
            .iter()
            .filter(|op| matches!(op, ListOp::Set { .. }))
            .map(move |op| format!("Playlist \"{}\" on {}", op.name(), on(side)))
    });
    files.chain(lists).collect()
}

fn choose(id: String, choice: Choice, cx: &mut App) {
    if let Job::Review(review) = &mut *sync::job() {
        review.choices.insert(id, choice);
    }
    cx.refresh_windows();
}

fn confirming(on: bool, cx: &mut App) {
    if let Job::Review(review) = &mut *sync::job() {
        review.confirming = on;
    }
    cx.refresh_windows();
}

fn file_options(review: &Review, conflict: Option<&Conflict>) -> Vec<(Choice, &'static str)> {
    let plan = &review.session.plan;
    // a compressed copy never replaces the main library's file
    let copy_side = match conflict {
        Some(Conflict::File {
            computer, phone, ..
        }) => [(Side::Computer, computer), (Side::Phone, phone)]
            .into_iter()
            .find(|(side, f)| f.copy && *side != plan.options.main)
            .map(|(side, _)| side),
        _ => None,
    };
    let mut out = vec![(Choice::Both, "Keep both")];
    if copy_side != Some(Side::Phone) {
        out.push((Choice::Phone, "Use phone's"));
    }
    if plan.phone.writable && copy_side != Some(Side::Computer) {
        out.push((Choice::Computer, "Use computer's"));
    }
    out.push((Choice::Skip, "Skip"));
    out
}

const LIST_OPTIONS: [(Choice, &str); 4] = [
    (Choice::Combine, "Combine"),
    (Choice::Phone, "Use phone's"),
    (Choice::Computer, "Use computer's"),
    (Choice::Both, "Keep both"),
];

fn segmented(
    id: String,
    options: &[(Choice, &'static str)],
    selected: Option<Choice>,
    on: impl Fn(Choice, &mut App) + 'static,
) -> impl IntoElement {
    let mut control = segmented_control::<Choice>(SharedString::from(id));
    for (choice, name) in options {
        control = control.option(*choice, *name);
    }
    if let Some(selected) = selected {
        control = control.selected(selected);
    }
    control.on_change(move |c, _, cx| on(*c, cx))
}

fn all_row(
    id: &'static str,
    review: &Review,
    ids: Vec<String>,
    options: &[(Choice, &'static str)],
) -> Div {
    let first = ids.first().and_then(|i| review.choices.get(i)).copied();
    let shared = first.filter(|c| ids.iter().all(|i| review.choices.get(i) == Some(c)));
    row(
        "Apply to all",
        segmented(id.into(), options, shared, move |c, cx| {
            if let Job::Review(review) = &mut *sync::job() {
                for i in &ids {
                    review.choices.insert(i.clone(), c);
                }
            }
            cx.refresh_windows();
        }),
    )
}

fn file_line(side: Side, f: &SyncFile) -> Div {
    let format = f.real.rsplit('.').next().unwrap_or("").to_uppercase();
    let parts = [size(f.size), format, length(f.sec), date(f.mtime)];
    let parts: Vec<String> = parts.into_iter().filter(|p| !p.is_empty()).collect();
    hint(format!("{}: {}", who(side), parts.join(" · "))).text_xs()
}

fn name(text_: impl Into<SharedString>) -> Div {
    text(text_).font_weight(FontWeight::MEDIUM)
}

fn preview(review: &Review) -> Div {
    let session = &review.session;
    let plan = &session.plan;
    let actions = review.actions();
    let replaced = replaced(&actions);

    if review.confirming {
        let more =
            (replaced.len() > LISTED).then(|| format!("and {} more", replaced.len() - LISTED));
        return column()
            .child(text("These are replaced, and the old version is gone:"))
            .children(replaced.into_iter().take(LISTED).map(hint))
            .children(more.map(hint))
            .child(
                line()
                    .child(btn("dreepy-sync-back", "Back", |_, cx| {
                        confirming(false, cx)
                    }))
                    .child(primary(
                        "dreepy-sync-replace",
                        "Replace and sync",
                        |_, cx| sync::execute(cx),
                    )),
            );
    }

    let nothing = actions.transfers.is_empty()
        && actions.computer_lists.is_empty()
        && actions.phone_lists.is_empty()
        && actions.left.is_empty();
    let mut out = column().child(
        card()
            .child(row("To the phone", text(about(&actions, Side::Phone))))
            .child(row(
                "To this computer",
                text(about(&actions, Side::Computer)),
            )),
    );
    if !plan.phone.writable {
        out = out.child(hint(
            "The phone has not allowed changes to its folder, so songs only come from it. Allow it on the phone's Sync \
             screen and connect again to send to it.",
        ));
    }
    let bad: Vec<&String> = session.bad.iter().chain(&plan.rejected).collect();
    if !bad.is_empty() {
        let some: Vec<&str> = bad.iter().take(3).map(|s| s.as_str()).collect();
        out = out.child(hint(format!(
            "{} cannot be copied because the other device cannot hold the name: {}{}",
            plural(bad.len(), "file"),
            some.join(", "),
            if bad.len() > 3 { "…" } else { "" }
        )));
    }
    if plan.left > 0 {
        out = out.child(
            line()
                .child(hint(format!(
                    "{} left as before.",
                    plural(plan.left, "difference")
                )))
                .child(btn("dreepy-sync-forget", "Ask again", |_, cx| {
                    sync::forget();
                    cx.refresh_windows();
                })),
        );
    }

    let files: Vec<&Conflict> = plan
        .conflicts
        .iter()
        .filter(|c| matches!(c, Conflict::File { .. }))
        .collect();
    if !files.is_empty() {
        out = out.child(title(if files.len() == 1 {
            "1 file differs".to_string()
        } else {
            format!("{} files differ", files.len())
        }));
        if files.len() > 1 {
            let ids = files.iter().map(|c| c.id().to_string()).collect();
            out = out.child(all_row(
                "dreepy-sync-all-files",
                review,
                ids,
                &file_options(review, None),
            ));
        }
        for (i, c) in files.iter().enumerate().take(LISTED) {
            let Conflict::File {
                id,
                computer,
                phone,
                ..
            } = c
            else {
                continue;
            };
            let key = id.clone();
            out = out.child(
                card()
                    .child(name(computer.real.clone()))
                    .child(file_line(Side::Computer, computer))
                    .child(file_line(Side::Phone, phone))
                    .child(segmented(
                        format!("dreepy-sync-file-{i}"),
                        &file_options(review, Some(c)),
                        review.choices.get(id).copied(),
                        move |choice, cx| choose(key.clone(), choice, cx),
                    )),
            );
        }
        if files.len() > LISTED {
            out = out.child(hint(format!(
                "{} more are not listed. \"Apply to all\" covers them.",
                files.len() - LISTED
            )));
        }
    }

    let lists: Vec<&Conflict> = plan
        .conflicts
        .iter()
        .filter(|c| matches!(c, Conflict::List { .. }))
        .collect();
    if !lists.is_empty() {
        out = out.child(title(if lists.len() == 1 {
            "1 playlist differs".to_string()
        } else {
            format!("{} playlists differ", lists.len())
        }));
        if lists.len() > 1 {
            let ids = lists.iter().map(|c| c.id().to_string()).collect();
            out = out.child(all_row("dreepy-sync-all-lists", review, ids, &LIST_OPTIONS));
        }
        for (i, c) in lists.iter().enumerate().take(LISTED) {
            let Conflict::List {
                id,
                name: list,
                computer,
                phone,
            } = c
            else {
                continue;
            };
            let key = id.clone();
            out = out.child(
                card()
                    .child(name(list.clone()))
                    .child(hint(list_line(plan, Side::Computer, computer, phone)).text_xs())
                    .child(hint(list_line(plan, Side::Phone, phone, computer)).text_xs())
                    .children(
                        (only(computer, phone).is_empty() && only(phone, computer).is_empty())
                            .then(|| hint("The order differs.").text_xs()),
                    )
                    .child(segmented(
                        format!("dreepy-sync-list-{i}"),
                        &LIST_OPTIONS,
                        review.choices.get(id).copied(),
                        move |choice, cx| choose(key.clone(), choice, cx),
                    )),
            );
        }
    }

    if nothing {
        out = out.child(text("Both are up to date."));
    } else {
        out = out.child(hint(
            "Deletions are not carried over: what you removed on one side only comes back from the other.",
        ));
    }
    let ask = !replaced.is_empty();
    let close = btn(
        "dreepy-sync-close",
        if nothing { "Close" } else { "Cancel" },
        |_, cx| {
            sync::close();
            cx.refresh_windows();
        },
    );
    out.child(line().child(close).children((!nothing).then(|| {
        primary("dreepy-sync-go", "Sync", move |_, cx| {
            if ask {
                confirming(true, cx);
            } else {
                sync::execute(cx);
            }
        })
    })))
}

fn only<'a>(a: &'a [String], b: &[String]) -> Vec<&'a String> {
    a.iter().filter(|x| !b.contains(x)).collect()
}

/// "This computer: 12 songs, 2 of them only here (A, B)."
fn list_line(
    plan: &dreepy_sync::plan::Plan,
    side: Side,
    mine: &[String],
    theirs: &[String],
) -> String {
    let title_of = |fam: &str| {
        plan.computer
            .files
            .iter()
            .chain(&plan.phone.files)
            .find(|f| family(&f.path) == fam)
            .map_or_else(
                || fam.to_string(),
                |f| {
                    Path::new(&f.path)
                        .file_stem()
                        .map_or_else(String::new, |s| s.to_string_lossy().into_owned())
                },
            )
    };
    let alone = only(mine, theirs);
    let mut out = format!("{}: {}", who(side), plural(mine.len(), "song"));
    if !alone.is_empty() {
        let some: Vec<String> = alone.iter().take(2).map(|f| title_of(f)).collect();
        out.push_str(&format!(
            ", {} of them only there ({}{})",
            alone.len(),
            some.join(", "),
            if alone.len() > 2 { "…" } else { "" }
        ));
    }
    out
}

fn summary(done: &Done) -> Div {
    let o = &done.outcome;
    let head = match &o.stopped {
        Some(why) => format!("Stopped: {why}"),
        None if !o.failed.is_empty() => "Done, but not everything was copied.".into(),
        None => "Done.".into(),
    };
    let compressed = if o.compressed > 0 {
        format!(" ({} as Opus)", o.compressed)
    } else {
        String::new()
    };
    let mut out = column().child(text(head)).child(
        card()
            .child(row(
                "To the phone",
                text(format!(
                    "{}{}",
                    plural(o.to_phone, "file"),
                    if o.to_phone > 0 {
                        compressed.clone()
                    } else {
                        String::new()
                    }
                )),
            ))
            .child(row(
                "To this computer",
                text(format!(
                    "{}{}",
                    plural(o.to_computer, "file"),
                    if o.to_phone == 0 {
                        compressed
                    } else {
                        String::new()
                    }
                )),
            ))
            .children(
                o.stopped
                    .is_none()
                    .then(|| row("Playlist changes", text(o.lists.to_string()))),
            ),
    );
    if o.stopped.is_some() {
        out = out.child(hint(
            "Sync again to copy the rest: what is there already is skipped.",
        ));
    }
    if done.unread > 0 {
        out = out.child(hint(format!(
            "{} arrived that the library has not read, so playlists may miss them.",
            plural(done.unread, "song")
        )));
    }
    if let Some(why) = &done.lists_problem {
        out = out.child(hint(format!("The playlists here were not changed: {why}")));
    }
    out.children(
        o.failed
            .iter()
            .take(LISTED)
            .map(|(path, why)| hint(format!("{path}: {why}")).text_xs()),
    )
    .child(line().child(primary("dreepy-sync-done", "Close", |_, cx| {
        sync::close();
        cx.refresh_windows();
    })))
}
