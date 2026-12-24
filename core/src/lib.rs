//! Dreepy's audio math and processing, shared by the desktop app (a path dependency) and Android (UniFFI and a C ABI).
//! See INTERFACE.md.

pub mod api;
#[cfg(feature = "atmos")]
pub mod atmos;
pub mod convolution;
pub mod curves;
pub mod defaults;
pub mod dsp;
pub mod ear;
pub mod files;
pub mod magic;
pub mod math;
pub mod objects;
pub mod profiles;
pub mod settings;
pub mod spatial;
pub mod taper;
pub mod types;
mod util;

pub use api::*;
pub use objects::*;
pub use types::*;

uniffi::setup_scaffolding!();
