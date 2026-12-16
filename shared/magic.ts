// Magic value finder: volume group values that keep the bass and treble of a reference level when the volume goes down.
// Pure, no DOM. Method and assumptions: roadmap.txt, "Magic value finder".
//
// Equal-loudness compensation after ISO 226:2003. At a level L below the reference X, a tone at f needs
//   comp(f, L) = [Lp(f, L) - Lp(1 kHz, L)] - [Lp(f, X) - Lp(1 kHz, X)]
// more dB than the 1 kHz part to sound as loud, relative to it, as it did at X (Lp = the contour's SPL at f for that
// many phon). The level at the ear is taken as phon. The groups' filters (frequency, Q, type, their gains relative to
// each other) are kept; per level the group gains that come closest to comp (least squares in dB over 20 Hz to 12.5 kHz,
// log spaced) are found, and each group's Power curve (gain, exponent, Start) is fitted to those gains with fitShape.
import type { Filter, VolumeGroup } from "./types";
import { fitShape, shape } from "./boostcurves";
import { filterResponseDb, interpolateCurve, logFreqs } from "./math";

export const MAGIC_DEFAULT_DB = 75;
export const MAGIC_MIN_DB = 30, MAGIC_MAX_DB = 100;

// ISO 226:2003, Table 1: frequency, alpha_f, L_U, T_f
const ISO_F = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500];
const ISO_A = [.532, .506, .480, .455, .432, .409, .387, .367, .349, .330, .315, .301, .288, .276, .267, .259, .253, .250, .246, .244, .243, .243, .243, .242, .242, .245, .254, .271, .301];
const ISO_L = [-31.6, -27.2, -23, -19.1, -15.9, -13, -10.3, -8.1, -6.2, -4.5, -3.1, -2, -1.1, -.4, 0, .3, .5, 0, -2.7, -4.1, -1, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1];
const ISO_T = [78.5, 68.7, 59.5, 51.1, 44, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6, -5.4, -1.5, 6, 12.6, 13.9, 12.3];
/** The phon range the formula is given for (20 to 90; 5 to 12.5 kHz only to 80). Levels outside are clamped. */
export const ISO_MIN_PHON = 20, ISO_MAX_PHON = 90;
const K1 = ISO_F.indexOf(1000);

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** SPL (dB) of the ISO 226:2003 equal-loudness contour of `phon` at the table frequency with index i. */
function contourAt(i: number, phon: number): number {
  const p = clamp(phon, ISO_MIN_PHON, ISO_MAX_PHON), a = ISO_A[i]!, L = ISO_L[i]!, T = ISO_T[i]!;
  const af = 4.47e-3 * (Math.pow(10, 0.025 * p) - 1.15) + Math.pow(0.4 * Math.pow(10, (T + L) / 10 - 9), a);
  return (10 / a) * Math.log10(af) - L + 94;
}

/** ISO 226:2003 contour: the SPL at each of `freqs` that sounds as loud as `phon` dB at 1 kHz (log interpolated; held flat outside 20 Hz to 12.5 kHz). */
export function iso226(phon: number, freqs: number[]): number[] {
  return interpolateCurve(ISO_F.map((f, i) => [f, contourAt(i, phon)] as [number, number]), freqs);
}

/** dB to add at each of `freqs`, relative to 1 kHz, so listening at `levelDb` keeps the balance heard at `refDb`. 0 at and above the reference. */
export function loudnessCompDb(levelDb: number, refDb: number, freqs: number[]): number[] {
  if (!(levelDb < refDb)) return freqs.map(() => 0);
  const rel = (phon: number) => ISO_F.map((_, i) => contourAt(i, phon) - contourAt(K1, phon));
  const lo = rel(levelDb), hi = rel(refDb);
  return interpolateCurve(ISO_F.map((f, i) => [f, lo[i]! - hi[i]!] as [number, number]), freqs);
}

export interface MagicGroup {
  id: string;
  name: string;
  gainDb: number; // the group's largest filter at full boost; the others keep their share
  power: number; // Power curve exponent
  outOffset: number; // Power curve Start (a boost at flat and above); only above 0 when flat is below the reference
  fullAtDb: number; // dB below flat: the bottom of the range
  fullAtLevelDb: number; // the bottom of the range, as a level
  missDb: number; // the largest distance between the curve and the per-level best gain
  points: { levelDb: number; boost: number }[]; // the best gain at each level (what the curve is fitted to)
}
export interface MagicResult { refDb: number; flatDb: number; lowDb: number; groups: MagicGroup[]; rmsDb: number }

const SR = 48000;
const FREQS = logFreqs(96, 20, 12500);
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d + 0;

/** The group's filters at gain g of its largest one (the others in proportion; all at g when every gain is 0). */
function groupFilters(g: VolumeGroup, gain: number): Filter[] {
  const on = g.filters.filter((f) => f.enabled !== false);
  const big = on.reduce((m, f) => (Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
  return on.map((f) => ({ ...f, gainDb: big === 0 ? gain : (gain * f.gainDb) / big }));
}
const respAt = (g: VolumeGroup, gain: number) => FREQS.map((f) => groupFilters(g, gain).reduce((a, x) => a + filterResponseDb(x, f, SR), 0));

/** Solves A x = b (small, symmetric positive definite after the ridge) by Gaussian elimination with pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    const d = M[c]![c]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r]![c]! / d; for (let j = c; j <= n; j++) M[r]![j]! -= k * M[c]![j]!; }
  }
  return M.map((r, i) => (Math.abs(r[i]!) < 1e-12 ? 0 : r[n]! / r[i]!));
}

/** The gains of the groups that bring their summed response closest to `target` (dB at FREQS), least squares in dB. */
function bestGains(groups: VolumeGroup[], target: number[]): number[] {
  const n = groups.length;
  let gains = groups.map(() => 6);
  for (let it = 0; it < 6; it++) {
    // a filter's response in dB is close to proportional to its gain; the shape at the gain found so far makes it exact in a few steps
    const unit = groups.map((g, k) => { const at = Math.abs(gains[k]!) < 1 ? (gains[k]! < 0 ? -1 : 1) : gains[k]!; return respAt(g, at).map((r) => r / at); });
    const A = unit.map((a) => unit.map((b) => a.reduce((s, x, i) => s + x * b[i]!, 0)));
    const tr = A.reduce((s, r, i) => s + r[i]!, 0) / Math.max(1, n);
    for (let i = 0; i < n; i++) A[i]![i]! += 1e-6 * tr + 1e-9; // a tiny ridge: two groups on the same frequencies still get one answer
    const b = unit.map((a) => a.reduce((s, x, i) => s + x * target[i]!, 0));
    gains = solve(A, b).map((x) => clamp(x, -20, 20));
  }
  return gains;
}

/**
 * Fits the groups' Power curves so that, from `lowDb` up to flat, the boost keeps the bass and treble heard at `refDb`.
 * Only the groups that are on and have a filter that is on take part (the others are left out of the result).
 * Each fitted group is full at `lowDb`. null when the range is empty (lowDb not below flat) or no group can take part.
 * Deterministic: a fixed grid of frequencies and levels (1 dB apart), no randomness.
 */
export function findMagicValues(groups: VolumeGroup[], opts: { refDb: number; flatDb: number; lowDb: number }): MagicResult | null {
  const { refDb, flatDb, lowDb } = opts;
  if (![refDb, flatDb, lowDb].every(Number.isFinite) || !(lowDb < flatDb)) return null;
  const use = groups.filter((g) => g.enabled !== false && g.filters.some((f) => f.enabled !== false));
  if (!use.length) return null;
  const span = flatDb - lowDb;
  const levels: number[] = [];
  for (let i = 0; i <= Math.ceil(span); i++) levels.push(Math.max(lowDb, flatDb - i));
  const per = levels.map((L) => {
    const target = loudnessCompDb(L, refDb, FREQS);
    const gains = bestGains(use, target);
    const resp = use.map((g, k) => respAt(g, gains[k]!));
    const got = FREQS.map((_, i) => resp.reduce((a, r) => a + r[i]!, 0));
    return { L, gains, sse: got.reduce((a, x, i) => a + (x - target[i]!) ** 2, 0) };
  });
  const rmsDb = Math.sqrt(per.reduce((a, p) => a + p.sse, 0) / (per.length * FREQS.length));
  const out: MagicGroup[] = use.map((g, k) => {
    const points = per.map((p) => ({ levelDb: round(p.L, 2), boost: round(p.gains[k]!, 3) })).reverse(); // quietest first
    const pts = points.map((p) => ({ u: clamp((flatDb - p.levelDb) / span, 0, 1), b: p.boost }));
    const fit = fitShape("power", pts)!;
    const gainDb = round(fit.gain, 1), power = fit.params.exponent ?? 1, outOffset = fit.params.outOffset ?? 0;
    const params = { exponent: power, outOffset };
    const missDb = Math.max(...pts.map((p) => Math.abs(gainDb * shape("power", params, p.u) - p.b)));
    return { id: g.id, name: g.name, gainDb, power, outOffset, fullAtDb: round(span, 2), fullAtLevelDb: round(lowDb, 2), missDb: round(missDb, 2), points };
  });
  return { refDb, flatDb, lowDb, groups: out, rmsDb: round(rmsDb, 2) };
}

/**
 * Puts a result in the groups (by id; groups not in it are left alone): Power curve, its exponent and Start, Full at the
 * bottom of the range (as a level), and every filter scaled so the largest has the fitted gain (rounded to 0.1 dB, +-20).
 * Returns how many groups changed. Mutates `groups`; the caller forks the built-in profile (forkBuiltin) after it.
 */
export function applyMagic(groups: VolumeGroup[], r: MagicResult): number {
  let n = 0;
  for (const m of r.groups) {
    const g = groups.find((x) => x.id === m.id);
    if (!g) continue;
    const big = g.filters.filter((f) => f.enabled !== false).reduce((a, f) => (Math.abs(f.gainDb) > Math.abs(a) ? f.gainDb : a), 0);
    for (const f of g.filters) {
      if (big === 0 && f.enabled === false) continue;
      f.gainDb = clamp(round(big === 0 ? m.gainDb : (f.gainDb * m.gainDb) / big, 1), -20, 20) + 0;
    }
    g.curve = "power";
    g.power = m.power;
    const { outOffset: _, ...rest } = g.params ?? {};
    if (m.outOffset > 0) g.params = { ...rest, outOffset: m.outOffset };
    else if (Object.keys(rest).length) g.params = rest;
    else delete g.params;
    g.fullAtDb = m.fullAtDb;
    g.fullAtLevelDb = m.fullAtLevelDb;
    delete g.fullAtMarker;
    n++;
  }
  return n;
}
