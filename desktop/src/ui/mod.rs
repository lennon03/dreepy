//! Dreepy's page in upstream's settings window, built from upstream's components. One sidebar entry; the sub pages are
//! picked with a segmented control.

mod boost_chart;
mod compare;
#[cfg(feature = "online")]
mod download;
mod ear;
mod eq_controls;
mod eq_graph;
mod equalizer;
mod gear;
mod groups;
mod head;
mod level_scale;
mod level_slider;
mod logic;
mod markers;
mod page;
mod phone;
mod preview;
pub(super) mod room;
mod session;
mod sidebar_graph;
mod sound;
mod sync;
mod view;
mod tools;
mod track;
mod widgets;
mod wishlist;

pub use page::DreepySettings;
pub use sidebar_graph::sidebar_graph;

/// Dreepy's page shows its Equalizer tab, for Hummingbird's "Open Equalizer" while Dreepy is on.
pub fn show_equalizer(cx: &mut gpui::App) {
    session::session(cx).tab = session::Tab::Equalizer;
    cx.refresh_windows();
}
