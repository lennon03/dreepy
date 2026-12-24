//! "Sound": the profile, what is heard now, and the volume boost with its groups.

use dreepy_core::{
    BoostCurveInfo, CurveKind, CurveParams, Filter, FilterType, ParamSpec, VolumeGroup,
    boost_curves, builtin_profile_id, can_add_profile, flat_at_db, full_at_db,
};
use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, MouseButton, ParentElement, SharedString,
    Styled, Window, div, prelude::FluentBuilder, px, rgba,
};

use crate::dreepy::state::{self, View};

use super::{
    logic::{hz, level_range, level_text, round_to, set_group_boost, signed_db, strongest_gain},
    session::{Shares, session},
    widgets::{
        LINE, btn, card, check, column, confirm, edit, edit_value, group_names, hint, line,
        log_slider, pick, replace_settings, row, slider, text, text_field, title, trash,
    },
};

const MAX_GROUPS: usize = 20;
pub const MAX_FILTERS: usize = 32;
const MAX_GAIN: f64 = 20.0;

pub fn render(v: &View, window: &mut Window, cx: &mut App) -> AnyElement {
    column()
        .child(profiles(v, true, window, cx))
        .child(now(v))
        .child(boost(v, window, cx))
        .into_any_element()
}

// ---------- profiles ----------

pub(super) fn profiles(
    v: &View,
    explain: bool,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let s = &v.settings;
    let id = s.profile_id.clone();
    let builtin = id == builtin_profile_id();
    let name = s
        .profiles
        .iter()
        .find(|p| p.id == id)
        .map(|p| p.name.clone())
        .unwrap_or_default();
    let renaming = session(cx).renaming.as_deref() == Some(id.as_str());

    let picker = pick(
        "dreepy-profile",
        id.clone(),
        s.profiles
            .iter()
            .map(|p| (p.id.clone(), SharedString::from(p.name.clone()))),
        |to, cx| {
            let Some(v) = state::view() else {
                return;
            };
            session(cx).renaming = None;
            replace_settings(cx, dreepy_core::switch_profile(v.settings, to.clone()));
        },
    )
    .full_width();

    let can_add = can_add_profile(s.clone());
    let remove_name = name.clone();
    let rename_id = id.clone();

    card()
        .child(row("Listening on", picker))
        .when(renaming, |this| {
            let to = id.clone();
            let field = text_field(format!("dreepy-name-{id}"), &name, window, cx, move |new, cx| {
                let (to, new) = (to.clone(), new.to_string());
                session(cx).renaming = None;
                edit_value(cx, |s| dreepy_core::rename_profile(s, to, new));
            });
            this.child(row(
                "Name",
                line()
                    .child(div().flex_1().child(field))
                    .child(hint("Enter saves")),
            ))
        })
        .child(
            line()
                .when(can_add, |this| {
                    this.child(btn("dreepy-add", "Add", |_, cx| {
                        let Some(v) = state::view() else {
                            return;
                        };
                        let new = state::new_id("p");
                        replace_settings(cx, dreepy_core::add_profile(v.settings, new.clone()));
                        session(cx).renaming = Some(new);
                    }))
                    .child(btn("dreepy-duplicate", "Duplicate", |_, cx| {
                        let new = state::new_id("p");
                        edit_value(cx, |s| dreepy_core::duplicate_profile(s, new.clone()));
                        session(cx).renaming = Some(new);
                    }))
                })
                .when(!builtin, |this| {
                    this.child(btn("dreepy-rename", "Rename", move |_, cx| {
                        session(cx).renaming = Some(rename_id.clone());
                        cx.refresh_windows();
                    }))
                    .child(btn("dreepy-remove", "Remove", move |_, cx| {
                        confirm(
                            cx,
                            "Remove profile",
                            format!("Remove the profile \"{remove_name}\"?"),
                            "Remove",
                            |_, cx| {
                                let Some(v) = state::view() else {
                                    return;
                                };
                                replace_settings(cx, dreepy_core::remove_profile(v.settings));
                            },
                        );
                    }))
                }),
        )
        .when(explain, |this| {
            this.child(hint(
                "A profile holds the equalizer, the volume boost and the headphones with their markers and limit. \
                 A change to the built-in sound is saved in a profile of its own.",
            ))
        })
}

// ---------- now ----------

fn now(v: &View) -> impl IntoElement {
    let s = &v.settings;
    let r = &v.result;
    let names = group_names(v);
    let boosts = r
        .groups
        .iter()
        .map(|g| {
            format!(
                "{} {}",
                names.get(&g.id).cloned().unwrap_or_default(),
                signed_db(g.boost_db)
            )
        })
        .collect::<Vec<_>>()
        .join(" · ");
    let mut cuts = Vec::new();
    if r.cap_cut_db < -0.05 {
        cuts.push(format!("Volume limit {}", signed_db(r.cap_cut_db)));
    }
    if r.clip_cut_db < -0.05 {
        cuts.push(format!("Cut so nothing clips {}", signed_db(r.clip_cut_db)));
    }

    let level = format!(
        "Level now {} · {:.1} dB at your ear{}",
        level_text(r.level_db, s),
        r.level_db,
        if v.song.is_none() {
            " (no song yet)"
        } else {
            ""
        }
    );

    card()
        .child(text(level))
        .child(text(format!("Boost: {boosts}")))
        .children((!cuts.is_empty()).then(|| text(cuts.join(" · "))))
        .child(
            line()
                .child(
                    div()
                        .id("dreepy-hold-area")
                        .on_mouse_up(MouseButton::Left, |_, _, cx| hold(cx, false))
                        .on_mouse_up_out(MouseButton::Left, |_, _, cx| hold(cx, false))
                        .child(
                            btn("dreepy-hold", "Hold for original", |_, _| {})
                                .on_mouse_down(MouseButton::Left, |_, _, cx| hold(cx, true)),
                        ),
                )
                .child(hint(if v.hold_original {
                    "Original: no boost, no equalizer."
                } else {
                    "Keep it pressed to hear the song without boost and equalizer."
                })),
        )
}

fn hold(cx: &mut App, on: bool) {
    if state::view().is_some_and(|v| v.hold_original != on) {
        state::set_hold_original(on);
        cx.refresh_windows();
    }
}

// ---------- volume boost ----------

fn boost(v: &View, window: &mut Window, cx: &mut App) -> impl IntoElement {
    let s = &v.settings;
    let curves = boost_curves();
    let groups: Vec<AnyElement> = s
        .groups
        .iter()
        .map(|g| group(v, g, &curves, window, cx).into_any_element())
        .collect();
    column()
        .child(title("Volume boost"))
        .child(
            check(
                "dreepy-boost-on",
                "Volume boost",
                s.volume_eq_enabled,
                |on, cx| edit(cx, |s| s.volume_eq_enabled = on),
            )
            .subtext("More bass and treble as you turn the player's volume down."),
        )
        .children(groups)
        .when(s.groups.len() < MAX_GROUPS, |this| {
            this.child(line().child(btn("dreepy-add-group", "Add group", |_, cx| {
                let id = state::new_id("g");
                session(cx).open_groups.insert(id.clone());
                edit(cx, |s| {
                    s.groups.push(VolumeGroup {
                        name: format!("Group {}", s.groups.len() + 1),
                        id,
                        curve: CurveKind::Steady,
                        power: 1.0,
                        params: None,
                        full_at_db: 18.0,
                        full_at_level_db: None,
                        full_at_marker: None,
                        filters: vec![new_filter()],
                        enabled: true,
                    });
                });
            })))
        })
}

pub fn new_filter() -> Filter {
    Filter {
        freq: 1000.0,
        q: 1.0,
        gain_db: 3.0,
        kind: None,
        enabled: true,
    }
}

/// Changes one group by its id.
fn change(cx: &mut App, id: &str, f: impl FnOnce(&mut VolumeGroup)) {
    edit(cx, |s| {
        if let Some(g) = s.groups.iter_mut().find(|g| g.id == id) {
            f(g);
        }
    });
}

fn group(
    v: &View,
    g: &VolumeGroup,
    curves: &[BoostCurveInfo],
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let s = &v.settings;
    let id = g.id.clone();
    let open = session(cx).open_groups.contains(&id);
    let name = {
        let id = id.clone();
        text_field(
            format!("dreepy-group-name-{}-{}", s.profile_id, g.id),
            &g.name,
            window,
            cx,
            move |new, cx| {
                if !new.is_empty() {
                    change(cx, &id, |g| g.name = new.into());
                }
            },
        )
    };

    let header = line()
        .flex_nowrap()
        .child({
            let id = id.clone();
            check(
                format!("dreepy-group-on-{id}"),
                "",
                g.enabled,
                move |on, cx| change(cx, &id, |g| g.enabled = on),
            )
        })
        .child(div().flex_1().min_w_0().child(name))
        .child({
            let id = id.clone();
            btn(
                SharedString::from(format!("dreepy-group-open-{id}")),
                if open { "Done" } else { "Edit" },
                move |_, cx| {
                    let set = &mut session(cx).open_groups;
                    if !set.remove(&id) {
                        set.insert(id.clone());
                    }
                    cx.refresh_windows();
                },
            )
        })
        .when(s.groups.len() > 1, |this| {
            let id = id.clone();
            let name = g.name.clone();
            this.child(trash(
                SharedString::from(format!("dreepy-group-remove-{id}")),
                move |_, cx| {
                    let id = id.clone();
                    confirm(
                        cx,
                        "Remove group",
                        format!("Remove the group \"{name}\" and its filters?"),
                        "Remove",
                        move |_, cx| edit(cx, |s| s.groups.retain(|g| g.id != id)),
                    );
                },
            ))
        });

    // one slider for the strongest filter, the others keep their share of it
    let strongest = strongest_gain(g);
    let all = {
        let id = id.clone();
        let cut = session(cx)
            .shares
            .get(&id)
            .map_or(strongest < 0.0, |k| k.sign < 0.0);
        let range = if cut {
            (-MAX_GAIN, 0.0)
        } else {
            (0.0, MAX_GAIN)
        };
        slider(
            format!("dreepy-boost-{id}"),
            strongest,
            range,
            1,
            signed_db,
            move |to, cx| {
                let Some(v) = state::view() else {
                    return;
                };
                let had: Option<Shares> = session(cx).shares.get(&id).cloned();
                let mut settings = v.settings;
                let shares = set_group_boost(&mut settings, &id, to, had);
                if let Some(shares) = shares {
                    session(cx).shares.insert(id.clone(), shares);
                }
                edit(cx, |s| *s = settings);
            },
        )
    };

    let mut body = card().child(header).child(row("Boost", all));
    if !open {
        return body;
    }

    // Full at: a marker below flat, or a level
    let flat = flat_at_db(s.clone());
    let marker = g
        .full_at_marker
        .clone()
        .filter(|m| s.markers.iter().any(|x| &x.id == m && x.db < flat));
    let level = flat - full_at_db(g.clone(), s.clone());
    let mut options: Vec<(Option<String>, SharedString)> = vec![(None, "A level".into())];
    options.extend(
        s.markers
            .iter()
            .filter(|m| m.db < flat)
            .map(|m| (Some(m.id.clone()), format!("Marker: {}", m.name).into())),
    );
    let full_at = {
        let id = id.clone();
        pick(
            format!("dreepy-full-{id}"),
            marker.clone(),
            options,
            move |to: &Option<String>, cx| {
                let Some(v) = state::view() else {
                    return;
                };
                let s = v.settings;
                let Some(g) = s.groups.iter().find(|g| g.id == id) else {
                    return;
                };
                let flat = flat_at_db(s.clone());
                let now = flat - full_at_db(g.clone(), s.clone());
                let at = to
                    .as_ref()
                    .and_then(|m| s.markers.iter().find(|x| &x.id == m))
                    .map(|m| m.db);
                let to = to.clone();
                change(cx, &id, |g| {
                    g.full_at_db = flat - at.unwrap_or(now);
                    g.full_at_level_db = to.is_none().then(|| round_to(now, 2));
                    g.full_at_marker = to;
                });
            },
        )
        .full_width()
    };
    body = body.child(row("Full at", full_at));
    if marker.is_none() {
        let id = id.clone();
        let (lo, _) = level_range(s);
        let settings = s.clone();
        let show = move |db: f64| format!("{db:.1} dB · {}", level_text(db, &settings));
        body = body.child(row(
            "Full below",
            slider(
                format!("dreepy-full-level-{id}"),
                level,
                (lo.min(level.floor()), (flat - 1.0).max(level)),
                1,
                show,
                move |to, cx| {
                    change(cx, &id, |g| {
                        g.full_at_marker = None;
                        g.full_at_level_db = Some(to);
                        g.full_at_db = flat - to;
                    })
                },
            ),
        ));
    }

    // the curve and its own values, the exponent first
    let kind = {
        let id = id.clone();
        pick(
            format!("dreepy-curve-{id}"),
            g.curve,
            curves
                .iter()
                .map(|c| (c.kind, SharedString::from(c.label.clone()))),
            move |to, cx| {
                let to = *to;
                change(cx, &id, |g| g.curve = to);
            },
        )
        .full_width()
    };
    body = body.child(row("Curve", kind));
    if let Some(info) = curves.iter().find(|c| c.kind == g.curve) {
        let mut params: Vec<&ParamSpec> = info.params.iter().collect();
        params.sort_by_key(|p| p.key != "exponent");
        for p in params {
            body = body.child(row(p.label.clone(), param(g, p)));
        }
    }
    if g.curve == CurveKind::Lut {
        let n = g
            .params
            .as_ref()
            .and_then(|p| p.lut.as_ref())
            .map_or(0, Vec::len);
        body = body.child(hint(if n > 0 {
            format!("Table of {n} points from Set by ear")
        } else {
            "No table yet. Make one with Set by ear.".into()
        }));
    }

    let filters: Vec<AnyElement> = g
        .filters
        .iter()
        .enumerate()
        .map(|(i, f)| {
            let id = id.clone();
            filter_rows(
                format!("dreepy-{id}-{i}"),
                i,
                f,
                (g.filters.len() > 1).then_some(()),
                move |cx, edit_filter| {
                    change(cx, &id, |g| edit_filter(&mut g.filters, i));
                },
            )
            .into_any_element()
        })
        .collect();
    body = body.children(filters);
    if g.filters.len() < MAX_FILTERS {
        let id = id.clone();
        body = body.child(line().child(btn(
            SharedString::from(format!("dreepy-add-filter-{id}")),
            "Add filter",
            move |_, cx| change(cx, &id, |g| g.filters.push(new_filter())),
        )));
    }
    body
}

fn param(g: &VolumeGroup, p: &ParamSpec) -> AnyElement {
    let value = match &g.params {
        _ if p.key == "exponent" => g.power,
        params => params
            .as_ref()
            .and_then(|x| param_field(&mut x.clone(), &p.key).and_then(|f| *f))
            .unwrap_or(p.def),
    };
    let (id, key) = (g.id.clone(), p.key.clone());
    let set = move |to: f64, cx: &mut App| {
        change(cx, &id, |g| {
            if key == "exponent" {
                g.power = to;
            } else {
                let mut params = g.params.clone().unwrap_or_default();
                if let Some(field) = param_field(&mut params, &key) {
                    *field = Some(to);
                }
                g.params = Some(params);
            }
        });
    };
    let name = format!("dreepy-param-{}-{}", g.id, p.key);
    let decimals = if p.step >= 1.0 {
        0
    } else if p.step >= 0.1 {
        1
    } else {
        2
    };
    let show = move |v: f64| format!("{v:.*}", decimals as usize);
    if p.max > 1.0 && p.min > 0.0 && p.max / p.min >= 10.0 {
        log_slider(name, value, (p.min, p.max), decimals, show, set).into_any_element()
    } else {
        slider(name, value, (p.min, p.max), decimals, show, set).into_any_element()
    }
}

fn param_field<'a>(params: &'a mut CurveParams, key: &str) -> Option<&'a mut Option<f64>> {
    Some(match key {
        "exponent" => &mut params.exponent,
        "offset" => &mut params.offset,
        "out_offset" => &mut params.out_offset,
        "decay" => &mut params.decay,
        "center" => &mut params.center,
        "gamma" => &mut params.gamma,
        "smooth" => &mut params.smooth,
        "threshold" => &mut params.threshold,
        _ => return None,
    })
}

type FilterEdit = Box<dyn FnOnce(&mut Vec<Filter>, usize)>;

/// One filter: on, type and remove, then frequency, Q and gain. `apply` runs a change on the list the filter is in;
/// `removable` is None for the last filter of a group.
pub fn filter_rows(
    id: String,
    index: usize,
    f: &Filter,
    removable: Option<()>,
    apply: impl Fn(&mut App, FilterEdit) + Clone + 'static,
) -> impl IntoElement {
    let set = {
        let apply = apply.clone();
        move |cx: &mut App, change: Box<dyn FnOnce(&mut Filter)>| {
            apply(
                cx,
                Box::new(move |list, i| {
                    if let Some(f) = list.get_mut(i) {
                        change(f);
                    }
                }),
            );
        }
    };
    let on = {
        let set = set.clone();
        check(
            format!("{id}-on"),
            format!("Filter {}", index + 1),
            f.enabled,
            move |on, cx| set(cx, Box::new(move |f| f.enabled = on)),
        )
    };
    let kind = {
        let set = set.clone();
        pick(
            format!("{id}-type"),
            f.kind,
            [
                (None, "Peaking".into()),
                (Some(FilterType::Lsq), "Low shelf".into()),
                (Some(FilterType::Hsq), "High shelf".into()),
            ],
            move |to, cx| {
                let to = *to;
                set(cx, Box::new(move |f| f.kind = to));
            },
        )
    };
    let cell = |name: &'static str, control: AnyElement| {
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w(px(200.0))
            .child(hint(name))
            .child(control)
    };
    let freq = {
        let set = set.clone();
        log_slider(
            format!("{id}-freq"),
            f.freq,
            (10.0, 22000.0),
            0,
            hz,
            move |to, cx| set(cx, Box::new(move |f| f.freq = to)),
        )
    };
    let q = {
        let set = set.clone();
        log_slider(
            format!("{id}-q"),
            f.q,
            (0.1, 20.0),
            2,
            |v| format!("{v:.2}"),
            move |to, cx| set(cx, Box::new(move |f| f.q = to)),
        )
    };
    let gain = {
        let set = set.clone();
        slider(
            format!("{id}-gain"),
            f.gain_db,
            (-MAX_GAIN, MAX_GAIN),
            1,
            signed_db,
            move |to, cx| set(cx, Box::new(move |f| f.gain_db = to)),
        )
    };
    column()
        .pt(px(8.0))
        .gap(px(6.0))
        .border_t_1()
        .border_color(rgba(LINE))
        .child(line().child(div().flex_1().child(on)).child(kind).when(
            removable.is_some(),
            |this| {
                this.child(trash(
                    SharedString::from(format!("{id}-remove")),
                    move |_, cx| {
                        apply(
                            cx,
                            Box::new(|list, i| {
                                if i < list.len() {
                                    list.remove(i);
                                }
                            }),
                        );
                    },
                ))
            },
        ))
        .child(
            line()
                .items_start()
                .gap(px(14.0))
                .child(cell("Frequency", freq.short().into_any_element()))
                .child(cell("Q", q.short().into_any_element()))
                .child(cell("Gain", gain.short().into_any_element())),
        )
}
