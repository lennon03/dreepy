use gpui::{
    App, AppContext, Context, Entity, InteractiveElement, IntoElement, ParentElement, Render,
    Styled, Window, div, px,
};

use crate::{
    dreepy::state,
    ui::{
        components::{
            action_dialog::{ActionDialog, ActionDialogAction},
            button::ButtonIntent,
            callout::callout,
            icons::{ALERT_CIRCLE, CHECK, CROSS},
            section_header::section_header,
            segmented_control::segmented_control,
        },
        models::{Models, PlaybackInfo},
    },
};

use super::{
    ear, equalizer, gear, head, markers, room,
    session::{Confirm, Tab, session},
    phone, sound, sync, tools, view as view3d, wishlist,
    widgets::{check, column, set_enabled},
};

pub struct DreepySettings;

impl DreepySettings {
    pub fn new(cx: &mut App) -> Entity<Self> {
        cx.new(|cx| {
            // the volume moves the level, a new song has its own loudness
            let info = cx.global::<PlaybackInfo>().clone();
            cx.observe(&info.volume, |_, _, cx| cx.notify()).detach();
            cx.observe(&info.current_track, |_, _, cx| cx.notify())
                .detach();
            let metadata = cx.global::<Models>().metadata.clone();
            cx.observe(&metadata, |_, _, cx| cx.notify()).detach();
            // another settings section or a closed window: what is only heard while the page is open ends
            cx.on_release(|_, cx| leave(cx)).detach();
            Self
        })
    }
}

/// Ends what lasts only while a sub page is open.
fn leave(cx: &mut App) {
    ear::close(cx);
    markers::stop(cx);
    state::set_hold_original(false);
    let s = session(cx);
    s.confirm = None;
    s.renaming = None;
    s.message = None;
    s.magic_error = None;
}

fn dialog(c: Confirm) -> ActionDialog {
    let run = c.run.clone();
    ActionDialog::new(c.title, c.body)
        .on_dismiss(|_, cx| close_dialog(cx))
        .action(ActionDialogAction::new(
            "dreepy-confirm-yes",
            CHECK,
            c.yes,
            ButtonIntent::Danger,
            move |_, window, cx| {
                close_dialog(cx);
                run(window, cx);
            },
        ))
        .action(ActionDialogAction::new(
            "dreepy-confirm-no",
            CROSS,
            "Cancel",
            ButtonIntent::Secondary,
            |_, _, cx| close_dialog(cx),
        ))
}

fn close_dialog(cx: &mut App) {
    session(cx).confirm = None;
    cx.refresh_windows();
}

impl Render for DreepySettings {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let header = section_header(cntp_i18n::tr!("DREEPY"));
        let Some(view) = state::view() else {
            return column().child(header);
        };
        let tab = session(cx).tab;

        // two rows: the labels do not fit side by side
        let row = |id: &'static str, options: &[(Tab, &'static str)]| {
            options
                .iter()
                .fold(segmented_control::<Tab>(id), |row, (tab, name)| row.option(*tab, *name))
                .selected(tab)
                .on_change(|tab, _, cx| {
                    leave(cx);
                    session(cx).tab = *tab;
                    cx.refresh_windows();
                })
        };
        let tabs = column()
            .gap(px(4.0))
            .child(row(
                "dreepy-tabs",
                &[
                    (Tab::Sound, "Sound"),
                    (Tab::Gear, "Headphones"),
                    (Tab::Equalizer, "Equalizer"),
                    (Tab::Room, "Atmos and room"),
                    (Tab::Ear, "Set by ear"),
                    (Tab::Tools, "Tools"),
                ],
            ))
            .child(row(
                "dreepy-tabs-more",
                &[
                    (Tab::Sync, "Sync"),
                    (Tab::Head, "Head tracking"),
                    (Tab::Phone, "Phone"),
                    (Tab::View, "3D view"),
                    (Tab::Wishlist, "Wishlist"),
                ],
            ));

        let body = match tab {
            Tab::Sound => sound::render(&view, window, cx),
            Tab::Gear => gear::render(&view, cx),
            Tab::Equalizer => equalizer::render(&view, window, cx),
            Tab::Room => room::render(&view),
            Tab::Ear => ear::render(&view, window, cx),
            Tab::Tools => tools::render(&view, cx),
            Tab::Sync => sync::render(window, cx),
            Tab::Head => head::render(&view, window, cx),
            Tab::Phone => phone::render(&view, window, cx),
            Tab::View => view3d::render(window, cx),
            Tab::Wishlist => wishlist::render(window, cx),
        };
        let confirm = session(cx).confirm.clone();

        column()
            .gap(px(12.0))
            .child(
                header.child(check("dreepy-enabled", "On", view.enabled, |on, cx| {
                    set_enabled(cx, on)
                })),
            )
            .children((!view.enabled).then(|| {
                callout("Dreepy is off: songs play as Hummingbird plays them. Changes are kept.")
                    .icon(ALERT_CIRCLE)
            }))
            .children(view.problem.clone().map(|p| callout(p).icon(ALERT_CIRCLE)))
            .child(tabs)
            .child(div().id("dreepy-body").w_full().child(body))
            .children(confirm.map(dialog))
    }
}
