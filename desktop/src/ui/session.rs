//! What the page keeps while it is not shown: the sub page, open cards, the Set by ear draft and the things that can be
//! undone.

use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};

use dreepy_core::{CurveKind, MagicResult};
use gpui::{App, Global, SharedString, Window};

use super::{
    compare::Compare,
    logic::{Draft, History, Undo},
};

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub enum Tab {
    #[default]
    Sound,
    Gear,
    Equalizer,
    Room,
    Ear,
    Tools,
    Sync,
    Head,
    Phone,
    View,
    Wishlist,
}

type Run = Rc<dyn Fn(&mut Window, &mut App)>;

/// A question before something is thrown away.
#[derive(Clone)]
pub struct Confirm {
    pub title: SharedString,
    pub body: SharedString,
    pub yes: SharedString,
    pub run: Run,
}

/// The preview on the Sound page.
#[derive(Default)]
pub struct Preview {
    /// Frequencies instead of the plot by volume.
    pub response: bool,
    /// The preview follows the volume, and its slider changes it.
    pub follow: bool,
    /// Where the slider was put, until the volume moves.
    pub slider: Option<f64>,
    /// The playing level the slider was last seen at.
    pub at: Option<f64>,
    /// The Set by ear result drawn as rings.
    pub ear_id: Option<String>,
    pub fit_kind: CurveKind,
    pub hide_fit: bool,
}

/// The gains a group's "Boost" slider wrote and each filter's share of the strongest, so that moving to 0 loses nothing.
#[derive(Clone)]
pub struct Shares {
    pub wrote: Vec<f64>,
    pub of: Vec<f64>,
    pub sign: f64,
}

#[derive(Default)]
pub struct Ear {
    pub draft: Option<Draft>,
    /// Set by comparing versions instead of plotting dots.
    pub comparing: bool,
    pub compare: Compare,
    /// The flow is open: its sliders are heard.
    pub active: bool,
    /// The volume slider when the flow was opened; it is never left louder.
    pub start_volume: Option<f64>,
    /// "No boost" is held.
    pub bare: bool,
    pub kind: CurveKind,
    /// The markers step instead of the map.
    pub marking: bool,
    /// The frequency response instead of the volume change.
    pub response: bool,
    /// The volume slider before "Turn up to", to go back to.
    pub back: Option<f64>,
    /// The saved result shown.
    pub shown: Option<String>,
    pub renaming: bool,
    /// The curve's values are open on the result.
    pub details: bool,
    /// The groups' filters are open in the flow.
    pub filters: bool,
    /// The id of the result last put in use, for its Undo.
    pub undo: Option<(String, Undo)>,
}

pub struct MagicRun {
    pub undo: Undo,
    pub result: MagicResult,
}

#[derive(Default)]
pub struct Session {
    pub tab: Tab,
    pub open_groups: HashSet<String>,
    pub shares: HashMap<String, Shares>,
    /// The profile being renamed.
    pub renaming: Option<String>,
    pub confirm: Option<Confirm>,
    pub ear: Ear,
    /// The Equalizer page's undo and redo.
    pub history: History,
    pub preview: Preview,
    /// The marker being measured, and the volume slider as it was.
    pub measuring: Option<(String, f64)>,
    /// Markers are edited in dB, not %.
    pub markers_in_db: bool,
    pub magic: Option<MagicRun>,
    /// The finder's numbers as typed: "sens", "mw", "ohm", "vrms", "max".
    pub magic_fields: HashMap<&'static str, f64>,
    /// 0: dB/Vrms, 1: dB/mW, 2: max dB.
    pub magic_how: usize,
    /// Why the Magic value finder gave nothing.
    pub magic_error: Option<&'static str>,
    /// What the last import or export said.
    pub message: Option<SharedString>,
    /// Counts boost ramps: a newer change ends an older one.
    pub ramp: usize,
}

impl Global for Session {}

pub fn session(cx: &mut App) -> &mut Session {
    cx.default_global::<Session>()
}
