//! The "Wishlist" sub page: an artist's discography with what the library has marked, the rest to wish for, the list with
//! its shop searches, the watched folder, and sending to the phone.

use std::path::{Path, PathBuf};

use dreepy_sync::wishlist::{Release, Wish, plain};
use gpui::{
    AnyElement, App, Div, IntoElement, ParentElement, PathPromptOptions, SharedString, Styled, Window, div, img, px,
};

use crate::{
    dreepy::wishlist::{self, Looking, View},
    ui::models::Models,
};

use super::{
    sync::field,
    widgets::{btn, card, check, column, hint, line, pick, primary, row, text, title},
};

pub fn render(window: &mut Window, cx: &mut App) -> AnyElement {
    let view = wishlist::view();
    let artist = field("dreepy-wish-artist", &view.browse.artist, window, cx);
    let page = column()
        .child(title("Wishlist"))
        .child(hint(
            "See everything an artist has released, what you have, and wish for the rest. Off until you switch it on; then \
             the artist's name is sent to Deezer when you look someone up.",
        ))
        .child(check("dreepy-wish-on", "Wishlist", view.enabled, |on, cx| {
            wishlist::set_enabled(on);
            cx.refresh_windows();
        }));
    if !view.enabled {
        return page.into_any_element();
    }

    let playing = cx.global::<Models>().metadata.read(cx).artist.clone();
    let typed = artist.clone();
    let search = line()
        .child(primary("dreepy-wish-look", "Show discography", move |_, cx| {
            wishlist::look_up(typed.read(cx).value(cx).to_string());
            cx.refresh_windows();
        }))
        .children(playing.map(|name| {
            let name = name.to_string();
            btn("dreepy-wish-playing", format!("Of {name}"), move |_, cx| {
                wishlist::look_up(name.clone());
                cx.refresh_windows();
            })
        }));

    page.child(row("Artist", artist))
        .child(search)
        .child(discography(&view))
        .child(title("Wished for"))
        .child(wished(&view))
        .child(title("Bought music"))
        .child(watched(&view, cx))
        .child(title("Phone"))
        .child(check("dreepy-wish-push", "Send wished songs to the phone", view.to_phone, |on, cx| {
            wishlist::set_send_to_phone(on);
            cx.refresh_windows();
        }))
        .child(hint(
            "The list is the same on both while they are linked (Phone tab). On the phone, choose where the songs go: \
             Settings, Sync with computer, Get new songs from the computer.",
        ))
        .children(view.message.clone().map(hint))
        .into_any_element()
}

fn cover(url: &str) -> Div {
    let side = px(40.0);
    let frame = div().w(side).h(side).flex_shrink_0().rounded(px(4.0)).overflow_hidden();
    match wishlist::cover(url) {
        Some(file) => frame.child(img(file).w(side).h(side)),
        None => frame,
    }
}

/// A cover, two lines and what can be done.
fn entry(url: Option<&str>, name: String, about: String, controls: Div) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(10.0))
        .w_full()
        .min_w_0()
        .children(url.map(cover))
        .child(div().flex().flex_col().flex_1().min_w_0().child(text(name)).child(hint(about)))
        .child(controls.flex().flex_shrink_0().gap(px(6.0)).items_center())
}

/// "Wish", "Remove", or a mark for what the library has.
fn wish_control(id: String, wished: bool, owned: bool, add: impl Fn() + 'static, key: String) -> AnyElement {
    if owned {
        return hint("In your library").into_any_element();
    }
    let id = SharedString::from(id);
    if wished {
        btn(id, "Remove", move |_, cx| {
            wishlist::remove(&key);
            cx.refresh_windows();
        })
        .into_any_element()
    } else {
        btn(id, "Wish", move |_, cx| {
            add();
            cx.refresh_windows();
        })
        .into_any_element()
    }
}

fn discography(view: &View) -> Div {
    let browse = &view.browse;
    let said = match browse.state {
        Looking::Nothing => return column(),
        Looking::Busy => Some(format!("Looking for {}…", browse.artist)),
        Looking::NotFound => Some(format!("Deezer has no artist called {}.", browse.artist)),
        Looking::Offline => Some("Deezer could not be reached.".to_string()),
        Looking::Found => None,
    };
    if let Some(said) = said {
        return column().child(hint(said));
    }
    let artist = browse.artist.clone();
    let wished: Vec<&str> = view.wishes.iter().map(|w| w.key.as_str()).collect();
    // what the library has of this artist, by name: the same comparing as for a wish
    let owned = wishlist::owned_of(&artist, &browse.releases, browse.tracks.as_deref().unwrap_or_default(), browse.open);
    browse.releases.iter().fold(card().child(text(artist.clone())), |list, r| {
        let key = format!("release:{}", r.id);
        let id = r.id;
        let open = browse.open == Some(id);
        let about = [r.year.map(|y| y.to_string()), Some(r.kind.clone())].into_iter().flatten().collect::<Vec<_>>().join(" · ");
        let (name, release) = (artist.clone(), r.clone());
        let controls = div()
            .child(btn(
                SharedString::from(format!("dreepy-wish-songs-{id}")),
                if open { "Hide songs" } else { "Songs" },
                move |_, cx| {
                    wishlist::open_release((!open).then_some(id));
                    cx.refresh_windows();
                },
            ))
            .child(wish_control(
                format!("dreepy-wish-release-{id}"),
                wished.contains(&key.as_str()),
                owned.releases.contains(&plain(&r.title)),
                move || wishlist::add_release(&name, &release),
                key,
            ));
        let mut list = list.child(entry(Some(&r.cover), r.title.clone(), about, controls));
        if open {
            list = list.child(songs(view, &artist, r, &wished, &owned));
        }
        list
    })
}

fn songs(view: &View, artist: &str, of: &Release, wished: &[&str], owned: &wishlist::OwnedOf) -> Div {
    let Some(tracks) = &view.browse.tracks else {
        return column().pl(px(50.0)).child(hint("Fetching the songs…"));
    };
    tracks.iter().fold(column().pl(px(50.0)).gap(px(4.0)), |list, t| {
        let key = format!("track:{}", t.id);
        let (name, track, release) = (artist.to_string(), t.clone(), of.clone());
        let control = wish_control(
            format!("dreepy-wish-track-{}", t.id),
            wished.contains(&key.as_str()),
            owned.songs.contains(&plain(&t.title)),
            move || wishlist::add_track(&name, &track, &release),
            key,
        );
        let about = format!("{}:{:02}", t.sec / 60, t.sec % 60);
        list.child(entry(None, format!("{}. {}", t.number, t.title), about, div().child(control)))
    })
}

fn wished(view: &View) -> Div {
    if view.wishes.is_empty() {
        return column().child(hint("Nothing wished for yet. Look an artist up and press Wish."));
    }
    view.wishes.iter().enumerate().fold(card(), |list, (i, w)| list.child(one_wish(view, i, w)))
}

fn one_wish(view: &View, i: usize, w: &Wish) -> Div {
    let owned = view.owned.contains(&w.key);
    let about = match (w.is_release(), owned) {
        (true, false) => w.artist.clone(),
        (true, true) => format!("{} · In your library", w.artist),
        (false, false) => format!("{} · {}", w.artist, w.album),
        (false, true) => format!("{} · {} · In your library", w.artist, w.album),
    };
    let mut controls = div();
    if !owned {
        for (n, (label, url)) in wishlist::searches(w).into_iter().enumerate() {
            controls = controls.child(btn(SharedString::from(format!("dreepy-wish-shop-{i}-{n}")), label, move |_, cx| {
                cx.open_url(&url)
            }));
        }
    }
    let key = w.key.clone();
    controls = controls.child(btn(SharedString::from(format!("dreepy-wish-drop-{i}")), "Remove", move |_, cx| {
        wishlist::remove(&key);
        cx.refresh_windows();
    }));
    entry(Some(&w.cover), w.title.clone(), about, controls)
}

fn name_of(path: &Path) -> SharedString {
    path.to_string_lossy().into_owned().into()
}

fn watched(view: &View, cx: &mut App) -> Div {
    let folders: Vec<PathBuf> = wishlist::library_roots(cx);
    let folder = view.watch.as_ref().map_or_else(|| "None".into(), |f| name_of(f));
    let mut controls = line().child(btn("dreepy-wish-watch", "Choose folder…", |_, cx| choose_watched(cx)));
    if view.watch.is_some() {
        controls = controls.child(btn("dreepy-wish-unwatch", "Stop", |_, cx| {
            wishlist::set_watch(None);
            cx.refresh_windows();
        }));
    }
    let mut out = card()
        .child(hint(
            "Choose the folder your purchases download to. A song there that you wished for is copied into your library; \
             the download stays where it is. Unpack zip archives first.",
        ))
        .child(row("Downloads", text(folder)))
        .child(controls);
    let Some(into) = view.into.clone() else {
        return out.child(hint("Add a library folder under Library first."));
    };
    out = out.child(row(
        "Copy into",
        pick("dreepy-wish-into", into, folders.iter().map(|f| (f.clone(), name_of(f))), |f: &PathBuf, cx| {
            wishlist::set_into(f.clone());
            cx.refresh_windows();
        }),
    ));
    out
}

fn choose_watched(cx: &mut App) {
    let picked = cx.prompt_for_paths(PathPromptOptions {
        files: false,
        directories: true,
        multiple: false,
        prompt: Some("Choose the folder your purchases download to".into()),
    });
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(folders))) = picked.await else {
            return;
        };
        let Some(folder) = folders.into_iter().next() else {
            return;
        };
        cx.update(|cx| {
            let library = wishlist::library_roots(cx);
            // a folder inside the library, or around it, would be copied into itself
            if library.iter().any(|l| l.starts_with(&folder) || folder.starts_with(l)) {
                wishlist::say("Choose a folder outside your library.");
            } else {
                wishlist::set_watch(Some(folder));
            }
            cx.refresh_windows();
        });
    })
    .detach();
}
