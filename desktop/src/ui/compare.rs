//! "Set by comparing" (`web/eq/EarCompare.svelte`): a few seconds of the song loop, first at the loud volume, then as A
//! and B at a quieter one, and you press the one that sounds closer. The volume only moves between the two that were
//! chosen before Play was pressed.

use std::{
    collections::HashMap,
    hash::{BuildHasher, Hasher, RandomState},
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

use dreepy_core::{Answer, EarPoint, EarResult, Filter, Guess, Settings, VolumeGroup};
use gpui::{
    AnyElement, App, FontWeight, InteractiveElement, IntoElement, ParentElement, PathBuilder,
    SharedString, StatefulInteractiveElement, Styled, Window, canvas, div, point,
    prelude::FluentBuilder, px, rgb, rgba,
};

use crate::{
    dreepy::state::{self, View},
    playback::{interface::PlaybackInterface, thread::PlaybackState},
    ui::{components::segmented_control::segmented_control, models::PlaybackInfo},
};

use super::{
    boost_chart::{BoostChart, Curve, EarDot, EarLayer, POINTS, percent_ticks, series},
    ear,
    level_slider::LevelSlider,
    logic::{boost_text, chart_range, db_scale, ear_names, level_range, level_text},
    markers::marks_of,
    session::session,
    track::Track,
    widgets::{
        LINE, btn, column, group_names, hint, line, player_slider, primary, set_player_slider, text,
    },
};

/// dB between the two volumes, at least.
const GAP: f64 = 8.0;
/// Milliseconds of the song that loop.
const PART_MS: u64 = 4000;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub enum Side {
    #[default]
    Loud,
    A,
    B,
    Off,
    On,
}

const ASKING: [Side; 5] = [Side::Loud, Side::A, Side::B, Side::A, Side::B];
const DONE: [Side; 5] = [Side::On, Side::Off, Side::On, Side::Off, Side::Loud];

/// Where the questions stand; the earlier ones are kept for Back.
#[derive(Clone)]
pub struct Step {
    pub guesses: HashMap<String, Vec<Guess>>,
    pub a: f64,
    pub b: f64,
    pub n: usize,
}

#[derive(Default)]
pub struct Compare {
    /// The volumes chosen; None: from the markers.
    pub quiet_at: Option<f64>,
    pub loud_at: Option<f64>,
    /// The simple graph instead of the plot.
    pub simple: bool,
    ids: Vec<String>,
    run: Vec<Step>,
    /// The sliders at the end: a share of what the answers say.
    scale: HashMap<String, f64>,
    side: Side,
    /// The pointer or a click keeps one version playing.
    hold: bool,
    turn: usize,
    /// The part of the song that loops, ms.
    part: (u64, u64),
    sought: Option<Instant>,
    quiet: f64,
    loud: f64,
    start_volume: Option<f64>,
    song: PathBuf,
    /// Ends the loop of an earlier comparison.
    generation: usize,
}

pub fn running(cx: &mut App) -> bool {
    !session(cx).ear.compare.run.is_empty()
}

/// Back to how it was, and never louder than before.
pub fn end(cx: &mut App) {
    let c = &mut session(cx).ear.compare;
    if c.run.is_empty() {
        return;
    }
    c.run.clear();
    c.hold = false;
    c.generation += 1;
    let start = c.start_volume.take();
    state::set_boost_override(None);
    if let Some(start) = start
        && player_slider(cx) > start
    {
        set_player_slider(cx, start);
    }
}

/// Another song, a group that went away, or Dreepy off ends it.
pub fn keep_valid(v: &View, cx: &mut App) {
    if !running(cx) {
        return;
    }
    let c = &session(cx).ear.compare;
    let groups = dreepy_core::ear_groups(v.settings.clone());
    let gone = !v.enabled
        || !v.settings.volume_eq_enabled
        || v.song.as_ref().is_none_or(|s| s.path != c.song)
        || c.ids.iter().any(|id| !groups.contains(id));
    if gone {
        end(cx);
    }
}

/// The level of a question: 0 at the loud volume, 1 at the quiet one.
pub fn level_of(quiet: f64, loud: f64, at: f64) -> f64 {
    loud - (loud - quiet) * at
}

/// The group's filters with its largest at `boost` dB.
pub fn filters_at(g: &VolumeGroup, boost: f64) -> Vec<Filter> {
    let big = dreepy_core::largest_gain_db(g.clone());
    g.filters
        .iter()
        .filter(|f| f.enabled)
        .map(|f| Filter {
            gain_db: if big == 0.0 {
                0.0
            } else {
                f.gain_db * boost / big
            },
            ..f.clone()
        })
        .collect()
}

/// How much the version with `mine` comes down so that it is not preferred for being louder than the `other`.
pub fn evened(g: &VolumeGroup, mine: f64, other: f64) -> f64 {
    let size = |b: f64| dreepy_core::louder_by_db(filters_at(g, b), 48_000.0);
    (size(other) - size(mine)).min(0.0)
}

fn best(c: &Compare, step: &Step, id: &str, at: f64) -> f64 {
    let mean = step
        .guesses
        .get(id)
        .map_or(0.0, |g| dreepy_core::compare_best_at(g.clone(), at).mean);
    (mean * c.scale.get(id).copied().unwrap_or(1.0)).clamp(-20.0, 20.0)
}

/// What is saved: the boost at four volumes.
fn points(c: &Compare, step: &Step, s: &Settings) -> Vec<EarPoint> {
    [1.0, 0.66, 0.33, 0.0]
        .into_iter()
        .map(|at| {
            let level = level_of(c.quiet, c.loud, at);
            EarPoint {
                level_db: (level * 10.0).round() / 10.0,
                name: level_text(level, s),
                marker: None,
                boosts: c
                    .ids
                    .iter()
                    .map(|id| (id.clone(), (best(c, step, id, at) * 10.0).round() / 10.0))
                    .collect(),
            }
        })
        .collect()
}

struct Now {
    step: Step,
    asked: Vec<dreepy_core::Question>,
}

impl Now {
    fn question(&self) -> Option<&dreepy_core::Question> {
        self.asked.get(self.step.n)
    }
}

fn now(c: &Compare) -> Option<Now> {
    let step = c.run.last()?.clone();
    Some(Now {
        asked: dreepy_core::compare_plan(c.ids.clone()),
        step,
    })
}

/// The curve through the saved points, as "On" plays it.
fn curves(c: &Compare, now: &Now, s: &Settings, levels: &[f64]) -> Vec<HashMap<String, f64>> {
    let rows = if now.question().is_none() {
        dreepy_core::ear_rows(
            s.clone(),
            points(c, &now.step, s),
            ear_names(s),
            dreepy_core::CurveKind::default(),
        )
    } else {
        Vec::new()
    };
    levels
        .iter()
        .map(|&level| {
            let at = ((c.loud - level) / (c.loud - c.quiet)).clamp(0.0, 1.0);
            c.ids
                .iter()
                .map(|id| {
                    let v = match rows.iter().find(|r| &r.id == id && r.fit.is_some()) {
                        Some(row) => dreepy_core::ear_fit_at(s.clone(), row.clone(), level),
                        None => best(c, &now.step, id, at),
                    };
                    (id.clone(), v)
                })
                .collect()
        })
        .collect()
}

/// Plays the side that is on: the level with the player volume, the boosts in place of the curves.
fn sound(cx: &mut App) {
    let Some(v) = state::view() else {
        return;
    };
    let c = &session(cx).ear.compare;
    let Some(now) = now(c) else {
        return;
    };
    let none: HashMap<String, f64> = c.ids.iter().map(|id| (id.clone(), 0.0)).collect();
    let (level, boosts) = match (c.side, now.question()) {
        (Side::Loud, _) => (c.loud, none),
        (side, None) => {
            let boosts = if side == Side::Off {
                none
            } else {
                curves(c, &now, &v.settings, &[c.quiet])
                    .pop()
                    .unwrap_or_default()
            };
            (c.quiet, boosts)
        }
        (side, Some(q)) => {
            let (mine, other) = if side == Side::B {
                (now.step.b, now.step.a)
            } else {
                (now.step.a, now.step.b)
            };
            let down = v
                .settings
                .groups
                .iter()
                .find(|g| g.id == q.group)
                .map_or(0.0, |g| evened(g, mine, other));
            let mut boosts: HashMap<String, f64> = c
                .ids
                .iter()
                .map(|id| (id.clone(), best(c, &now.step, id, q.at)))
                .collect();
            boosts.insert(q.group.clone(), mine);
            (level_of(c.quiet, c.loud, q.at) + down, boosts)
        }
    };
    state::set_boost_override(Some(boosts));
    ear::go(cx, level);
}

fn restart(cx: &mut App) {
    let c = &mut session(cx).ear.compare;
    let done = now(c).is_some_and(|n| n.question().is_none());
    c.turn = 0;
    c.side = if done { DONE[0] } else { ASKING[0] };
    c.hold = false;
    sound(cx);
    cx.refresh_windows();
}

/// The next question, after `n` answers.
fn ask(cx: &mut App, guesses: HashMap<String, Vec<Guess>>, n: usize) {
    let c = &mut session(cx).ear.compare;
    let next = dreepy_core::compare_plan(c.ids.clone()).into_iter().nth(n);
    let (mut a, mut b) = (0.0, 0.0);
    if let Some(q) = next
        && let Some(g) = guesses.get(&q.group)
    {
        let v = dreepy_core::compare_versions(g.clone(), q.at);
        (a, b) = (v.a, v.b);
        // which one is called A is chance
        if RandomState::new().build_hasher().finish() & 1 == 1 {
            (a, b) = (b, a);
        }
    }
    c.run.push(Step { guesses, a, b, n });
    restart(cx);
}

fn start(cx: &mut App, quiet: f64, loud: f64) {
    end(cx);
    let Some(v) = state::view() else {
        return;
    };
    let Some(song) = v.song.clone() else {
        return;
    };
    let ids = dreepy_core::ear_groups(v.settings.clone());
    if ids.is_empty() {
        return;
    }
    let at = state::boosts_at(quiet);
    let guesses = v
        .settings
        .groups
        .iter()
        .filter(|g| ids.contains(&g.id))
        .map(|g| {
            let first = dreepy_core::compare_first_guesses(
                at.get(&g.id).copied().unwrap_or(0.0),
                dreepy_core::largest_gain_db(g.clone()),
            );
            (g.id.clone(), first)
        })
        .collect();
    let info = cx.global::<PlaybackInfo>();
    let (position, duration, playing) = (
        *info.position.read(cx),
        *info.duration.read(cx),
        *info.playback_state.read(cx) == PlaybackState::Playing,
    );
    // never up to the very end: the next song would start
    let end = if duration > 1000 {
        (position + PART_MS).min(duration - 500)
    } else {
        position + PART_MS
    };
    let volume = player_slider(cx);
    let c = &mut session(cx).ear.compare;
    c.part = (end.saturating_sub(PART_MS), end);
    c.ids = ids;
    c.scale.clear();
    c.quiet = quiet;
    c.loud = loud;
    c.start_volume = Some(volume);
    c.song = song.path;
    c.generation += 1;
    let generation = c.generation;
    if !playing {
        cx.global::<PlaybackInterface>().play();
    }
    ask(cx, guesses, 0);
    cx.spawn(async move |cx| {
        loop {
            cx.background_executor()
                .timer(Duration::from_millis(100))
                .await;
            if !cx.update(|cx| tick(cx, generation)) {
                break;
            }
        }
    })
    .detach();
}

/// Keeps the few seconds looping and takes the next version each time they start again.
fn tick(cx: &mut App, generation: usize) -> bool {
    if session(cx).ear.compare.generation != generation {
        return false;
    }
    if let Some(v) = state::view() {
        keep_valid(&v, cx);
    }
    if session(cx).ear.compare.generation != generation {
        cx.refresh_windows();
        return false;
    }
    let position = *cx.global::<PlaybackInfo>().position.read(cx);
    let (from, to) = session(cx).ear.compare.part;
    // a position from before the seek may still arrive
    let just_sought = session(cx)
        .ear
        .compare
        .sought
        .is_some_and(|t| t.elapsed() < Duration::from_secs(1));
    if (position >= to || position + 1500 < from) && !just_sought {
        session(cx).ear.compare.sought = Some(Instant::now());
        cx.global::<PlaybackInterface>().seek(from as f64 / 1000.0);
        // shown as sought already, so that one round is one round
        let shown = cx.global::<PlaybackInfo>().position.clone();
        shown.update(cx, |p, _| *p = from);
        let c = &mut session(cx).ear.compare;
        if !c.hold {
            let done = now(c).is_some_and(|n| n.question().is_none());
            let turns = if done { DONE } else { ASKING };
            c.turn = (c.turn + 1) % turns.len();
            c.side = turns[c.turn];
            sound(cx);
        }
    }
    cx.refresh_windows();
    true
}

fn answer(cx: &mut App, answer: Answer) {
    let c = &session(cx).ear.compare;
    let Some(now) = now(c) else {
        return;
    };
    let Some(q) = now.question() else {
        return;
    };
    let mut guesses = now.step.guesses.clone();
    if let Some(g) = guesses.get_mut(&q.group) {
        *g = dreepy_core::compare_narrow(g.clone(), q.at, now.step.a, now.step.b, answer);
    }
    ask(cx, guesses, now.step.n + 1);
}

fn press(cx: &mut App, side: Side) {
    match side {
        Side::A => answer(cx, Answer::A),
        Side::B => answer(cx, Answer::B),
        _ => listen(cx, side),
    }
}

/// Keeps `side` playing.
fn listen(cx: &mut App, side: Side) {
    let c = &mut session(cx).ear.compare;
    let done = now(c).is_some_and(|n| n.question().is_none());
    let turns = if done { DONE } else { ASKING };
    c.side = side;
    c.hold = true;
    c.turn = turns.iter().position(|t| *t == side).unwrap_or(0);
    sound(cx);
    cx.refresh_windows();
}

fn use_it(cx: &mut App) {
    let Some(v) = state::view() else {
        return;
    };
    let c = &session(cx).ear.compare;
    let Some(now) = now(c) else {
        return;
    };
    let names = v
        .settings
        .groups
        .iter()
        .filter(|g| c.ids.contains(&g.id))
        .map(|g| (g.id.clone(), g.name.clone()))
        .collect();
    let result = EarResult {
        id: state::new_id("e"),
        name: None,
        at: chrono::Utc::now().timestamp_millis() as f64,
        song: ear::song_label(&v),
        names,
        points: points(c, &now.step, &v.settings),
    };
    end(cx);
    session(cx).ear.shown = Some(result.id.clone());
    super::widgets::edit(cx, |s| {
        *s = dreepy_core::keep_ear_result(s.clone(), result.clone())
    });
    ear::apply(cx, result);
}

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    if running(cx) {
        run(v, window, cx)
    } else {
        setup(v, cx)
    }
}

/// The two volumes, before Play.
fn setup(v: &View, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let marks = marks_of(&s.markers);
    let (lo, top) = chart_range(s);
    let reach = top.min(ear::reach(v).1);
    let c = &session(cx).ear.compare;
    let loud = c
        .loud_at
        .or_else(|| marks.len().checked_sub(2).map(|i| marks[i].0.db))
        .unwrap_or(reach)
        .clamp(lo + GAP, (lo + GAP).max(reach));
    let quiet = c
        .quiet_at
        .or_else(|| marks.get(1).map(|m| m.0.db))
        .unwrap_or(lo)
        .clamp(lo, loud - GAP);
    let possible = reach - lo >= GAP;
    let slider =
        |id: &'static str, value: f64, limit: f64, set: Rc<dyn Fn(f64, &mut App)>| LevelSlider {
            id: id.into(),
            value,
            min: lo,
            max: top,
            step: 1.0,
            limit,
            text: level_text(value, s).into(),
            marks: ear::markers_under(s),
            set,
        };
    let heading = |t: &'static str| div().text_sm().font_weight(FontWeight::SEMIBOLD).child(t);
    let ids = dreepy_core::ear_groups(s.clone());
    let can = v.song.is_some() && v.enabled && s.volume_eq_enabled && !ids.is_empty() && possible;
    let name = format!("Play, up to {}", level_text(loud, s));
    let play = if can {
        primary("dreepy-compare-play", name, move |_, cx| {
            start(cx, quiet, loud)
        })
    } else {
        btn("dreepy-compare-play", name, |_, _| {})
    };
    ear::card()
        .child(heading("Quiet"))
        .child(slider(
            "dreepy-compare-quiet",
            quiet,
            loud - GAP,
            Rc::new(|db, cx| {
                session(cx).ear.compare.quiet_at = Some(db);
                cx.refresh_windows();
            }),
        ))
        .child(heading("Loud"))
        .child(slider(
            "dreepy-compare-loud",
            loud,
            reach,
            Rc::new(move |db, cx| {
                let c = &mut session(cx).ear.compare;
                c.quiet_at = Some(quiet.min(db - GAP));
                c.loud_at = Some(db);
                cx.refresh_windows();
            }),
        ))
        .when(!possible, |d| {
            d.child(hint(
                "Turn up the computer: the player cannot reach a loud volume now.",
            ))
        })
        .when(ids.is_empty(), |d| {
            d.child(hint(
                "No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.",
            ))
        })
        .child(
            line()
                .child(div().when(!can, |d| d.opacity(0.4)).child(play))
                .children(v.song.is_none().then(|| hint("Play a song first"))),
        )
        .into_any_element()
}

fn tile(c: &Compare, side: Side, name: &'static str, level: String, playing: bool) -> AnyElement {
    let on = c.side == side;
    let share = |from: u64, to: u64, at: u64| {
        (at.saturating_sub(from) as f32 / (to - from).max(1) as f32).clamp(0.0, 1.0)
    };
    let hold = c.hold;
    let part = c.part;
    div()
        .id(SharedString::from(format!("dreepy-compare-{name}")))
        .relative()
        .overflow_hidden()
        .flex()
        .flex_col()
        .flex_1()
        .items_center()
        .justify_center()
        .gap(px(2.0))
        .min_h(px(88.0))
        .border_1()
        .border_color(rgba(LINE))
        .rounded(px(8.0))
        .cursor_pointer()
        .when(on && playing, |d| d.bg(rgba(0x8080_8028)))
        .hover(|d| d.bg(rgba(0x8080_8018)))
        .child(
            div()
                .text_size(px(18.0))
                .font_weight(FontWeight::SEMIBOLD)
                .child(name),
        )
        .child(hint(level).text_xs())
        .when(on, |d| {
            d.child(
                canvas(
                    |_, _, _| (),
                    move |b, (), window, cx| {
                        let at = *cx.global::<PlaybackInfo>().position.read(cx);
                        let w = if hold { 1.0 } else { share(part.0, part.1, at) };
                        let mut bar = b;
                        bar.size.width = b.size.width * w;
                        window.paint_quad(gpui::fill(bar, rgb(0x5b8def)));
                    },
                )
                .absolute()
                .left_0()
                .bottom_0()
                .w_full()
                .h(px(3.0)),
            )
        })
        .on_hover(move |over, _, cx| {
            if *over {
                listen(cx, side);
            } else {
                session(cx).ear.compare.hold = false;
            }
        })
        .on_click(move |_, _, cx| press(cx, side))
        .into_any_element()
}

fn run(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let s = &v.settings;
    let playing = *cx.global::<PlaybackInfo>().playback_state.read(cx) == PlaybackState::Playing;
    let c = &session(cx).ear.compare;
    let Some(now) = now(c) else {
        return column().into_any_element();
    };
    let q = now.question().cloned();
    let done = q.is_none();
    let names = group_names(v);
    let name_of = |id: &str| names.get(id).cloned().unwrap_or_default();
    let color_of = |id: &str| series(s.groups.iter().position(|g| g.id == id).unwrap_or(0));
    let at = q.as_ref().map_or(1.0, |q| q.at);
    let asked_level = level_text(level_of(c.quiet, c.loud, at), s);
    let quiet_level = level_text(c.quiet, s);
    let tiles = if done {
        [
            (Side::Loud, "Loud", level_text(c.loud, s)),
            (Side::Off, "Off", quiet_level.clone()),
            (Side::On, "On", quiet_level),
        ]
    } else {
        [
            (Side::Loud, "Loud", level_text(c.loud, s)),
            (Side::A, "A", asked_level.clone()),
            (Side::B, "B", asked_level),
        ]
    };
    let tiles: Vec<AnyElement> = tiles
        .into_iter()
        .map(|(side, name, level)| tile(c, side, name, level, playing))
        .collect();

    let heading = match &q {
        Some(q) => line()
            .w_auto()
            .gap(px(4.0))
            .child("Which")
            .child(
                div()
                    .text_color(rgba(color_of(&q.group)))
                    .child(name_of(&q.group).to_lowercase()),
            )
            .child("is closer to Loud?"),
        None => line().w_auto().child("Your sound"),
    };
    let dots = (!done).then(|| {
        div()
            .flex()
            .gap(px(5.0))
            .children((0..now.asked.len()).map(|i| {
                div()
                    .w(px(6.0))
                    .h(px(6.0))
                    .rounded(px(3.0))
                    .bg(rgba(if i < now.step.n { 0xf1f2_f4ff } else { LINE }))
            }))
    });
    let mut body = ear::card()
        .child(
            line()
                .justify_between()
                .text_size(px(16.0))
                .font_weight(FontWeight::SEMIBOLD)
                .child(heading)
                .children(dots),
        )
        .child(div().flex().gap(px(8.0)).children(tiles));

    // ----- the sliders at the end -----
    if done {
        for id in c.ids.clone() {
            let Some(g) = s.groups.iter().find(|g| g.id == id) else {
                continue;
            };
            let big = dreepy_core::largest_gain_db(g.clone());
            let most = (2.0 * big.abs()).clamp(8.0, 20.0) * big.signum();
            let c = &session(cx).ear.compare;
            let value = best(c, &now.step, &id, 1.0);
            let base = dreepy_core::compare_best_at(
                now.step.guesses.get(&id).cloned().unwrap_or_default(),
                1.0,
            )
            .mean;
            let of = id.clone();
            body = body.child(
                line()
                    .flex_nowrap()
                    .child(ear::dot(color_of(&id)))
                    .child(div().w(px(96.0)).truncate().child(text(name_of(&id))))
                    .child(div().flex_1().min_w(px(80.0)).child(Track {
                        id: format!("dreepy-compare-{id}").into(),
                        value,
                        min: most.min(0.0),
                        max: most.max(0.0),
                        step: 0.1,
                        log: false,
                        disabled: false,
                        set: Rc::new(move |to, _, cx| {
                            if base.abs() > 0.01 {
                                session(cx).ear.compare.scale.insert(of.clone(), to / base);
                            }
                            listen(cx, Side::On);
                        }),
                    }))
                    .child(
                        div()
                            .w(px(72.0))
                            .child(text(format!("{} dB", boost_text(value)))),
                    ),
            );
        }
    }

    // ----- the buttons -----
    let back = session(cx).ear.compare.run.len() > 1;
    let (quiet, loud) = {
        let c = &session(cx).ear.compare;
        (c.quiet, c.loud)
    };
    let mut buttons = line();
    buttons = if done {
        buttons
            .child(primary("dreepy-compare-use", "Use this sound", |_, cx| {
                use_it(cx)
            }))
            .child(btn("dreepy-compare-again", "Start over", move |_, cx| {
                start(cx, quiet, loud)
            }))
    } else {
        buttons.child(btn("dreepy-compare-same", "Can't tell", |_, cx| {
            answer(cx, Answer::Same)
        }))
    };
    body = body.child(
        buttons
            .when(back, |d| {
                d.child(btn("dreepy-compare-back", "Back", |_, cx| {
                    let c = &mut session(cx).ear.compare;
                    c.run.pop();
                    c.scale.clear();
                    restart(cx);
                }))
            })
            .child(div().flex_1())
            .when(!playing, |d| {
                d.child(btn("dreepy-compare-resume", "Play", |_, cx| {
                    cx.global::<PlaybackInterface>().play();
                }))
            })
            .child(btn("dreepy-compare-stop", "Stop", |_, cx| {
                end(cx);
                cx.refresh_windows();
            })),
    );

    // ----- the graph -----
    let simple = session(cx).ear.compare.simple;
    let seg = segmented_control::<bool>("dreepy-compare-graph")
        .option(false, "Detailed")
        .option(true, "Simple")
        .selected(simple)
        .on_change(|to, _, cx| {
            session(cx).ear.compare.simple = *to;
            cx.refresh_windows();
        });
    body = body.child(div().w(px(220.0)).child(seg));
    let c = &session(cx).ear.compare;
    // where the graphs stand: without the cut that evens out A and B, which would tell them apart
    let shown = if c.side == Side::Loud {
        c.loud
    } else {
        level_of(c.quiet, c.loud, at)
    };
    let range = chart_range(s);
    let levels: Vec<f64> = (0..POINTS)
        .map(|i| range.0 + (range.1 - range.0) * i as f64 / (POINTS - 1) as f64)
        .collect();
    let at_levels = curves(c, &now, s, &levels);
    let at_shown = curves(c, &now, s, &[shown]).pop().unwrap_or_default();
    let of = |m: &HashMap<String, f64>, id: &str| m.get(id).copied().unwrap_or(0.0);
    body = body.child(
        line()
            .gap(px(16.0))
            .child(
                div()
                    .text_size(px(16.0))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(format!("Volume now {}", level_text(shown, s))),
            )
            // no values while A and B are being compared
            .children(c.ids.iter().map(|id| {
                line()
                    .w_auto()
                    .gap(px(6.0))
                    .child(ear::dot(color_of(id)))
                    .child(hint(name_of(id)))
                    .children(done.then(|| text(format!("{} dB", boost_text(of(&at_shown, id))))))
            })),
    );
    if simple {
        let lines = c
            .ids
            .iter()
            .map(|id| {
                let ys = levels
                    .iter()
                    .zip(&at_levels)
                    .map(|(&level, m)| {
                        let at = ((c.loud - level) / (c.loud - c.quiet)).clamp(0.0, 1.0);
                        let sd = if done {
                            0.0
                        } else {
                            dreepy_core::compare_best_at(
                                now.step.guesses.get(id).cloned().unwrap_or_default(),
                                at,
                            )
                            .sd
                        };
                        (of(m, id), sd)
                    })
                    .collect();
                (color_of(id), ys)
            })
            .collect();
        let share = ((shown - range.0) / (range.1 - range.0).max(1e-9)) as f32;
        body = body.child(spread(lines, share.clamp(0.0, 1.0), range, s));
    } else {
        let curves = c
            .ids
            .iter()
            .map(|id| Curve {
                name: SharedString::from(name_of(id)),
                color: color_of(id),
                ys: at_levels.iter().map(|m| of(m, id)).collect(),
                now: of(&at_shown, id),
            })
            .collect();
        let flat = dreepy_core::flat_at_db(s.clone());
        let plotted = if done {
            points(c, &now.step, s)
                .iter()
                .filter(|p| p.level_db < flat)
                .flat_map(|p| {
                    c.ids.iter().map(|id| EarDot {
                        group: id.clone(),
                        color: color_of(id),
                        level: p.level_db,
                        boost: of(&p.boosts, id),
                    })
                })
                .collect()
        } else {
            Vec::new()
        };
        let still = ear::reduced_motion(cx);
        let range = super::boost_chart::eased("dreepy-compare-range", range, still, window, cx);
        body = body.child(BoostChart {
            id: "dreepy-compare-chart",
            names: marks_of(&s.markers)
                .into_iter()
                .map(|(m, _)| (m.name, m.db))
                .filter(|m| m.1 >= range.0 && m.1 <= range.1)
                .collect(),
            ear: Some(EarLayer {
                plotted,
                open: Vec::new(),
                next: Vec::new(),
                faint: !done,
                fixed: true,
                drag: Rc::new(|_, _, _, _| {}),
                remove: Rc::new(|_, _| {}),
            }),
            range,
            curves,
            level: shown,
            marks: ear::marks_in(s, range),
            ticks: percent_ticks(range, level_range(s)),
            rings: Vec::new(),
            fits: Vec::new(),
            level_names: levels.iter().map(|&l| level_text(l, s)).collect(),
            off: false,
            held: false,
            height: 240.0,
        });
    }
    body.into_any_element()
}

/// The simple graph: each curve with how unsure it still is around it. `ys`: (boost, spread) across the range.
fn spread(
    lines: Vec<(u32, Vec<(f64, f64)>)>,
    now: f32,
    range: (f64, f64),
    s: &Settings,
) -> impl IntoElement {
    // the boosts set the scale, not how unsure they are
    let (low, top, step) = db_scale(lines.iter().flat_map(|l| l.1.iter().map(|y| y.0)));
    let (lo, hi) = level_range(s);
    let percent = |db: f64| ((db - lo) / (hi - lo).max(1e-9) * 100.0).round();
    let ends = [percent(range.0), percent(range.1)];
    let scale = |t: String| div().text_xs().opacity(0.7).child(t);
    div()
        .flex()
        .flex_col()
        .child(scale(format!("{} dB", super::logic::axis_db(top))))
        .child(
            canvas(
                |_, _, _| (),
                move |b, (), window, _| {
                    let y = |v: f64| {
                        let share = ((top - v.clamp(low, top)) / (top - low).max(1e-9)) as f32;
                        b.origin.y + b.size.height * share
                    };
                    let x = |i: usize, n: usize| {
                        b.origin.x + b.size.width * (i as f32 / (n - 1).max(1) as f32)
                    };
                    for i in 0..=((top - low) / step.max(1e-9)).round() as usize {
                        let grid = gpui::Bounds::new(
                            point(b.origin.x, y(low + i as f64 * step)),
                            gpui::size(b.size.width, px(1.0)),
                        );
                        window.paint_quad(gpui::fill(grid, rgba(LINE)));
                    }
                    let at = gpui::Bounds::new(
                        point(b.origin.x + b.size.width * now, b.origin.y),
                        gpui::size(px(1.0), b.size.height),
                    );
                    window.paint_quad(gpui::fill(at, rgba(0x8080_80c0)));
                    for (color, ys) in &lines {
                        let n = ys.len();
                        let mut band = PathBuilder::fill();
                        for (i, v) in ys.iter().enumerate() {
                            let to = point(x(i, n), y(v.0 + v.1));
                            if i == 0 {
                                band.move_to(to);
                            } else {
                                band.line_to(to);
                            }
                        }
                        for (i, v) in ys.iter().enumerate().rev() {
                            band.line_to(point(x(i, n), y(v.0 - v.1)));
                        }
                        band.close();
                        if let Ok(path) = band.build() {
                            let mut c: gpui::Hsla = rgba(*color).into();
                            c.a = 0.18;
                            window.paint_path(path, c);
                        }
                        let mut curve = PathBuilder::stroke(px(2.0));
                        for (i, v) in ys.iter().enumerate() {
                            let to = point(x(i, n), y(v.0));
                            if i == 0 {
                                curve.move_to(to);
                            } else {
                                curve.line_to(to);
                            }
                        }
                        if let Ok(path) = curve.build() {
                            window.paint_path(path, rgba(*color));
                        }
                    }
                },
            )
            .w_full()
            .h(px(200.0)),
        )
        .child(scale(format!("{} dB", super::logic::axis_db(low))))
        .child(
            div()
                .flex()
                .justify_between()
                .child(scale(format!("{}%", ends[0])))
                .child(scale(format!("{}%", ends[1]))),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn levels_run_from_loud_to_quiet() {
        assert_eq!(level_of(60.0, 80.0, 0.0), 80.0);
        assert_eq!(level_of(60.0, 80.0, 1.0), 60.0);
        assert_eq!(level_of(60.0, 80.0, 0.5), 70.0);
    }

    #[test]
    fn only_the_louder_version_comes_down() {
        let group = dreepy_core::defaults::default_settings(0.0).groups[0].clone();
        assert!(evened(&group, 9.0, 3.0) < 0.0);
        assert_eq!(evened(&group, 3.0, 9.0), 0.0);
        let big = dreepy_core::largest_gain_db(group.clone());
        let at = filters_at(&group, big);
        assert!(
            at.iter()
                .zip(group.filters.iter().filter(|f| f.enabled))
                .all(|(a, b)| (a.gain_db - b.gain_db).abs() < 1e-9)
        );
    }
}
