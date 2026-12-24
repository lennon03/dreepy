//! Slider taper even in perceived loudness (`shared/taper.ts`): loudness doubles every 10 dB (the sone scale), so a slider
//! position maps to loudness relative to the top, not to dB. Half way = 10 dB below the top, a quarter = 20 dB below.

use crate::util::{clamp, jround};

fn rel(db: f64, max: f64) -> f64 {
    2f64.powf((db - max) / 10.0)
}

/// dB in [min, max] -> slider position 0..1.
pub fn db_to_pos(db: f64, min: f64, max: f64) -> f64 {
    let lo = rel(min, max);
    clamp((rel(clamp(db, min, max), max) - lo) / (1.0 - lo), 0.0, 1.0)
}

/// Slider position 0..1 -> dB in [min, max], rounded to `step` dB.
pub fn pos_to_db(pos: f64, min: f64, max: f64, step: f64) -> f64 {
    let lo = rel(min, max);
    let db = max + 10.0 * (lo + clamp(pos, 0.0, 1.0) * (1.0 - lo)).log2();
    clamp(jround(db / step) * step, min, max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends_half_way_is_minus_10_and_round_trips() {
        assert_eq!(pos_to_db(0.0, -60.0, 0.0, 0.5), -60.0);
        assert_eq!(pos_to_db(1.0, -60.0, 0.0, 0.5), 0.0);
        assert!((pos_to_db(0.5, -60.0, 0.0, 0.5) + 10.0).abs() <= 0.5);
        for db in [-60.0, -40.0, -20.0, -10.0, -3.0, 0.0] {
            assert!((pos_to_db(db_to_pos(db, -60.0, 0.0), -60.0, 0.0, 0.5) - db).abs() <= 0.5);
        }
    }
}
