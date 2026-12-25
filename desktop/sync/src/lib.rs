//! Dreepy's library sync, the computer's side. The phone runs a small server that only moves bytes
//! (`android/.../sync/SyncServer.java`); what gets copied is decided and done here.
//!
//! `paths`, `plan`, `matching` and `merge` are pure: no files, no network.
//! `link` is the lasting connection with a paired phone, apart from the library sync.

pub mod client;
pub mod encode;
pub mod files;
pub mod link;
pub mod matching;
pub mod merge;
pub mod paths;
pub mod plan;
pub mod probe;
pub mod run;
