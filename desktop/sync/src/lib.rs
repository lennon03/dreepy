//! Dreepy's library sync, the computer's side. The phone runs a small server that only moves bytes
//! (`android/.../sync/SyncServer.java`); what gets copied is decided and done here.
//!
//! `paths` and `plan` are pure: no files, no network.

pub mod client;
pub mod encode;
pub mod files;
pub mod paths;
pub mod plan;
pub mod probe;
pub mod run;
