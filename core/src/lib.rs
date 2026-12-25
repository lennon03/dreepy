//! Dreepy's audio math and processing, shared by the desktop app (a path dependency) and Android (UniFFI and a C ABI).
//! See INTERFACE.md.

// `!(a > b)` is how NaN is treated as "no", and the manual clamps follow JavaScript's (no panic when lo > hi, NaN stays).
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::manual_clamp, clippy::needless_range_loop)]
#![cfg_attr(test, allow(clippy::approx_constant))] // filter Qs of 0.707 as other programs write them

pub mod api;
#[cfg(feature = "atmos")]
pub mod atmos;
pub mod capi;
pub mod convolution;
pub mod curves;
pub mod defaults;
pub mod dsp;
pub mod ear;
pub mod files;
pub mod head;
pub mod loudness;
pub mod magic;
pub mod math;
pub mod objects;
pub mod profiles;
pub mod settings;
pub mod spatial;
pub mod tagwrite;
pub mod taper;
pub mod types;
mod util;
pub mod view;

pub use api::*;
pub use objects::*;
pub use types::*;

uniffi::setup_scaffolding!();
