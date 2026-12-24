//! The page's small building blocks, over upstream's components, and the changes they make.

use std::{collections::HashMap, rc::Rc};

use dreepy_core::{MathResult, Settings};
use gpui::{
    App, Context, Div, ElementId, Entity, FontWeight, IntoElement, ParentElement, RenderOnce,
    SharedString, StyleRefinement, Styled, Subscription, Window, div, px, rgba,
};

use crate::{
    dreepy::state::{self, View},
    playback::interface::PlaybackInterface,
    settings::SettingsGlobal,
    ui::{
        components::{
            button::{ButtonIntent, InteractiveButton, button},
            checkbox::checkbox,
            dropdown::{Dropdown, dropdown},
            icons::{TRASH, icon},
            label::{Label, label},
            labeled_slider::parse_leading_number,
            slider::slider as track_slider,
            textbox::Textbox,
        },
        models::PlaybackInfo,
    },
};

use super::{
    logic::{ease_share, gain_of_slider, round_to, slider_for_db},
    session::{Confirm, session},
};

// ---------- changes ----------

/// A change to the settings; the page draws again.
pub fn edit(cx: &mut App, change: impl FnOnce(&mut Settings)) {
    state::update(change);
    cx.refresh_windows();
}

/// Replaces the settings with what `change` makes of them.
pub fn edit_value(cx: &mut App, change: impl FnOnce(Settings) -> Settings) {
    edit(cx, |s| *s = change(s.clone()));
}

/// Moves the player's own volume control to `db`.
pub fn set_player_db(cx: &mut App, db: f64) {
    set_player_slider(cx, slider_for_db(db));
}

pub fn set_player_slider(cx: &mut App, v: f64) {
    // at once, then through the player, which also moves its slider
    state::set_volume(gain_of_slider(v));
    cx.global::<PlaybackInterface>().set_volume(v);
    cx.refresh_windows();
}

pub fn player_slider(cx: &App) -> f64 {
    *cx.global::<PlaybackInfo>().volume.read(cx)
}

/// Takes what the volume limit cuts now off the player volume, so that sound cannot jump louder when the limit lets go.
pub fn fold_cap(cx: &mut App) {
    if let Some(v) = state::view()
        && v.result.cap_cut_db < 0.0
    {
        set_player_db(cx, v.volume_db + v.result.cap_cut_db);
    }
}

/// Another set of settings (a profile, an import): the player volume gives up what is needed so that it is never a blast.
pub fn replace_settings(cx: &mut App, to: Settings) {
    let Some(v) = state::view() else {
        return;
    };
    let from = v.settings;
    let same = from.gear == to.gear
        && from.markers == to.markers
        && from.preamp_db == to.preamp_db
        && from.volume_warn_percent == to.volume_warn_percent;
    if !same {
        let cut = dreepy_core::switch_cut_db(from, to.clone(), v.result.cap_cut_db);
        if cut < 0.0 {
            set_player_db(cx, v.volume_db + cut);
        }
    }
    session(cx).shares.clear();
    state::set_boost_override(None);
    edit(cx, |s| *s = to);
}

fn boosts(result: &MathResult) -> Vec<(String, f64)> {
    result
        .groups
        .iter()
        .map(|g| (g.id.clone(), g.boost_db))
        .collect()
}

/// Runs a change that may raise the boost at this volume. What it adds then comes in over 3 seconds, never at once.
pub fn eased(cx: &mut App, change: impl FnOnce(&mut App)) {
    state::set_boost_ease(None);
    let before = state::view().map(|v| boosts(&v.result)).unwrap_or_default();
    change(cx);
    let after = state::view().map(|v| boosts(&v.result)).unwrap_or_default();
    let ramp = {
        let s = session(cx);
        s.ramp += 1;
        s.ramp
    };
    let share = ease_share(&before, &after);
    if share >= 1.0 {
        return;
    }
    state::set_boost_ease(Some(share));
    cx.spawn(async move |cx| {
        for step in 1..=30 {
            cx.background_executor()
                .timer(std::time::Duration::from_millis(100))
                .await;
            let done = cx.update(|cx| {
                if session(cx).ramp != ramp {
                    return true;
                }
                let now = share + (1.0 - share) * f64::from(step) / 30.0;
                state::set_boost_ease((step < 30).then_some(now));
                cx.refresh_windows();
                false
            });
            if done {
                break;
            }
        }
    })
    .detach();
}

/// Dreepy on or off: upstream then applies its volume and ReplayGain again, or gives them up.
pub fn set_enabled(cx: &mut App, on: bool) {
    state::set_enabled(on);
    let volume = player_slider(cx);
    let playback = cx
        .global::<SettingsGlobal>()
        .model
        .read(cx)
        .playback
        .clone();
    let player = cx.global::<PlaybackInterface>();
    player.set_volume(volume);
    player.update_settings(playback);
    cx.refresh_windows();
}

pub fn confirm(
    cx: &mut App,
    title: &str,
    body: impl Into<SharedString>,
    yes: &str,
    run: impl Fn(&mut Window, &mut App) + 'static,
) {
    session(cx).confirm = Some(Confirm {
        title: title.to_string().into(),
        body: body.into(),
        yes: yes.to_string().into(),
        run: Rc::new(run),
    });
    cx.refresh_windows();
}

pub fn message(cx: &mut App, text: impl Into<SharedString>) {
    session(cx).message = Some(text.into());
    cx.refresh_windows();
}

// ---------- layout ----------

// Upstream's theme is private to its `ui` module, so lines are a see-through grey and quiet text is the text color, dimmed:
// both work on a light and a dark theme.
pub const LINE: u32 = 0x8080_8040;
const QUIET: f32 = 0.65;

pub fn column() -> Div {
    div().flex().flex_col().gap(px(10.0)).w_full().min_w_0()
}

pub fn line() -> Div {
    div()
        .flex()
        .flex_wrap()
        .items_center()
        .gap(px(8.0))
        .w_full()
        .min_w_0()
}

pub fn card() -> Div {
    column()
        .p(px(12.0))
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(8.0))
}

pub fn title(text: impl Into<SharedString>) -> Div {
    div()
        .text_size(px(15.0))
        .font_weight(FontWeight::BOLD)
        .pt(px(4.0))
        .child(text.into())
}

pub fn text(text: impl Into<SharedString>) -> Div {
    div().text_sm().min_w_0().child(text.into())
}

pub fn hint(text: impl Into<SharedString>) -> Div {
    div().text_sm().min_w_0().opacity(QUIET).child(text.into())
}

/// A name on the left, the control on the right.
pub fn row(name: impl Into<SharedString>, control: impl IntoElement) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(12.0))
        .w_full()
        .min_w_0()
        .child(
            div()
                .w(px(120.0))
                .flex_shrink_0()
                .text_sm()
                .child(name.into()),
        )
        .child(div().flex_1().min_w_0().child(control))
}

// ---------- controls ----------

pub fn btn(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    on_click: impl Fn(&mut Window, &mut App) + 'static,
) -> InteractiveButton {
    button()
        .id(id)
        .child(name.into())
        .on_click(move |_, window, cx| on_click(window, cx))
}

pub fn primary(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    on_click: impl Fn(&mut Window, &mut App) + 'static,
) -> InteractiveButton {
    btn(id, name, on_click).intent(ButtonIntent::Primary)
}

pub fn trash(
    id: impl Into<ElementId>,
    on_click: impl Fn(&mut Window, &mut App) + 'static,
) -> InteractiveButton {
    button()
        .id(id)
        .child(icon(TRASH).size(px(14.0)))
        .on_click(move |_, window, cx| on_click(window, cx))
}

pub fn check(
    id: impl Into<SharedString>,
    name: impl Into<SharedString>,
    on: bool,
    set: impl Fn(bool, &mut App) + 'static,
) -> Label {
    let id: SharedString = id.into();
    label(id.clone(), name)
        .cursor_pointer()
        .on_click(move |_, _, cx| set(!on, cx))
        .child(checkbox(SharedString::from(format!("{id}-box")), on))
}

pub fn pick<T: Clone + PartialEq + 'static>(
    id: impl Into<SharedString>,
    selected: T,
    options: impl IntoIterator<Item = (T, SharedString)>,
    set: impl Fn(&T, &mut App) + 'static,
) -> Dropdown<T> {
    options
        .into_iter()
        .fold(
            dropdown::<T>(id.into()).selected(selected),
            |d, (value, name)| d.option(value, name),
        )
        .on_change(move |v, _, cx| set(v, cx))
}

/// A slider with its value beside it, which can be typed. `set` gets the value rounded to `decimals`.
///
/// Upstream's `labeled_slider` writes the value in a bubble over the ends of the range, where the two run into each other
/// on a narrow slider; so this is upstream's plain `slider` with a text box.
#[derive(IntoElement)]
pub struct ValueSlider {
    id: SharedString,
    value: f64,
    range: (f64, f64),
    decimals: i32,
    log: bool,
    show: Rc<dyn Fn(f64) -> String>,
    set: Rc<dyn Fn(f64, &mut App)>,
    value_width: f32,
}

impl ValueSlider {
    /// A narrower value box, for short values side by side.
    pub fn short(mut self) -> Self {
        self.value_width = 84.0;
        self
    }
}

impl RenderOnce for ValueSlider {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let ValueSlider {
            id,
            value,
            range: (min, max),
            decimals,
            log,
            show,
            set,
            value_width,
        } = self;
        let scale = move |v: f64| if log { v.max(min).log10() } else { v };
        let (from, to) = (scale(min), scale(max));
        let at = ((scale(value) - from) / (to - from).max(f64::EPSILON)).clamp(0.0, 1.0);
        let dragged = set.clone();
        let track = track_slider()
            .id(SharedString::from(format!("{id}-track")))
            .w_full()
            .h(px(8.0))
            .rounded(px(4.0))
            .value(at as f32)
            .on_change(move |v, _, cx| {
                let v = from + (to - from) * f64::from(v);
                let v = if log { 10f64.powf(v) } else { v };
                dragged(round_to(v, decimals).clamp(min, max), cx);
            });
        let typed = text_field(
            format!("{id}-value"),
            &show(value),
            window,
            cx,
            move |text, cx| match parse_leading_number(text) {
                Some(v) => set(round_to(f64::from(v), decimals).clamp(min, max), cx),
                None => cx.refresh_windows(),
            },
        );
        div()
            .flex()
            .items_center()
            .gap(px(8.0))
            .w_full()
            .child(div().flex_1().min_w_0().child(track))
            .child(div().w(px(value_width)).flex_shrink_0().child(typed))
    }
}

/// Room for "100% · 90.0 dB" and "112.0 dB/Vrms".
const VALUE_WIDTH: f32 = 128.0;

pub fn slider(
    id: impl Into<SharedString>,
    value: f64,
    range: (f64, f64),
    decimals: i32,
    show: impl Fn(f64) -> String + 'static,
    set: impl Fn(f64, &mut App) + 'static,
) -> ValueSlider {
    ValueSlider {
        id: id.into(),
        value,
        range,
        decimals,
        log: false,
        show: Rc::new(show),
        set: Rc::new(set),
        value_width: VALUE_WIDTH,
    }
}

/// The same on a logarithmic scale (frequency, Q, volts).
pub fn log_slider(
    id: impl Into<SharedString>,
    value: f64,
    range: (f64, f64),
    decimals: i32,
    show: impl Fn(f64) -> String + 'static,
    set: impl Fn(f64, &mut App) + 'static,
) -> ValueSlider {
    ValueSlider {
        log: true,
        ..slider(id, value, range, decimals, show, set)
    }
}

// ---------- text ----------

type Commit = Rc<dyn Fn(&str, &mut App)>;

struct TextField {
    input: Entity<Textbox>,
    /// The value the box was last given.
    shown: SharedString,
    commit: Commit,
    _blur: Subscription,
}

impl TextField {
    fn commit(&mut self, cx: &mut Context<Self>) {
        let typed = self.input.read(cx).value(cx);
        if typed != self.shown {
            self.shown = typed.clone();
            let commit = self.commit.clone();
            cx.defer(move |cx| commit(typed.trim(), cx));
        }
    }
}

/// A text box for a name: taken on Enter and when the box is left.
pub fn text_field(
    id: impl Into<SharedString>,
    value: &str,
    window: &mut Window,
    cx: &mut App,
    commit: impl Fn(&str, &mut App) + 'static,
) -> Entity<Textbox> {
    let id: SharedString = id.into();
    let value: SharedString = value.to_string().into();
    let first = value.clone();
    let commit: Commit = Rc::new(commit);
    let initial = commit.clone();
    let field = window.use_keyed_state(ElementId::Name(id), cx, move |window, cx| {
        let this = cx.weak_entity();
        let input = Textbox::new_with_submit(cx, StyleRefinement::default(), move |cx| {
            this.update(cx, |field: &mut TextField, cx| field.commit(cx))
                .ok();
        });
        input.update(cx, |input, cx| input.set_value(cx, first.clone()));
        let handle = input.read(cx).focus_handle();
        let blur = cx.on_blur(&handle, window, |field: &mut TextField, _, cx| {
            field.commit(cx)
        });
        TextField {
            input,
            shown: first,
            commit: initial,
            _blur: blur,
        }
    });
    field.update(cx, |field, cx| {
        field.commit = commit;
        if field.shown != value {
            field.shown = value.clone();
            field
                .input
                .update(cx, |input, cx| input.set_value(cx, value));
        }
        field.input.clone()
    })
}

/// The names of the groups by id.
pub fn group_names(v: &View) -> HashMap<String, SharedString> {
    v.settings
        .groups
        .iter()
        .map(|g| (g.id.clone(), g.name.clone().into()))
        .collect()
}
