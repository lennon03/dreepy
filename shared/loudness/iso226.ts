// Equal-loudness contours (ISO 226) for the adaptive loudness core, and the level-to-phon mapping.
//
// The contour is computed with the published Formula (1) of ISO 226:2023 from three values per frequency: the exponent
// alpha_f, the transfer function L_U and the hearing threshold T_f. The standard's Table 1 of those values is not
// shipped. Built in instead: our own smooth functions of log frequency for the three values (a few constants, tuned so
// the contours keep the usual shape; within about 1 dB of the 2003 contours at 20..90 phon, mostly within 0.5 dB).
// Users who own the standard can load its Table 1 as JSON (parseIso226Table), which switches to the exact contours.
import type { LoudnessConfig } from "./config";

/** Table 1 of ISO 226:2023 as the user supplies it: one entry per frequency. */
export interface Iso226Table { freqs: number[]; alpha: number[]; lu: number[]; tf: number[] }

export const ISO_MIN_PHON = 20, ISO_MAX_PHON = 90;
/** Above 5 kHz the standard covers only up to 80 phon. */
const ISO_MAX_PHON_HF = 80;

/** Third-octave frequencies 20 Hz .. 12.5 kHz (exact base-10 values), the range the contours are defined on. */
export const ISO_FREQS: number[] = Array.from({ length: 29 }, (_, i) => 1000 * Math.pow(10, (i - 17) / 10));

const bump = (x: number, a: number, c: number, w: number) => a * Math.exp(-(((x - c) / w) ** 2));

/** Our approximation of the three values at f (x = decades from 1 kHz). Exactly alpha 0.3, L_U 0, T_f 2.4 at 1 kHz. */
function approxParams(f: number): [alpha: number, lu: number, tf: number] {
  const x = Math.log10(f / 1000);
  // the exponent grows toward low frequencies (contours bunch up there) and a little toward 12.5 kHz
  const alpha = 0.3 + (x < 0 ? 0.3195 * Math.pow(-x / 1.7, 1.573) : 0.04838 * Math.pow(x / 1.1, 6.652));
  // outer and middle ear: a roll-off below about 550 Hz, a dip near 1.5 kHz, the ear canal peak near 3 kHz, a dip near 8.6 kHz
  const lu = -15.37 * Math.max(0, -0.2605 - x) ** 2 + bump(x, -4.132, 0.1733, 0.1072) + bump(x, 3.066, 0.498, 0.1531) + bump(x, -12.01, 0.9362, 0.1675);
  // threshold: a power law at low frequencies, the best hearing near 3.3 kHz, a steep rise at the top
  const th = (y: number) => 2.18 * Math.pow(10, -0.9268 * y) + bump(y, -18.55, 0.5182, 0.2485) + 0.0005672 * Math.pow(10, 4 * y);
  return [alpha, lu, 2.4 + th(x) - th(0)];
}

/** Formula (1) of ISO 226:2023: the SPL of a tone at the given values that is as loud as `phon` dB at 1 kHz. */
function formula(alpha: number, lu: number, tf: number, phon: number): number {
  const level = Math.pow(4e-10, 0.3 - alpha) * (Math.pow(10, 0.03 * phon) - Math.pow(10, 0.072));
  return (10 / alpha) * Math.log10(level + Math.pow(10, (alpha * (tf + lu)) / 10)) - lu;
}

/** The highest valid phon at f: 90 up to 4 kHz, 80 from 5 kHz, a straight line between. */
function maxPhonAt(f: number): number {
  if (f <= 4000) return ISO_MAX_PHON;
  if (f >= 5000) return ISO_MAX_PHON_HF;
  return ISO_MAX_PHON + ((ISO_MAX_PHON_HF - ISO_MAX_PHON) * (f - 4000)) / 1000;
}

/** The three values at f from a user table, interpolated in log frequency and held outside it. */
function tableParams(t: Iso226Table, f: number): [number, number, number] {
  const n = t.freqs.length;
  if (f <= t.freqs[0]) return [t.alpha[0], t.lu[0], t.tf[0]];
  if (f >= t.freqs[n - 1]) return [t.alpha[n - 1], t.lu[n - 1], t.tf[n - 1]];
  let i = 1;
  while (t.freqs[i] < f) i++;
  const u = Math.log(f / t.freqs[i - 1]) / Math.log(t.freqs[i] / t.freqs[i - 1]);
  const mix = (a: number[]) => a[i - 1] + u * (a[i] - a[i - 1]);
  return [mix(t.alpha), mix(t.lu), mix(t.tf)];
}

/**
 * The equal-loudness contour: SPL (dB) at each of `freqs` that sounds as loud as `phon` at 1 kHz. Phon is clamped to
 * the valid range at each frequency; frequencies outside 20 Hz .. 12.5 kHz are held at the edge.
 */
export function contourSpl(phon: number, freqs: number[], table?: Iso226Table | null): number[] {
  return freqs.map((f0) => {
    const f = Math.min(Math.max(f0, 20), 12500);
    const p = Math.min(Math.max(phon, ISO_MIN_PHON), maxPhonAt(f));
    const [a, lu, tf] = table ? tableParams(table, f) : approxParams(f);
    return formula(a, lu, tf, p);
  });
}

/** The contour relative to its 1 kHz value. */
export function relativeContour(phon: number, freqs: number[], table?: Iso226Table | null): number[] {
  const at1k = contourSpl(phon, [1000], table)[0];
  return contourSpl(phon, freqs, table).map((v) => v - at1k);
}

/**
 * dG(f): how many dB more than 1 kHz each frequency needs at `phonNow` to keep the balance heard at `phonRef`:
 *   dG(f) = [L(f, now) - L(1k, now)] - [L(f, ref) - L(1k, ref)]
 * Positive below the reference level (more bass and some treble), negative above it.
 */
export function isoDifferentialDb(phonNow: number, phonRef: number, freqs: number[] = ISO_FREQS, table?: Iso226Table | null): number[] {
  const now = relativeContour(phonNow, freqs, table), ref = relativeContour(phonRef, freqs, table);
  return now.map((v, i) => v - ref[i]);
}

/**
 * The listening level in phon from a measured loudness (the extension spec, "levelMode"): the reference loudness plays
 * at the reference phon, every dB of loudness or volume moves it a dB. digital-calibrated: referencePhon +
 * (lufs - referenceLufs) + listeningOffsetDb; extension-master-volume also adds extensionVolumeDb; dom-media-sync adds
 * the page's media volume (mediaVolumeDb). Clamped to 20..90 phon.
 */
export function levelToPhon(lufs: number, cfg: Pick<LoudnessConfig, "levelMode" | "referencePhon" | "referenceLufs" | "listeningOffsetDb" | "extensionVolumeDb">, mediaVolumeDb = 0): number {
  let phon = cfg.referencePhon + (lufs - cfg.referenceLufs) + cfg.listeningOffsetDb;
  if (cfg.levelMode === "extension-master-volume") phon += cfg.extensionVolumeDb;
  if (cfg.levelMode === "dom-media-sync") phon += mediaVolumeDb;
  return Math.min(Math.max(phon, ISO_MIN_PHON), ISO_MAX_PHON);
}

const KEYS: Record<keyof Iso226Table, string[]> = {
  freqs: ["freqs", "f", "frequency", "frequencies"],
  alpha: ["alpha", "alphaF", "alpha_f", "af"],
  lu: ["lu", "LU", "L_U", "Lu"],
  tf: ["tf", "Tf", "T_f", "TF"],
};

/**
 * Checks a parsed ISO 226:2023 Table 1 (JSON.parse of the user's file; no file IO here). Accepts columns
 * { freqs, alpha, lu, tf } (also f / alpha_f / L_U / T_f) or rows [[f, alpha_f, L_U, T_f], ...]. Throws on bad input.
 */
export function parseIso226Table(json: unknown): Iso226Table {
  let t: Iso226Table;
  if (Array.isArray(json)) {
    const rows = json as unknown[][];
    t = { freqs: rows.map((r) => r?.[0] as number), alpha: rows.map((r) => r?.[1] as number), lu: rows.map((r) => r?.[2] as number), tf: rows.map((r) => r?.[3] as number) };
  } else if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    const col = (k: keyof Iso226Table) => (KEYS[k].map((name) => o[name]).find(Array.isArray) ?? []) as number[];
    t = { freqs: col("freqs"), alpha: col("alpha"), lu: col("lu"), tf: col("tf") };
  } else throw new Error("ISO 226 table: expected an object or an array of rows");
  const n = t.freqs.length;
  if (n < 2) throw new Error("ISO 226 table: needs at least two frequencies");
  for (const k of ["alpha", "lu", "tf"] as const) if (t[k].length !== n) throw new Error(`ISO 226 table: ${k} needs ${n} values`);
  for (const k of Object.keys(KEYS) as (keyof Iso226Table)[]) {
    if (!t[k].every((v) => typeof v === "number" && Number.isFinite(v))) throw new Error(`ISO 226 table: ${k} has a value that is not a number`);
  }
  if (!t.freqs.every((f, i) => f > 0 && (i === 0 || f > t.freqs[i - 1]))) throw new Error("ISO 226 table: frequencies must rise");
  if (!t.alpha.every((a) => a > 0 && a < 1)) throw new Error("ISO 226 table: alpha_f must be between 0 and 1");
  return { freqs: [...t.freqs], alpha: [...t.alpha], lu: [...t.lu], tf: [...t.tf] };
}
