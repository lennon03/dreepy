//! Dreepy's audio math and processing, shared by the desktop app (a path dependency) and Android (UniFFI and a C ABI).
//! See INTERFACE.md.

pub mod api;
pub mod objects;
pub mod types;

pub use api::*;
pub use objects::*;
pub use types::*;

uniffi::setup_scaffolding!();
