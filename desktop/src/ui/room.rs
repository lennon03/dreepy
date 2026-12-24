//! "Atmos and room": how Atmos songs play, their head models, and the room file for stereo songs.

use std::path::{Path, PathBuf};

use dreepy_core::{hrtf_assets, sofa_id, spatial::is_wide, spatial_hrtf_id, spatial_modes};
use gpui::{
    AnyElement, App, FontWeight, InteractiveElement, IntoElement, ParentElement, PathPromptOptions,
    SharedString, StatefulInteractiveElement, Styled, div, prelude::FluentBuilder, px, rgb, rgba,
};

use crate::dreepy::state::{self, View};

use crate::ui::components::segmented_control::segmented_control;

use super::widgets::{LINE, btn, column, confirm, hint, line, text, title, trash};

/// A SOFA file larger than this is not one for headphones.
const MAX_SOFA_BYTES: u64 = 200 * 1024 * 1024;

/// The user's own head models: (id, name), from the files in the head model folder.
pub fn own_heads(dir: &Path) -> Vec<(String, String)> {
    let mut heads: Vec<(String, String)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let id = path.file_stem()?.to_str()?.to_string();
            if path.extension()? != "sofa" || !dreepy_core::spatial::own_head(&id) {
                return None;
            }
            let name = std::fs::read_to_string(path.with_extension("name"))
                .ok()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| id.clone());
            Some((id, name))
        })
        .collect();
    heads.sort_by(|a, b| a.1.cmp(&b.1));
    heads
}

/// Copies a SOFA file into the head model folder, after the decoder has taken it. Gives its id.
pub fn add_sofa(dir: &Path, file: &Path) -> Result<String, String> {
    let size = std::fs::metadata(file).map_err(|e| e.to_string())?.len();
    if size > MAX_SOFA_BYTES {
        return Err("The file is too large for a head model.".into());
    }
    let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
    let id = sofa_id(bytes.clone());
    dreepy_core::atmos::Decoder::new(&format!("binaural-{id}"), Some(&bytes))
        .map_err(|e| format!("This file cannot be used: {e}"))?;
    let name = file
        .file_stem()
        .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        std::fs::write(dir.join(format!("{id}.sofa")), &bytes)?;
        std::fs::write(dir.join(format!("{id}.name")), name)
    };
    write().map_err(|e| format!("Could not save the head model: {e}"))?;
    Ok(id)
}

/// The render with `head` and the speaker layout.
fn render_of(head: &str, wide: bool) -> String {
    if head == "stereo" || !wide {
        head.into()
    } else {
        format!("{head}+916")
    }
}

/// True when the head model of `mode` is there (or needs none).
fn ready(mode: &str, dir: &Path) -> bool {
    match spatial_hrtf_id(mode.into()) {
        None => true,
        Some(id) => match hrtf_assets().into_iter().find(|a| a.id == id) {
            Some(a) if a.url.is_empty() => true,
            // the size is enough to show it; the decoder checks the file itself
            Some(a) => std::fs::metadata(dir.join(a.file)).is_ok_and(|m| m.len() == a.bytes),
            None => dir.join(format!("{id}.sofa")).is_file(),
        },
    }
}

/// Picks a render; its head model is downloaded when it is not there yet.
fn choose(cx: &mut App, mode: String) {
    state::set_spatial_mode(mode.clone());
    cx.refresh_windows();
    download(cx, &mode);
}

fn download(cx: &mut App, mode: &str) {
    let Some(v) = state::view() else {
        return;
    };
    let dir = state::hrtf_dir(&v.data_dir);
    if ready(mode, &dir) {
        return;
    }
    let Some(asset) =
        spatial_hrtf_id(mode.into()).and_then(|id| hrtf_assets().into_iter().find(|a| a.id == id))
    else {
        return;
    };
    #[cfg(feature = "online")]
    super::download::start(cx, asset, dir);
    #[cfg(not(feature = "online"))]
    {
        let _ = (cx, asset);
        state::set_problem(Some(
            "This build cannot download head models. Use the Dreepy head or your own SOFA file."
                .into(),
        ));
    }
}

pub fn render(v: &View) -> AnyElement {
    column()
        .child(atmos(v))
        .child(room_file(v))
        .into_any_element()
}

/// What a head's card says under its line: the download, or what choosing it downloads.
fn says(mode: &str, chosen: bool, dir: &Path, status: &Option<Status>) -> String {
    let Some(id) = spatial_hrtf_id(mode.into()) else {
        return String::new();
    };
    match status {
        Some(Status::Loading { id: of, percent }) if of == &id => {
            return format!("Downloading {percent}%");
        }
        Some(Status::Failed(e)) if chosen => return format!("The download failed: {e}"),
        _ => {}
    }
    match hrtf_assets().into_iter().find(|a| a.id == id) {
        Some(a) if !ready(mode, dir) => {
            format!("Downloads {:.0} MB once", a.bytes as f64 / 1e6)
        }
        _ => String::new(),
    }
}

fn head_card(
    id: String,
    name: String,
    line_: &'static str,
    note: String,
    chosen: bool,
    choose_: impl Fn(&mut App) + 'static,
) -> gpui::Stateful<gpui::Div> {
    div()
        .id(SharedString::from(id))
        .flex()
        .flex_col()
        .gap(px(4.0))
        .flex_1()
        .min_w(px(300.0))
        .min_h(px(104.0))
        .px(px(16.0))
        .py(px(14.0))
        .rounded(px(12.0))
        .border_1()
        .cursor_pointer()
        .when(chosen, |d| {
            d.border_color(rgb(0x507fc4)).bg(rgba(0x3766_ad26))
        })
        .when(!chosen, |d| {
            d.border_color(rgba(LINE))
                .hover(|d| d.border_color(rgba(0x8080_80a0)))
        })
        .child(
            div()
                .text_size(px(15.0))
                .font_weight(FontWeight::SEMIBOLD)
                .truncate()
                .child(name),
        )
        .child(hint(line_))
        .child(hint(note).mt_auto().text_xs())
        .on_click(move |_, _, cx| choose_(cx))
}

fn setting(name: &'static str, sub: &'static str, control: impl IntoElement) -> gpui::Div {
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
                .child(hint(sub).text_xs()),
        )
        .child(control)
}

fn rows() -> gpui::Div {
    div()
        .flex()
        .flex_col()
        .w_full()
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(12.0))
}

fn atmos(v: &View) -> impl IntoElement {
    let dir = state::hrtf_dir(&v.data_dir);
    let mode = v.settings.spatial_mode.clone();
    let wide = is_wide(&mode);
    let head = dreepy_core::spatial::base(&mode).to_string();
    let own = own_heads(&dir);
    #[cfg(feature = "online")]
    let status = super::download::status();
    #[cfg(not(feature = "online"))]
    let status: Option<Status> = None;

    let mut heads = div().flex().flex_wrap().gap(px(12.0)).w_full();
    for m in spatial_modes() {
        let (name, line_) = match m.as_str() {
            "binaural-dreepy" => ("Dreepy head", "Natural. Start here"),
            "binaural-ku100" => ("KU100 head", "Studio dummy head, drier"),
            "binaural-kemar" => ("KEMAR head", "Lab dummy head"),
            _ => ("Stereo", "No 3D, for speakers"),
        };
        let chosen = m == head;
        let note = says(&m, chosen, &dir, &status);
        let to = m.clone();
        heads = heads.child(head_card(
            format!("dreepy-head-{m}"),
            name.into(),
            line_,
            note,
            chosen,
            move |cx| choose(cx, render_of(&to, wide)),
        ));
    }
    for (id, name) in own {
        let m = format!("binaural-{id}");
        let chosen = m == head;
        let dir = dir.clone();
        let shown = name.clone();
        let to = m.clone();
        let remove = trash(
            SharedString::from(format!("dreepy-head-remove-{id}")),
            move |_, cx| {
                cx.stop_propagation();
                let (id, dir) = (id.clone(), dir.clone());
                confirm(
                    cx,
                    "Remove head model",
                    format!("Remove \"{shown}\"?"),
                    "Remove",
                    move |_, cx| {
                        let _ = std::fs::remove_file(dir.join(format!("{id}.sofa")));
                        let _ = std::fs::remove_file(dir.join(format!("{id}.name")));
                        if chosen {
                            choose(cx, "binaural-dreepy".into());
                        }
                        cx.refresh_windows();
                    },
                );
            },
        );
        heads = heads.child(
            head_card(
                format!("dreepy-head-{m}"),
                name,
                "Your SOFA file",
                String::new(),
                chosen,
                move |cx| choose(cx, render_of(&to, wide)),
            )
            .child(div().flex().justify_end().child(remove)),
        );
    }

    let mut settings = rows().child(setting(
        "Your own head",
        "A SOFA file (SimpleFreeFieldHRIR)",
        btn("dreepy-sofa", "Load .sofa", |_, cx| load_sofa(cx)),
    ));
    if head != "stereo" {
        let base = head.clone();
        let speakers = segmented_control::<bool>("dreepy-916")
            .option(false, "7.1.4")
            .option(true, "9.1.6")
            .selected(wide)
            .on_change(move |on, _, cx| choose(cx, render_of(&base, *on)));
        settings = settings.child(setting(
            "Virtual speakers",
            "9.1.6 adds wide and top middle speakers. Experimental",
            div().w(px(110.0)).child(speakers),
        ));
    }

    let missing = !ready(&mode, &dir) && !matches!(status, Some(Status::Loading { .. }));
    let again = mode.clone();
    column()
        .child(title("Atmos songs"))
        .child(hint(
            "In 3D on headphones. Switch heads while a song plays.",
        ))
        .child(heads)
        .child(settings)
        .children(missing.then(|| {
            line()
                .child(hint(
                    "Atmos songs play in stereo until the head model is here.",
                ))
                .child(btn("dreepy-download", "Download", move |_, cx| {
                    download(cx, &again)
                }))
        }))
}

/// What a head model download is doing.
#[cfg_attr(not(feature = "online"), allow(dead_code))]
#[derive(Debug, Clone)]
pub enum Status {
    Loading { id: String, percent: u64 },
    Failed(String),
}

fn file_prompt(cx: &mut App, prompt: &str, take: impl FnOnce(&mut App, PathBuf) + 'static) {
    let path = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: Some(prompt.to_string().into()),
    });
    cx.spawn(async move |cx| {
        let picked = path.await;
        cx.update(|cx| match picked {
            Ok(Ok(Some(paths))) => {
                if let Some(path) = paths.into_iter().next() {
                    take(cx, path);
                }
            }
            Ok(Err(e)) => {
                state::set_problem(Some(format!("Could not open the file dialog: {e}")));
                cx.refresh_windows();
            }
            _ => {}
        });
    })
    .detach();
}

fn load_sofa(cx: &mut App) {
    file_prompt(cx, "Choose a SOFA file", |cx, path| {
        let Some(v) = state::view() else {
            return;
        };
        match add_sofa(&state::hrtf_dir(&v.data_dir), &path) {
            Ok(id) => {
                let wide = is_wide(&v.settings.spatial_mode);
                state::set_problem(None);
                choose(cx, render_of(&format!("binaural-{id}"), wide));
            }
            Err(e) => state::set_problem(Some(e)),
        }
        cx.refresh_windows();
    });
}

fn room_file(v: &View) -> impl IntoElement {
    let name = v
        .room_file
        .as_ref()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().into_owned());
    let has = name.is_some();
    let sub = name.unwrap_or_else(|| {
        "A room's sound for headphones (BRIR): a WAV with 4 channels (L to L, L to R, R to L, R to R), 2 or 1.".into()
    });
    column()
        .child(title("Stereo songs"))
        .child(hint("Also Atmos songs played as Stereo."))
        .child(
            rows().child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(12.0))
                    .px(px(16.0))
                    .py(px(12.0))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(text("Room file"))
                            .child(hint(sub).text_xs()),
                    )
                    .when(has, |this| {
                        this.child(btn("dreepy-room-remove", "Remove", |_, cx| {
                            state::set_room_file(None);
                            cx.refresh_windows();
                        }))
                    })
                    .child(btn("dreepy-room-load", "Load file", |_, cx| {
                        file_prompt(cx, "Choose a room impulse response (WAV)", |cx, path| {
                            state::set_room_file(Some(path));
                            cx.refresh_windows();
                        });
                    })),
            ),
        )
}
