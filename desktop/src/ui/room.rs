//! "Atmos and room": how Atmos songs play, their head models, and the room file for stereo songs.

use std::path::{Path, PathBuf};

use dreepy_core::{
    hrtf_assets, sofa_id, spatial::is_wide, spatial_hrtf_id, spatial_mode_name, spatial_modes,
};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, PathPromptOptions, SharedString, Styled, div,
    prelude::FluentBuilder,
};

use crate::dreepy::state::{self, View};

use super::widgets::{
    btn, card, check, column, confirm, hint, line, pick, row, text, title, trash,
};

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

fn atmos(v: &View) -> impl IntoElement {
    let dir = state::hrtf_dir(&v.data_dir);
    let mode = v.settings.spatial_mode.clone();
    let wide = is_wide(&mode);
    let head = dreepy_core::spatial::base(&mode).to_string();
    let own = own_heads(&dir);

    let mut options: Vec<(String, SharedString)> = spatial_modes()
        .into_iter()
        .map(|m| (m.clone(), spatial_mode_name(m).into()))
        .collect();
    options.extend(own.iter().map(|(id, name)| {
        (
            format!("binaural-{id}"),
            format!("Your head: {name}").into(),
        )
    }));
    let picker = pick("dreepy-spatial", head.clone(), options, move |to, cx| {
        choose(cx, render_of(to, wide));
    })
    .full_width();

    let mut body = card()
        .child(title("Atmos songs"))
        .child(hint(
            "In 3D on headphones. The head can be changed while a song plays.",
        ))
        .child(row("Play as", picker));
    if head != "stereo" {
        let base = head.clone();
        body = body.child(
            check(
                "dreepy-916",
                "9.1.6 virtual speakers",
                wide,
                move |on, cx| {
                    choose(cx, render_of(&base, on));
                },
            )
            .subtext("Adds wide and top middle speakers to 7.1.4. Experimental."),
        );
    }

    #[cfg(feature = "online")]
    let status = super::download::status();
    #[cfg(not(feature = "online"))]
    let status: Option<super::room::Status> = None;

    let asset =
        spatial_hrtf_id(mode.clone()).and_then(|id| hrtf_assets().into_iter().find(|a| a.id == id));
    match status {
        Some(Status::Loading { id, percent }) => {
            body = body.child(text(format!(
                "Downloading the {id} head model: {percent} %"
            )));
        }
        other => {
            if let Some(Status::Failed(e)) = other {
                body = body.child(text(format!("The download failed: {e}")));
            }
            if !ready(&mode, &dir) {
                let size = asset.map_or(0, |a| a.bytes / 1_000_000);
                let mode = mode.clone();
                body = body
                    .child(hint(
                        "Atmos songs play in stereo until the head model is here.",
                    ))
                    .child(line().child(btn(
                        "dreepy-download",
                        format!("Download ({size} MB)"),
                        move |_, cx| download(cx, &mode),
                    )));
            }
        }
    }

    body = body.child(
        line()
            .child(btn("dreepy-sofa", "Load your own head (.sofa)", |_, cx| {
                load_sofa(cx)
            }))
            .child(hint("A SOFA file (SimpleFreeFieldHRIR)")),
    );
    for (id, name) in own {
        let current = head == format!("binaural-{id}");
        let dir = dir.clone();
        let shown = name.clone();
        body = body.child(
            line()
                .flex_nowrap()
                .child(div().flex_1().child(text(name)))
                .child(trash(
                    SharedString::from(format!("dreepy-head-remove-{id}")),
                    move |_, cx| {
                        let (id, dir) = (id.clone(), dir.clone());
                        confirm(
                            cx,
                            "Remove head model",
                            format!("Remove \"{shown}\"?"),
                            "Remove",
                            move |_, cx| {
                                let _ = std::fs::remove_file(dir.join(format!("{id}.sofa")));
                                let _ = std::fs::remove_file(dir.join(format!("{id}.name")));
                                if current {
                                    choose(cx, "binaural-dreepy".into());
                                }
                                cx.refresh_windows();
                            },
                        );
                    },
                )),
        );
    }
    body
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
    card()
        .child(title("Stereo songs"))
        .child(hint("A room's sound for headphones (BRIR): a WAV with 4 channels (L to L, L to R, R to L, R to R), 2 or 1. \
             Atmos songs rendered for headphones skip it.",
        ))
        .child(row(
            "Room file",
            text(name.clone().unwrap_or_else(|| "None".into())),
        ))
        .child(
            line()
                .child(btn("dreepy-room-load", "Choose file", |_, cx| {
                    file_prompt(cx, "Choose a room impulse response (WAV)", |cx, path| {
                        state::set_room_file(Some(path));
                        cx.refresh_windows();
                    });
                }))
                .when(name.is_some(), |this| {
                    this.child(btn("dreepy-room-remove", "Remove", |_, cx| {
                        state::set_room_file(None);
                        cx.refresh_windows();
                    }))
                }),
        )
}
