// ISO 226-weighted loudness (roadmap.txt, gate.txt idea 3): the blocks and gates of LUFS, but the signal weighted by
// the inverted equal-loudness contour at one listening level instead of K-weighting. Not a standard.
// The weighting is a fitted cascade of shelves and peaks (so it runs sample by sample like K-weighting), and its scale
// is shifted so pink noise reads the same as with K-weighting: an average song keeps about its LUFS value.
import type { Filter } from "../types";
import { cascadeDb, type Coefs, rbj } from "./biquad";
import { fitGains } from "./fit";
import { ISO_FREQS, type Iso226Table, relativeContour } from "./iso226";
import { kWeighting } from "./kweight";

export interface IsoWeighting {
  phon: number;
  coefs: Coefs[];
  /** Factor on the weighted mean square (the pink noise shift). */
  energyGain: number;
  /** How far the cascade is from the inverted contour (dB, over 20 Hz .. 12.5 kHz). */
  fitRmsDb: number;
}

/** The cascade's bands: shelves walk down the steep low end, peaks follow the ear's bumps and dips above 1 kHz. */
const WEIGHT_BANDS: Filter[] = [
  { type: "lsq", freq: 25, q: Math.SQRT1_2, gainDb: -10 },
  { type: "lsq", freq: 70, q: Math.SQRT1_2, gainDb: -10 },
  { type: "lsq", freq: 200, q: Math.SQRT1_2, gainDb: -5 },
  { type: "lsq", freq: 600, q: Math.SQRT1_2, gainDb: -1 },
  { freq: 1400, q: 2, gainDb: 0 },
  { freq: 3500, q: 1.2, gainDb: 3 },
  { freq: 9000, q: 1.6, gainDb: -5 },
  { type: "hsq", freq: 13000, q: Math.SQRT1_2, gainDb: 0 },
];

/** Mean of |H|^2 over log frequency 20 Hz .. 20 kHz (below Nyquist): the power pink noise gets through the cascade. */
function pinkPower(cs: Coefs[], sampleRate: number): number {
  const top = Math.min(20000, sampleRate * 0.45), n = 400;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.pow(10, cascadeDb(cs, 20 * Math.pow(top / 20, (i + 0.5) / n), sampleRate) / 10);
  return s / n;
}

/** The ISO 226 weighting at `phon` for a sample rate. Fitting takes a few ms; build it once per analysis. */
export function isoWeighting(phon: number, sampleRate: number, table?: Iso226Table | null): IsoWeighting {
  // the target: minus the contour (relative to 1 kHz), held flat above 12.5 kHz like the contour itself
  const freqs = [...ISO_FREQS, 14000, 16000, 18000].filter((f) => f < sampleRate * 0.45);
  const target = relativeContour(phon, freqs, table).map((v) => -v);
  const fit = fitGains(WEIGHT_BANDS, freqs, target, { sampleRate, iterations: 20 });
  const coefs = fit.filters.map((f) => rbj(f, sampleRate));
  const err = freqs.map((f, i) => cascadeDb(coefs, f, sampleRate) - target[i]).filter((_, i) => freqs[i] <= 12600);
  return {
    phon,
    coefs,
    energyGain: pinkPower(kWeighting(sampleRate), sampleRate) / pinkPower(coefs, sampleRate),
    fitRmsDb: Math.sqrt(err.reduce((s, v) => s + v * v, 0) / Math.max(1, err.length)),
  };
}
