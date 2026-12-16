// ITU-R BS.1770 K-weighting at any sample rate: the analog prototypes of the two stages (pre-filter shelf and RLB high
// pass) brought to the given rate with the bilinear transform, as libebur128 does. At 48 kHz this gives the standard's
// table values; at other rates the same response, rather than the 48 kHz coefficients run at the wrong rate.
import { type Coefs } from "./biquad";

/** Stage 1: high shelf, about +4 dB above 1.5 kHz (the head's acoustic effect). */
function preFilter(sampleRate: number): Coefs {
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}

/** Stage 2: RLB high pass at about 38 Hz. */
function rlbHighPass(sampleRate: number): Coefs {
  const f0 = 38.13547087602444, Q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / sampleRate);
  const a0 = 1 + K / Q + K * K;
  return { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
}

/** The two K-weighting stages, in the order they run. */
export function kWeighting(sampleRate: number): Coefs[] {
  return [preFilter(sampleRate), rlbHighPass(sampleRate)];
}

/** BS.1770 channel weights: 1 for each channel, but for 5.1 (L R C LFE Ls Rs) the LFE is left out and the surrounds count 1.41. */
export function channelWeights(channels: number): number[] {
  if (channels === 6) return [1, 1, 1, 0, 1.41, 1.41];
  return Array.from({ length: channels }, () => 1);
}
