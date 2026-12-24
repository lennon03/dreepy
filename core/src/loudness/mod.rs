//! Loudness: BS.1770 measuring, and the experimental adaptive ISO 226 loudness lab (scan-ahead analysis and playback).
//! Ported from `shared/loudness/*.ts` and `web/core/lab.ts`.

mod analyze;
mod biquad;
mod config;
mod fit;
mod integrated;
mod iso226;
mod isoweight;
mod kweight;
mod meter;
mod plan;
mod playback;
mod smooth;
mod truepeak;

#[cfg(test)]
mod tests;

pub use analyze::{Analyzer, PROFILE_VERSION};
pub use crate::defaults::default_lab;
pub use config::{active_lab, lab_clean};
pub use integrated::Meter;
pub use playback::LabPlayback;

/// A channel count the meters can work with.
fn channel_count(channels: u32) -> usize {
    channels.clamp(1, 32) as usize
}

/// Cuts interleaved PCM into planar pieces of at most `piece` frames and hands each to `use_piece`.
/// A trailing part of a frame is dropped.
fn planar_pieces(pcm: &[f32], planar: &mut [Vec<f32>], piece: usize, mut use_piece: impl FnMut(&[Vec<f32>], usize)) {
    let channels = planar.len();
    let whole = pcm.len() - pcm.len() % channels;
    for part in pcm[..whole].chunks(piece * channels) {
        let frames = part.len() / channels;
        for (c, out) in planar.iter_mut().enumerate() {
            out.clear();
            out.extend(part[c..].iter().step_by(channels));
        }
        use_piece(planar, frames);
    }
}
