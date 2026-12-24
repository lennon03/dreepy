//! Small things that behave as the web version's JavaScript did, so ported numbers come out the same.

/// `Math.round`: halves go up. Adding 0 turns -0 into 0.
pub fn jround(x: f64) -> f64 {
    (x + 0.5).floor() + 0.0
}
/// Rounded to `1 / d` (d = 10: one decimal).
pub fn round_to(x: f64, d: f64) -> f64 {
    jround(x * d) / d
}
/// `x` when it is finite, else `fallback`.
pub fn num(x: f64, fallback: f64) -> f64 {
    if x.is_finite() { x } else { fallback }
}
/// `Math.min(hi, Math.max(lo, x))`: unlike `f64::clamp` it does not panic when lo > hi, and NaN stays NaN.
pub fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    let low = if x < lo { lo } else { x };
    if low > hi { hi } else { low }
}
