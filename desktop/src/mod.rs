//! Dreepy inside Hummingbird. This folder is copied to `src/dreepy/` of the upstream checkout (`desktop/build.sh`); upstream
//! files reach it only through the one line hooks in `desktop/patches/`.
//!
//! The audio math and processing are all in `dreepy-core`. Here: which values go into it (`state`), measuring songs without
//! tags (`measure`), Atmos files (`atmos`), sync with the phone (`sync`, over the `dreepy-sync` crate), head
//! tracking with the phone (`head`), ReplayGain into the files (`tags`), the wishlist with its watched folder
//! (`wishlist`) and the settings page (`ui`).

mod atmos;
mod head;
mod library_mode;
mod link;
mod measure;
mod state;
mod sync;
mod tags;
#[cfg(test)]
mod tests;
pub mod ui;
mod wishlist;

use std::path::Path;

use cntp_i18n::I18nString;

use crate::{
    toasts::{Toast, emit_toast},
    media::{lookup_table::add_provider, metadata::Metadata},
    settings::replaygain::{ReplayGainAutoHint, ReplayGainMode, ReplayGainSettings},
};

/// Called once at startup, before upstream's media providers are added: the Atmos provider must be asked first.
pub fn init() {
    state::load(crate::paths::data_dir());
    link::load(&crate::paths::data_dir());
    wishlist::load(&crate::paths::data_dir());
    add_provider(Box::new(atmos::AtmosProvider));
}

/// The player is up: the link with the phone and the watched folder start.
pub fn ready(cx: &mut gpui::App) {
    wishlist::ready(cx);
    link::ready(cx);
}

/// Upstream's engine asks before it decodes more: kept short while the head is tracked.
pub fn hold_decode(queued: usize) -> bool {
    head::hold_decode(queued)
}

/// Upstream's engine asks before it moves audio to the device.
pub fn hold_device(in_device: usize, waiting: usize) -> bool {
    head::hold_device(in_device, waiting)
}

/// Upstream opened an output (`chosen`: the one picked in the settings, not the default).
pub fn output_opened(uid: String, name: String, chosen: bool) {
    library_mode::opened(library_mode::Opened { uid, name, chosen });
}

/// Upstream is about to start the output again.
pub fn look_at_output() {
    library_mode::check();
}

/// Library mode: may audio go to the output? Called on the audio thread too.
pub fn may_play() -> bool {
    library_mode::may_play()
}

/// Asked while a song plays: true when Library mode refuses the output. The player then pauses; the notice says why.
pub fn library_refuses() -> bool {
    let Some((name, why)) = library_mode::refused() else {
        return false;
    };
    let text = format!("Library mode: not playing to {name}, {why}. Connect headphones.");
    emit_toast(Toast::warning(I18nString::Owned(text.into())));
    true
}

/// The output stream was (re)made.
pub fn set_format(sample_rate: u32, channels: usize) {
    state::set_format(sample_rate, channels);
}

/// The channels of the source before upstream's mixer: a downmix needs headroom.
pub fn source_channels(channels: usize) {
    state::set_source_channels(channels);
}

/// The processing stage, after upstream's equalizer, at the device's rate and channel count.
pub fn process(planes: &mut [Vec<f64>], frames: usize) {
    state::process(planes, frames);
}

/// True when the stage alters samples (for upstream's bit-perfect status).
pub fn audible() -> bool {
    state::audible()
}

/// Upstream's volume control was set to `gain` (linear, already on its curve). Gives what the output stream should apply:
/// while Dreepy is on, it applies the volume itself (the boost follows it, and nothing clips before it).
pub fn volume(gain: f64) -> f64 {
    state::set_volume(gain)
}

/// The metadata of the song being decoded.
pub fn track(path: Option<&Path>, metadata: &Metadata) {
    state::set_track(path, metadata);
}

/// A file has opened. Upstream reports tags only when a file has some, so one without any is taken up here, or it would
/// play with the gain of the song before it.
pub fn opened(path: Option<&Path>) {
    state::set_opened(path);
}

/// While Dreepy is on it stands in for Hummingbird's equalizer and ReplayGain options: it evens out the volume and has an
/// equalizer of its own, so theirs are hidden and their equalizer does nothing. Their settings are kept.
pub fn takes_over() -> bool {
    state::enabled()
}

/// Upstream is about to apply `gain` as ReplayGain. Gives what it should apply: while Dreepy is on, the song's gain is part
/// of Dreepy's level math, so upstream applies none.
pub fn replaygain(gain: f64, settings: &ReplayGainSettings, hint: ReplayGainAutoHint) -> f64 {
    let album = match settings.mode {
        ReplayGainMode::Album => true,
        ReplayGainMode::Auto => hint == ReplayGainAutoHint::PreferAlbum,
        ReplayGainMode::Off | ReplayGainMode::Track => false,
    };
    state::set_prefer_album(album);
    if state::enabled() { 1.0 } else { gain }
}
