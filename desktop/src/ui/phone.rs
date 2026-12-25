//! The "Phone" sub page: pairing, what the link is doing, playing on the phone, most played, and the phone's sound.

use dreepy_core::{Filter, FilterType, Settings, settings_from_json, settings_to_json};
use gpui::{AnyElement, App, IntoElement, ParentElement, SharedString, Window};
use serde_json::{Value, json};

use crate::dreepy::{link, state::View};

use super::{
    sync::field,
    widgets::{btn, card, check, column, hint, line, pick, primary, row, text, title},
};

pub fn render(view: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let status = link::status();
    let address = field("dreepy-link-address", &status.address, window, cx);
    let mut page = column().child(title("Phone")).child(hint(
        "A lasting link with Dreepy on your phone over your own Wi-Fi: loudness, play counts and likes stay in step, and \
         either one can start songs that both have.",
    ));

    let Some(name) = status.paired.clone() else {
        page = page.child(hint("On the phone: Settings, Sync with computer, Pair a computer."));
        page = match (status.pairing, status.number) {
            (true, Some(n)) => page
                .child(text("Does the phone show this number? Answer there."))
                .child(title(format!("{:03} {:03}", n / 1000, n % 1000)))
                .child(line().child(btn("dreepy-link-stop", "Cancel", |_, _| link::stop_pairing()))),
            (true, None) => page.child(text("Reaching the phone…")),
            (false, _) => page.child(row("Phone's address", address.clone())).child(line().child(primary(
                "dreepy-link-pair",
                "Pair",
                move |_, cx| {
                    link::start_pairing(address.read(cx).value(cx).to_string());
                    cx.refresh_windows();
                },
            ))),
        };
        return page.children(status.message.map(hint)).into_any_element();
    };

    page = page
        .child(
            card()
                .child(row("Paired with", text(name)))
                .child(row("Now", text(if status.connected { "Connected" } else { "Not reachable" })))
                .child(
                    line()
                        .child(btn("dreepy-link-sync", "Sync now", |_, _| link::sync_now()))
                        .child(btn("dreepy-link-play", "Play on phone", |_, cx| link::send_current(cx)))
                        .child(btn("dreepy-link-unpair", "Unpair", |_, cx| {
                            link::unpair();
                            cx.refresh_windows();
                        })),
                ),
        )
        .children(status.message.map(hint));

    let most = link::most_played(10);
    if !most.is_empty() {
        page = page.child(title("Most played, both together")).child(
            most.into_iter()
                .fold(card(), |c, (song, n)| c.child(row(song, text(n.to_string())))),
        );
    }

    page = page.child(title("Phone's sound"));
    let Some(sound) = status.sound else {
        return page
            .child(line().child(btn("dreepy-phone-sound", "Show the phone's sound", |_, _| {
                link::sound(json!({"op": "sound"}));
            })))
            .into_any_element();
    };
    page.child(sound_card(view, &sound)).into_any_element()
}

fn send(message: Value) {
    link::sound(message);
}

fn sound_card(view: &View, sound: &Value) -> impl IntoElement {
    let theirs = settings_from_json(sound["settings"].as_str().unwrap_or_default().to_string(), Some(100.0));
    let profiles: Vec<(String, SharedString)> = theirs
        .profiles
        .iter()
        .map(|p| (p.id.clone(), p.name.clone().into()))
        .collect();
    let (preamp, boost) = (theirs.preamp_db, theirs.boost_amount);
    let step = |id: &'static str, label: &'static str, key: &'static str, to: f64| {
        btn(id, label, move |_, _| send(json!({"op": "sound.edit", key: to})))
    };
    let mut out = card()
        .child(row(
            "Profile",
            pick("dreepy-phone-profile", theirs.profile_id.clone(), profiles, |id: &String, _| {
                send(json!({"op": "sound.profile", "id": id}))
            }),
        ))
        .child(check("dreepy-phone-voleq", "Boost by volume", theirs.volume_eq_enabled, |on, _| {
            send(json!({"op": "sound.edit", "volumeEqEnabled": on}))
        }))
        .child(row(
            "Boost amount",
            line()
                .child(step("dreepy-phone-boost-less", "−", "boostAmount", (boost - 0.1).max(0.0)))
                .child(text(format!("{:.0} %", boost * 100.0)))
                .child(step("dreepy-phone-boost-more", "+", "boostAmount", (boost + 0.1).min(2.0))),
        ))
        .child(row(
            "Preamp",
            line()
                .child(step("dreepy-phone-pre-less", "−", "preampDb", preamp - 1.0))
                .child(text(format!("{preamp:+.1} dB")))
                .child(step("dreepy-phone-pre-more", "+", "preampDb", preamp + 1.0)),
        ))
        .child(check("dreepy-phone-fixed", "Equalizer", theirs.fixed_enabled, |on, _| {
            send(json!({"op": "sound.edit", "fixedEnabled": on}))
        }));
    for (i, f) in theirs.fixed_filters.iter().enumerate() {
        out = out.child(band(i, f, &theirs));
    }
    let mine = view.settings.clone();
    out.child(hint(
        "A change from here never makes the phone louder: what it would add is taken off the phone's app volume.",
    ))
    .child(
        line()
            .child(primary("dreepy-phone-copy", "Copy this profile to the phone", move |_, _| {
                let name = mine
                    .profiles
                    .iter()
                    .find(|p| p.id == mine.profile_id)
                    .map_or_else(|| "Profile".to_string(), |p| p.name.clone());
                send(json!({
                    "op": "sound.copy",
                    "id": mine.profile_id,
                    "name": name,
                    "settings": settings_to_json(mine.clone()),
                }));
            }))
            .child(btn("dreepy-phone-refresh", "Refresh", |_, _| send(json!({"op": "sound"})))),
    )
}

/// One band of the phone's equalizer: its gain up and down.
fn band(i: usize, filter: &Filter, all: &Settings) -> impl IntoElement {
    let changed = |by: f64| {
        let mut filters = all.fixed_filters.clone();
        filters[i].gain_db = (filters[i].gain_db + by).clamp(-24.0, 12.0);
        json!({"op": "sound.edit", "fixedFilters": filters})
    };
    let (less, more) = (changed(-1.0), changed(1.0));
    let kind = match filter.kind {
        None => "Bell",
        Some(FilterType::Lsq) => "Low shelf",
        Some(FilterType::Hsq) => "High shelf",
    };
    row(
        format!("{kind} {:.0} Hz", filter.freq),
        line()
            .child(btn(SharedString::from(format!("dreepy-phone-band-less-{i}")), "−", move |_, _| send(less.clone())))
            .child(text(format!("{:+.1} dB", filter.gain_db)))
            .child(btn(SharedString::from(format!("dreepy-phone-band-more-{i}")), "+", move |_, _| send(more.clone()))),
    )
}
