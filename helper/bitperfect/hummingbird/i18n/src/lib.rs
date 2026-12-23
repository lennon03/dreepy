#![no_std]

/// Upstream calls `tr!("KEY", "English text", ...)`. There are no translations here.
#[macro_export]
macro_rules! tr {
    ($key:expr, $english:expr $(, $($rest:tt)*)?) => {
        $english
    };
}
