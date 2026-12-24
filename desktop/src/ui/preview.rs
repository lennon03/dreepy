//! The preview at the top of "Sound" (`web/eq/Preview.svelte`): the boost by volume or the frequency response, the
//! numbers at the level shown, and the level slider.

use std::rc::Rc;

use dreepy_core::{
    BoostCurveInfo, boost_curves, builtin_curves, combined_response_db, ear_rows,
    interpolate_curve, log_freqs, sorted_markers, target_shift,
};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, SharedString, Styled, Window, div,
    prelude::FluentBuilder, px, rgba,
};

use crate::{
    dreepy::state::{self, View},
    settings::SettingsGlobal,
    ui::components::segmented_control::segmented_control,
};

use super::{
    boost_chart::{BoostChart, Curve, PL, POINTS, PR, eased, percent_ticks, series},
    eq_controls::switch,
    eq_graph::{DIM, FreqGraph, Line},
    level_scale::LevelScale,
    logic::{
        boost_text, chart_range, ear_names, grown_range, level_range, level_text, preview_range,
        result_label, round_to,
    },
    session::session,
    widgets::{card, hint, line, pick, set_player_db},
};

const RATE: f64 = 48_000.0;
const PLOT: f32 = 230.0;

/// A level that follows what plays, unless the slider was moved since the volume last did.
fn shown_level(v: &View, cx: &mut App) -> f64 {
    let now = round_to(v.result.level_db, 1);
    let (lo, hi) = preview_range(&v.settings);
    let p = &mut session(cx).preview;
    if p.at.is_some_and(|at| at != now) {
        p.slider = None;
    }
    p.at = Some(now);
    match p.slider {
        Some(at) if !p.follow => at.clamp(lo, hi),
        _ => v.result.level_db,
    }
}

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    let level = shown_level(v, cx);
    let response = session(cx).preview.response;
    let s = &v.settings;
    let off = !s.volume_eq_enabled || s.boost_amount < 0.025;

    let seg = segmented_control::<bool>("dreepy-preview-view")
        .option(false, "By volume")
        .option(true, "Frequencies")
        .selected(response)
        .on_change(|to, _, cx| {
            session(cx).preview.response = *to;
            cx.refresh_windows();
        });

    let at = state::result_at(level, Some(true));
    let numbers = at.as_ref().map(|r| {
        line()
            .gap(px(16.0))
            .child(
                div()
                    .text_size(px(16.0))
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .child(format!("Volume {}", level_text(level, s))),
            )
            .when(off, |d| d.child(hint("Volume boost is off")))
            .when(!off, |d| {
                d.children(r.groups.iter().enumerate().map(|(i, g)| {
                    let boost = if v.hold_original { 0.0 } else { g.boost_db };
                    div()
                        .flex()
                        .items_center()
                        .gap(px(6.0))
                        .text_sm()
                        .child(
                            div()
                                .w(px(8.0))
                                .h(px(8.0))
                                .rounded(px(4.0))
                                .bg(rgba(series(i))),
                        )
                        .child(hint(g.name.clone()))
                        .child(format!("{} dB", boost_text(boost)))
                }))
            })
    });

    let range = preview_range(s);
    let (plot, along): (AnyElement, (f64, f64)) = if response {
        (frequencies(v, level, off).into_any_element(), range)
    } else {
        let (chart, axis) = by_volume(v, level, off, window, cx);
        (chart.into_any_element(), (axis.0.min(range.0), axis.1))
    };

    let marks = sorted_markers(s.markers.clone())
        .into_iter()
        .map(|m| (m.name, m.db))
        .collect();
    let (lo, hi) = level_range(s);
    let follow = session(cx).preview.follow;
    let too_loud = !follow && v.result.level_db > range.1 + 0.05;
    let scale = LevelScale {
        id: "dreepy-preview-level".into(),
        value: level,
        min: along.0,
        max: along.1,
        limit: range.1,
        step: (hi - lo) / 200.0,
        left: if response { 9.0 } else { PL },
        right: if response { 9.0 } else { PR },
        marks,
        set: Rc::new(|db, cx| {
            if session(cx).preview.follow {
                // one dB of volume is one dB of level
                if let Some(v) = state::view() {
                    let delta = db - (v.result.level_db - v.result.cap_cut_db);
                    set_player_db(cx, (v.volume_db + delta).clamp(-60.0, 0.0));
                }
            } else {
                session(cx).preview.slider = Some(db);
                cx.refresh_windows();
            }
        }),
    };

    let inexact = s.gear.estimated || s.gear.max_from == dreepy_core::MaxFrom::Db;
    let controls = line()
        .when(inexact, |d| d.child(hint("Estimated level")))
        .children((!response && !s.ear_results.is_empty()).then(|| ear_pickers(v, cx)))
        .child(div().flex_1())
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(8.0))
                .when(too_loud, |d| d.opacity(0.6))
                .child(hint("Follow what plays"))
                .child(switch("dreepy-follow", follow, move |on, cx| {
                    if !too_loud {
                        session(cx).preview.follow = on;
                        cx.refresh_windows();
                    }
                })),
        );

    card()
        .child(div().w(px(280.0)).child(seg))
        .children(numbers)
        .child(plot)
        .when(response, |d| d.child(hint("Volume")))
        .child(scale)
        .child(controls)
        .into_any_element()
}

fn ear_pickers(v: &View, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let p = &session(cx).preview;
    let shown = p
        .ear_id
        .clone()
        .filter(|id| s.ear_results.iter().any(|r| &r.id == id));
    let fit = (!p.hide_fit).then_some(p.fit_kind);
    let mut results: Vec<(Option<String>, SharedString)> = vec![(None, "None".into())];
    results.extend(
        s.ear_results
            .iter()
            .map(|r| (Some(r.id.clone()), result_label(r).into())),
    );
    let mut fits: Vec<(Option<dreepy_core::CurveKind>, SharedString)> = vec![(None, "None".into())];
    fits.extend(
        boost_curves()
            .into_iter()
            .map(|c: BoostCurveInfo| (Some(c.kind), c.label.into())),
    );
    line()
        .w_auto()
        .child(hint("Set by ear dots"))
        .child(pick(
            "dreepy-preview-ear",
            shown.clone(),
            results,
            |to, cx| {
                session(cx).preview.ear_id = to.clone();
                cx.refresh_windows();
            },
        ))
        .when(shown.is_some(), |d| {
            d.child(hint("Fit"))
                .child(pick("dreepy-preview-fit", fit, fits, |to, cx| {
                    let p = &mut session(cx).preview;
                    p.hide_fit = to.is_none();
                    if let Some(kind) = to {
                        p.fit_kind = *kind;
                    }
                    cx.refresh_windows();
                }))
        })
}

fn by_volume(
    v: &View,
    level: f64,
    off: bool,
    window: &mut Window,
    cx: &mut App,
) -> (BoostChart, (f64, f64)) {
    let s = &v.settings;
    let wanted = grown_range(chart_range(s), [level]);
    let still = cx
        .global::<SettingsGlobal>()
        .model
        .read(cx)
        .interface
        .reduced_motion;
    let range = eased("dreepy-preview-range", wanted, still, window, cx);
    let levels: Vec<f64> = (0..POINTS)
        .map(|i| range.0 + (range.1 - range.0) * i as f64 / (POINTS - 1) as f64)
        .collect();
    let results: Vec<_> = levels
        .iter()
        .filter_map(|&l| state::result_at(l, Some(true)))
        .collect();
    let now = state::result_at(level, Some(true));
    let curves = s
        .groups
        .iter()
        .enumerate()
        .map(|(i, g)| Curve {
            name: g.name.clone().into(),
            color: series(i),
            ys: results
                .iter()
                .map(|r| r.groups.get(i).map_or(0.0, |g| g.boost_db))
                .collect(),
            now: now
                .as_ref()
                .and_then(|r| r.groups.get(i))
                .map_or(0.0, |g| g.boost_db),
        })
        .collect();

    let p = &session(cx).preview;
    let target = p
        .ear_id
        .as_ref()
        .and_then(|id| s.ear_results.iter().find(|r| &r.id == id));
    let mut rings = Vec::new();
    let mut fits = Vec::new();
    if let Some(target) = target {
        for (i, g) in s.groups.iter().enumerate().filter(|(_, g)| g.enabled) {
            rings.extend(
                target
                    .points
                    .iter()
                    .filter_map(|p| p.boosts.get(&g.id).map(|b| (series(i), p.level_db, *b))),
            );
        }
        if !p.hide_fit && !dreepy_core::ear_result_in_use(s.clone(), target.clone(), p.fit_kind) {
            for row in ear_rows(s.clone(), target.points.clone(), ear_names(s), p.fit_kind) {
                let group = s.groups.iter().position(|g| g.id == row.id && g.enabled);
                if let (Some(i), true) = (group, row.fit.is_some()) {
                    let ys = levels
                        .iter()
                        .map(|&l| dreepy_core::ear_fit_at(s.clone(), row.clone(), l))
                        .collect();
                    fits.push((series(i), ys));
                }
            }
        }
    }
    let chart = BoostChart {
        id: "dreepy-preview-chart",
        names: Vec::new(),
        ear: None,
        range,
        curves,
        level,
        marks: s
            .markers
            .iter()
            .map(|m| m.db)
            .filter(|db| *db >= range.0 && *db <= range.1)
            .collect(),
        ticks: percent_ticks(range, level_range(s)),
        rings,
        fits,
        level_names: levels.iter().map(|&l| level_text(l, s)).collect(),
        off,
        held: v.hold_original,
        height: PLOT,
    };
    (chart, range)
}

/// What is heard at `level`: the gear's curve with the equalizer, without the boost, and the target; each group's share
/// of the boost filled in its color (`web/eq/ResponseGraph.svelte`).
pub fn frequencies(v: &View, level: f64, off: bool) -> FreqGraph {
    let s = &v.settings;
    let freqs = log_freqs(260, 20.0, 20000.0);
    let curves = builtin_curves();
    let points = |id: &str| curves.iter().find(|c| c.id == id).map(|c| c.points.clone());
    let iem = points(&s.gear.iem_curve_id);
    let target = points(&s.gear.target_curve_id);
    let offset = iem
        .as_ref()
        .map_or(0.0, |p| 60.0 - interpolate_curve(p.clone(), vec![500.0])[0]);
    let gear: Vec<f64> = iem.as_ref().map_or_else(
        || vec![60.0; freqs.len()],
        |p| {
            interpolate_curve(p.clone(), freqs.clone())
                .iter()
                .map(|v| v + offset)
                .collect()
        },
    );
    let heard = |r: Option<dreepy_core::MathResult>| {
        r.map(|r| {
            if v.hold_original {
                dreepy_core::original_level(r)
            } else {
                r
            }
        })
    };
    let response = |r: &Option<dreepy_core::MathResult>| -> Vec<f64> {
        let filters = r.as_ref().map_or_else(Vec::new, |r| {
            r.fixed
                .iter()
                .chain(r.groups.iter().flat_map(|g| &g.filters))
                .copied()
                .collect()
        });
        let eq = combined_response_db(filters, freqs.clone(), RATE);
        gear.iter().zip(&eq).map(|(a, b)| a + b).collect()
    };
    let with = heard(state::result_at(level, None));
    let without = heard(state::result_at(level, Some(false)));
    let with_y = response(&with);
    let without_y = response(&without);

    let one = |name: &str, ys: Vec<f64>, color: Option<u32>, dashed: bool, thin: bool| Line {
        name: SharedString::from(name.to_string()),
        ys,
        color,
        dashed,
        thin,
    };
    let mut lines = Vec::new();
    if !off {
        lines.push(one("With boost", with_y.clone(), None, false, false));
    }
    lines.push(one("Without", without_y.clone(), Some(DIM), false, true));
    if let (Some(iem), Some(target)) = (iem, target) {
        let shift = target_shift(iem, target.clone()) + offset;
        let ys = interpolate_curve(target, freqs.clone())
            .iter()
            .map(|v| v + shift)
            .collect();
        lines.push(one("Target", ys, Some(DIM), true, true));
    }

    // what each group adds, stacked in its color; a cut would lay one part over another, then one plain area
    let mut areas = Vec::new();
    if !off && let Some(r) = &with {
        let alpha = |c: u32| (c & 0xffff_ff00) | 0x52;
        if r.groups.iter().any(|g| g.boost_db < -0.05) {
            areas.push((alpha(0x7c7c8e00), without_y.clone(), with_y));
        } else {
            let mut from = without_y.clone();
            for (i, g) in r.groups.iter().enumerate() {
                let add = combined_response_db(g.filters.clone(), freqs.clone(), RATE);
                let to: Vec<f64> = from.iter().zip(&add).map(|(a, b)| a + b).collect();
                areas.push((alpha(series(i)), from, to.clone()));
                from = to;
            }
        }
    }
    // the axis comes from both ends of the level slider with all filters on, so that it stays put
    let (lo, hi) = preview_range(s);
    let y_extra = [lo, hi]
        .into_iter()
        .flat_map(|db| response(&state::result_at(db, Some(true))))
        .collect();
    FreqGraph {
        freqs,
        lines,
        areas,
        y_extra,
        height: PLOT,
    }
}
