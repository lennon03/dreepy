// Volume boost curve shapes and their fit to Set by ear points. Pure, no DOM.
//
// Every shape maps u (0 at flat, 1 at "Full at") to a factor of the group's max gain, with f(1) = 1, so the max gain
// stays the boost at Full at. Beyond Power / Steady / Fast start, the shapes follow the acceleration styles described
// in RawAccel's guide (https://github.com/RawAccelOfficial/rawaccel/blob/master/doc/Guide.md: Linear, Classic, Power with
// an output offset, Natural, Synchronous, Jump, Look up table). They are written here from those descriptions, not from
// RawAccel's code, and adapted to this domain: input = how far below flat (as u), output = boost (dB).
// RawAccel's input "cap" is Full at (u is clamped to 1 there) and its scale is the max gain.
import type { CurveKind, CurveParams } from "./types";

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const fin = (x: unknown, fallback: number): number => (typeof x === "number" && Number.isFinite(x) ? x : fallback);

export type ParamKey = Exclude<keyof CurveParams, "lut">;
export interface ParamSpec { key: ParamKey; label: string; min: number; max: number; step: number; def: number; title: string }
export const PARAMS: Record<ParamKey, ParamSpec> = {
  exponent: { key: "exponent", label: "Power", min: 0.2, max: 4, step: 0.01, def: 1, title: "Exponent: above 1 starts slowly, below 1 starts fast" },
  offset: { key: "offset", label: "Offset", min: 0, max: 0.9, step: 0.01, def: 0, title: "Share of the way to the full boost (0..0.9) before any boost" },
  outOffset: { key: "outOffset", label: "Start", min: 0, max: 0.9, step: 0.01, def: 0, title: "Share of the max gain the curve starts from, at flat and above (0..0.9)" },
  decay: { key: "decay", label: "Decay", min: 0.1, max: 20, step: 0.1, def: 3, title: "How fast it nears the max gain" },
  center: { key: "center", label: "Center", min: 0.05, max: 0.95, step: 0.01, def: 0.5, title: "Share of the way to the full boost where the change is fastest" },
  gamma: { key: "gamma", label: "Gamma", min: 0.5, max: 30, step: 0.1, def: 6, title: "How fast the change happens around the center" },
  smooth: { key: "smooth", label: "Smooth", min: 0, max: 1, step: 0.01, def: 0.5, title: "0 = sharp corners, 0.5 = tanh-like, 1 = softer" },
  threshold: { key: "threshold", label: "At", min: 0.05, max: 0.95, step: 0.01, def: 0.5, title: "Share of the way to the full boost where it jumps" },
};
const P = PARAMS;

export interface BoostCurveInfo { kind: CurveKind; label: string; params: ParamSpec[]; fit: ParamKey[] }
/** The curve types, in menu order. `params` can be typed in; `fit` are the ones a fit chooses (the others keep their value). */
export const BOOST_CURVES: BoostCurveInfo[] = [
  { kind: "power", label: "Power", params: [P.exponent, P.outOffset], fit: ["exponent", "outOffset"] },
  { kind: "steady", label: "Steady", params: [], fit: [] },
  { kind: "fast", label: "Fast start", params: [], fit: [] },
  { kind: "linear", label: "Linear", params: [P.offset], fit: ["offset"] },
  { kind: "classic", label: "Classic", params: [P.offset, P.exponent], fit: ["offset", "exponent"] },
  { kind: "natural", label: "Natural", params: [P.offset, P.decay], fit: ["offset", "decay"] },
  { kind: "synchronous", label: "Synchronous", params: [P.center, P.gamma, P.smooth], fit: ["center", "gamma"] },
  { kind: "jump", label: "Jump", params: [P.threshold, P.smooth], fit: ["threshold"] },
  { kind: "lut", label: "Look up table", params: [], fit: [] },
];
export const CURVE_KINDS: CurveKind[] = BOOST_CURVES.map((c) => c.kind);
export const curveInfo = (kind: CurveKind): BoostCurveInfo => BOOST_CURVES.find((c) => c.kind === kind) ?? BOOST_CURVES[0]!;
export const paramValue = (p: CurveParams, k: ParamKey) => clamp(fin(p[k], P[k].def), P[k].min, P[k].max);
const val = paramValue;

/** s-curve from -1 to 1: a hard clamp at smooth 0, x / (1 + |x|^n)^(1/n) with n = 1 / smooth otherwise. */
function sigmoid(x: number, smooth: number): number {
  if (smooth < 0.01) return clamp(x, -1, 1);
  const n = 1 / smooth;
  return x / Math.pow(1 + Math.pow(Math.abs(x), n), 1 / n);
}
/** Scales a rising shape so that f(0) = 0 and f(1) = 1. */
const norm = (f: (u: number) => number, u: number) => { const a = f(0), b = f(1); return b - a > 1e-12 ? (f(u) - a) / (b - a) : u >= 1 ? 1 : 0; };

/** Shape of the boost against u (clamped to 0..1): a factor of the max gain, 1 at u = 1. */
export function shape(kind: CurveKind, params: CurveParams, u: number): number {
  const x = clamp(fin(u, 0), 0, 1);
  const off = val(params, "offset"), past = Math.max(0, x - off) / (1 - off);
  switch (kind) {
    case "steady": return x;
    case "fast": return (1 - Math.exp(-3 * x)) / (1 - Math.exp(-3));
    case "linear": return past;
    case "classic": return past === 0 ? 0 : Math.pow(past, val(params, "exponent"));
    case "natural": { const k = val(params, "decay"); return (1 - Math.exp(-k * past)) / (1 - Math.exp(-k)); }
    case "synchronous": {
      // RawAccel's synchronous curve is symmetric in log speed around the synchronous speed; dB already is a log scale.
      const c = val(params, "center"), g = val(params, "gamma"), sm = val(params, "smooth");
      return norm((v) => sigmoid(g * (v - c), sm), x);
    }
    case "jump": {
      const t = val(params, "threshold"), sm = val(params, "smooth");
      if (sm < 0.01) return x >= t ? 1 : 0;
      return norm((v) => 1 / (1 + Math.exp(-(v - t) / (0.08 * sm))), x);
    }
    case "lut": return lutAt(params.lut, x);
    default: { // power: o + (1 - o) u^p
      const o = val(params, "outOffset");
      return x === 0 ? o : o + (1 - o) * Math.pow(x, val(params, "exponent"));
    }
  }
}

/** Straight lines between the table's [u, factor] points, held flat after the last; from (0, 0) when no point is at 0. Empty = steady. */
function lutAt(lut: [number, number][] | undefined, u: number): number {
  const pts = (lut ?? []).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).toSorted((a, b) => a[0] - b[0]);
  if (!pts.length) return u;
  if (pts[0]![0] > 0) pts.unshift([0, 0]);
  if (u <= pts[0]![0]) return pts[0]![1];
  const i = pts.findIndex((p) => p[0] >= u);
  if (i < 0) return pts.at(-1)![1];
  const a = pts[i - 1]!, b = pts[i]!;
  return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
}

// A few dots say little about how sharply a curve turns: with fewer than MANY levels below flat, `gentle` keeps these values inside
// limits, so two equal dots do not give a step at flat.
const GENTLE: Partial<Record<ParamKey, [number, number]>> = { exponent: [0.4, 3], decay: [0.1, 6], gamma: [0.5, 12] };
const MANY = 4;
/** Exponents a boost usually has: free inside, and outside `gentle` asks for that many dB^2 per octave^2, shared by the dots. */
const USUAL: [number, number] = [0.8, 2], USUAL_PULL = 1;

export interface ShapeFit { gain: number; params: CurveParams; sse: number }
/**
 * Least squares fit of gain * shape(kind, params, u) to boosts b, in dB (the domain you hear). For given params the best
 * gain is closed form, sum(f b) / sum(f^2), clamped to +-maxGain. The `fit` params are searched on a grid, then refined by
 * a pattern search inside their bounds. With fewer points than unknowns, a tiny pull towards the defaults picks one answer
 * (not for the exponent). `gentle` (dots set by ear): see GENTLE and USUAL. Look up table: the points themselves, scaled by the
 * largest boost. null without points.
 */
export function fitShape(kind: CurveKind, pts: { u: number; b: number }[], maxGain = 20, gentle = false): ShapeFit | null {
  if (!pts.length) return null;
  if (kind === "lut") {
    const big = pts.reduce((m, p) => (Math.abs(p.b) > Math.abs(m) ? p.b : m), 0);
    const gain = clamp(big, -maxGain, maxGain);
    const lut = pts.map((p) => [+clamp(p.u, 0, 1).toFixed(4), gain === 0 ? 0 : +clamp(p.b / gain, -1, 1).toFixed(4)] as [number, number]).toSorted((a, b) => a[0] - b[0]);
    const params = { lut }, sse = pts.reduce((a, p) => a + (gain * shape("lut", params, p.u) - p.b) ** 2, 0);
    return { gain, params, sse };
  }
  // the output offset only moves when a point at or above flat asks for a boost there; otherwise flat stays at 0
  const keys = curveInfo(kind).fit.filter((k) => k !== "outOffset" || pts.some((p) => p.u <= 0 && Math.abs(p.b) >= 0.05));
  const below = pts.filter((p) => p.u > 0).length;
  const lim = (k: ParamKey): [number, number] => (gentle && below < MANY && GENTLE[k]) || [P[k].min, P[k].max];
  const odd = (q: CurveParams) => {
    if (!gentle || !keys.includes("exponent")) return 0;
    const e = val(q, "exponent"), off = Math.max(0, Math.log2(USUAL[0] / e), Math.log2(e / USUAL[1]));
    return (USUAL_PULL / below) * off * off;
  };
  const scale = pts.reduce((a, p) => a + p.b * p.b, 0) / pts.length + 1e-6;
  const evalAt = (q: CurveParams) => {
    const f = pts.map((p) => shape(kind, q, p.u));
    const den = f.reduce((a, x) => a + x * x, 0);
    const gain = den > 1e-12 ? clamp(f.reduce((a, x, i) => a + x * pts[i]!.b, 0) / den, -maxGain, maxGain) : 0;
    const sse = f.reduce((a, x, i) => a + (gain * x - pts[i]!.b) ** 2, 0);
    const pull = keys.reduce((a, k) => a + (k === "exponent" ? 0 : ((val(q, k) - P[k].def) / (P[k].max - P[k].min)) ** 2), 0);
    return { gain, sse, cost: sse + 1e-4 * scale * pull + odd(q) };
  };
  const start: CurveParams = {};
  for (const k of curveInfo(kind).fit) start[k] = P[k].def;
  let best = { ...evalAt(start), params: start };
  if (keys.length) {
    // grid: 40 steps for one param, 20 for two (the exponent on a log scale, so slow and fast curves get the same care)
    const n = keys.length === 1 ? 40 : 20;
    const at = (k: ParamKey, i: number) => { const [lo, hi] = lim(k); return k === "exponent" ? lo * Math.pow(hi / lo, i / n) : lo + ((hi - lo) * i) / n; };
    const walk = (d: number, q: CurveParams) => {
      if (d === keys.length) { const r = evalAt(q); if (r.cost < best.cost - 1e-12) best = { ...r, params: { ...q } }; return; }
      for (let i = 0; i <= n; i++) walk(d + 1, { ...q, [keys[d]!]: at(keys[d]!, i) });
    };
    walk(0, start);
    // pattern search: a step up and down on each param, halve the steps when nothing helps
    const step: Partial<Record<ParamKey, number>> = Object.fromEntries(keys.map((k) => [k, (lim(k)[1] - lim(k)[0]) / n]));
    for (let it = 0; it < 300 && keys.some((k) => step[k]! > 1e-6); it++) {
      let moved = false;
      for (const k of keys) for (const dir of [1, -1]) {
        const q = { ...best.params, [k]: clamp(val(best.params, k) + dir * step[k]!, ...lim(k)) };
        const r = evalAt(q);
        if (r.cost < best.cost - 1e-12) { best = { ...r, params: q }; moved = true; }
      }
      if (!moved) for (const k of keys) step[k]! /= 2;
    }
  }
  const out: CurveParams = { ...best.params };
  for (const k of keys) out[k] = +(Math.round(val(out, k) / P[k].step) * P[k].step).toFixed(4);
  const r = evalAt(out);
  return { gain: r.gain, params: out, sse: r.sse };
}

/**
 * The same curve with its end `k` times (k >= 1) as far below flat: the boost up to the old end stays as it was, and beyond it the
 * curve goes on instead of being held. null for shapes that do not go on by themselves (they level off, or are a table).
 */
export function extend(kind: CurveKind, params: CurveParams, k: number): { factor: number; params: CurveParams } | null {
  switch (kind) {
    case "steady": return { factor: k, params };
    case "power": {
      const o = val(params, "outOffset"), top = (1 - o) * Math.pow(k, val(params, "exponent"));
      return { factor: o + top, params: { ...params, outOffset: o / (o + top) } };
    }
    case "linear": case "classic": {
      const o = val(params, "offset");
      return { factor: Math.pow((k - o) / (1 - o), kind === "linear" ? 1 : val(params, "exponent")), params: { ...params, offset: o / k } };
    }
    default: return null;
  }
}

/** The level a next dot tells most about: the middle of the widest gap between `lo`, the dots and `hi`. null when no gap is wider than `min`. */
export function widestGap(dots: number[], lo: number, hi: number, min: number): number | null {
  const at = [lo, ...dots.filter((l) => l > lo && l < hi).toSorted((a, b) => a - b), hi];
  let best = 0;
  for (let i = 1; i < at.length; i++) if (at[i]! - at[i - 1]! > at[best + 1]! - at[best]!) best = i - 1;
  return at[best + 1]! - at[best]! > min ? (at[best]! + at[best + 1]!) / 2 : null;
}
