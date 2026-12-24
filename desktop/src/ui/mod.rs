//! Dreepy's page in upstream's settings window, built from upstream's components. One sidebar entry; the sub pages are
//! picked with a segmented control.

#[cfg(feature = "online")]
mod download;
mod ear;
mod eq_controls;
mod eq_graph;
mod equalizer;
mod gear;
mod logic;
mod page;
pub(super) mod room;
mod session;
mod sound;
mod tools;
mod widgets;

pub use page::DreepySettings;
