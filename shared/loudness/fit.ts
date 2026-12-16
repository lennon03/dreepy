// Fits parametric EQ bands to a target curve, e.g. the ISO 226 difference dG(f). The bands' frequencies, Qs and types
// are fixed; only the gains are found (least squares in dB over a log spaced grid, Gauss-Newton with a little damping,
// since a filter's dB response is close to, but not exactly, proportional to its gain).
import type { Filter } from "../types";
import { coefsDb, rbj } from "./biquad";
import type { TrebleGuardMode } from "./config";
import { ISO_FREQS, isoDifferentialDb, ISO_MAX_PHON, ISO_MIN_PHON, type Iso226Table } from "./iso226";

/** The rate the EQ fits are evaluated at; the bands are then played at the real rate (the difference is tiny below 12.5 kHz). */
const FIT_RATE = 48000;

export interface FitOptions {
  sampleRate?: number;
  minDb?: number; // per band gain limits
  maxDb?: number;
  iterations?: number;
}
export interface FitResult { filters: Filter[]; rmsDb: number; maxDb: number }

/** Sum of the bands' responses at each frequency, in dB. */
export function bandsDb(filters: Filter[], freqs: number[], sampleRate = FIT_RATE): number[] {
  const cs = filters.map((f) => rbj(f, sampleRate));
  return freqs.map((f) => cs.reduce((s, c) => s + coefsDb(c, f, sampleRate), 0));
}

/** Solves the small linear system A x = b (Gaussian elimination with pivoting). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    if (Math.abs(M[r][r]) < 1e-12) continue;
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Finds the gains of `bands` (their gainDb is the start) that bring their summed response closest to `target` at `freqs`. */
export function fitGains(bands: Filter[], freqs: number[], target: number[], opts: FitOptions = {}): FitResult {
  const sr = opts.sampleRate ?? FIT_RATE, lo = opts.minDb ?? -60, hi = opts.maxDb ?? 60;
  const n = bands.length, step = 0.05, damping = 1e-3;
  let g = bands.map((b) => b.gainDb);
  const withGains = (gs: number[]) => bands.map((b, i) => ({ ...b, gainDb: gs[i] }));
  const residual = (gs: number[]) => bandsDb(withGains(gs), freqs, sr).map((v, i) => target[i] - v);
  for (let it = 0; it < (opts.iterations ?? 12); it++) {
    const r = residual(g);
    // each band's own response, nudged, for the Jacobian (bands add up in dB, so the columns are independent)
    const J = bands.map((b, j) => {
      const at = (gain: number) => bandsDb([{ ...b, gainDb: gain }], freqs, sr);
      const a = at(g[j] + step), z = at(g[j]);
      return a.map((v, i) => (v - z[i]) / step);
    });
    const A = J.map((ji) => J.map((jk) => ji.reduce((s, v, m) => s + v * jk[m], 0)));
    const rhs = J.map((ji) => ji.reduce((s, v, m) => s + v * r[m], 0));
    A.forEach((row, i) => (row[i] += damping * (row[i] + 1)));
    const d = solve(A, rhs);
    g = g.map((v, i) => Math.min(hi, Math.max(lo, v + d[i])));
    if (d.every((v) => Math.abs(v) < 1e-3)) break;
  }
  const r = residual(g);
  return {
    filters: withGains(g.map((v) => Math.round(v * 100) / 100)),
    rmsDb: Math.sqrt(r.reduce((s, v) => s + v * v, 0) / Math.max(1, r.length)),
    maxDb: Math.max(...r.map(Math.abs)),
  };
}

export type IsoEqTopology = "musical-3band" | "iso-fitted-6band";

/**
 * The bands of each EQ topology (gains 0), from the specs. musical-3band: low shelf 70 Hz, a mud peak/dip at 200 Hz and
 * a high shelf at 9 kHz (moved up to 11 kHz, the "air" band, for treble guard air-shifted). iso-fitted-6band: low shelf
 * 45 Hz, peaks at 100 Hz, 250 Hz and 3.15 kHz, high shelf 10 kHz; its sixth band, the sub-sonic high pass, has no gain
 * and is not fitted.
 */
export function isoEqBands(topology: IsoEqTopology, trebleGuard: TrebleGuardMode = "raw-iso"): Filter[] {
  const air = trebleGuard === "air-shifted";
  if (topology === "musical-3band") {
    return [
      { type: "lsq", freq: 70, q: Math.SQRT1_2, gainDb: 0 },
      { freq: 200, q: 1, gainDb: 0 },
      { type: "hsq", freq: air ? 11000 : 9000, q: Math.SQRT1_2, gainDb: 0 },
    ];
  }
  return [
    { type: "lsq", freq: 45, q: Math.SQRT1_2, gainDb: 0 },
    { freq: 100, q: 0.9, gainDb: 0 },
    { freq: 250, q: 0.9, gainDb: 0 },
    { freq: 3150, q: 1.4, gainDb: 0 },
    { type: "hsq", freq: air ? 11000 : 10000, q: Math.SQRT1_2, gainDb: 0 },
  ];
}

/** Fits an EQ topology to a dG(f) given on ISO_FREQS. */
export function fitIsoEq(dG: number[], topology: IsoEqTopology, trebleGuard: TrebleGuardMode = "raw-iso"): FitResult {
  return fitGains(isoEqBands(topology, trebleGuard), ISO_FREQS, dG);
}

/** Fitted gains for every whole phon from 20 to 90 against one reference, for a live EQ that only looks up (the spec's 1-phon tables). */
export interface IsoEqTable { refPhon: number; bands: Filter[]; gains: number[][] }

export function isoEqTable(refPhon: number, topology: IsoEqTopology, trebleGuard: TrebleGuardMode = "raw-iso", table?: Iso226Table | null): IsoEqTable {
  const bands = isoEqBands(topology, trebleGuard), gains: number[][] = [];
  for (let p = ISO_MIN_PHON; p <= ISO_MAX_PHON; p++) {
    gains.push(fitGains(bands, ISO_FREQS, isoDifferentialDb(p, refPhon, ISO_FREQS, table)).filters.map((f) => f.gainDb));
  }
  return { refPhon, bands, gains };
}

/** The bands at any phon from a table, interpolated linearly between whole phons, scaled by `strength` (0..1.25). */
export function isoEqAt(t: IsoEqTable, phon: number, strength = 1): Filter[] {
  const x = Math.min(Math.max(phon, ISO_MIN_PHON), ISO_MAX_PHON) - ISO_MIN_PHON;
  const i = Math.min(Math.floor(x), t.gains.length - 2), u = x - i;
  return t.bands.map((b, k) => ({ ...b, gainDb: strength * (t.gains[i][k] + u * (t.gains[i + 1][k] - t.gains[i][k])) }));
}
