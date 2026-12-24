//! ITU-R BS.1770 K-weighting at any sample rate: the analog prototypes of the two stages (pre-filter shelf and RLB high
//! pass) brought to the given rate with the bilinear transform, as libebur128 does. At 48 kHz this gives the standard's
//! table values.

use std::f64::consts::PI;

use super::biquad::Coefs;

/// Stage 1: high shelf, about +4 dB above 1.5 kHz (the head's acoustic effect).
fn pre_filter(sample_rate: f64) -> Coefs {
    let (f0, g, q) = (1681.974450955533, 3.999843853973347, 0.7071752369554196);
    let k = ((PI * f0) / sample_rate).tan();
    let vh = 10f64.powf(g / 20.0);
    let vb = vh.powf(0.4996667741545416);
    let a0 = 1.0 + k / q + k * k;
    Coefs {
        b0: (vh + (vb * k) / q + k * k) / a0,
        b1: (2.0 * (k * k - vh)) / a0,
        b2: (vh - (vb * k) / q + k * k) / a0,
        a1: (2.0 * (k * k - 1.0)) / a0,
        a2: (1.0 - k / q + k * k) / a0,
    }
}

/// Stage 2: RLB high pass at about 38 Hz.
fn rlb_high_pass(sample_rate: f64) -> Coefs {
    let (f0, q) = (38.13547087602444, 0.5003270373238773);
    let k = ((PI * f0) / sample_rate).tan();
    let a0 = 1.0 + k / q + k * k;
    Coefs { b0: 1.0, b1: -2.0, b2: 1.0, a1: (2.0 * (k * k - 1.0)) / a0, a2: (1.0 - k / q + k * k) / a0 }
}

/// The two K-weighting stages, in the order they run.
pub(super) fn k_weighting(sample_rate: f64) -> [Coefs; 2] {
    [pre_filter(sample_rate), rlb_high_pass(sample_rate)]
}

/// BS.1770 channel weights in the order decoders give the channels: 1 for each, but the LFE is left out and the side
/// surrounds count 1.41 (4.0, 5.0, 5.1 and 7.1; other layouts are not known, so every channel counts 1).
pub(super) fn channel_weights(channels: usize) -> Vec<f64> {
    const S: f64 = 1.41;
    match channels {
        4 => vec![1.0, 1.0, S, S],
        5 => vec![1.0, 1.0, 1.0, S, S],
        6 => vec![1.0, 1.0, 1.0, 0.0, S, S],
        8 => vec![1.0, 1.0, 1.0, 0.0, 1.0, 1.0, S, S],
        n => vec![1.0; n],
    }
}
