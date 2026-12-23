// Biquad filters for the loudness core: design at any sample rate, magnitude response, and a per-sample runner.
// Pure, no DOM / Node: runs in the decode child process, the browser and an AudioWorklet.
import type { Filter } from "../types";

/** Biquad coefficients, normalized so a0 = 1. */
export interface Coefs { b0: number; b1: number; b2: number; a1: number; a2: number }

const clampFreq = (f: number, sampleRate: number) => Math.min(Math.max(f, 1), sampleRate * 0.45);

/** RBJ peaking or shelf with Q, the same formulas as filterResponseDb in shared/math.ts (so fitted bands play as fitted). */
export function rbj(filter: Filter, sampleRate: number): Coefs {
  const A = Math.pow(10, filter.gainDb / 40);
  const w0 = (2 * Math.PI * clampFreq(filter.freq, sampleRate)) / sampleRate;
  const alpha = Math.sin(w0) / (2 * Math.max(filter.q, 1e-3));
  const cw = Math.cos(w0);
  let b0 = 1 + alpha * A, b1 = -2 * cw, b2 = 1 - alpha * A;
  let a0 = 1 + alpha / A, a1 = -2 * cw, a2 = 1 - alpha / A;
  if (filter.type) {
    const k = filter.type === "lsq" ? 1 : -1; // a high shelf is the low shelf mirrored
    const two = 2 * Math.sqrt(A) * alpha, p = A + 1, m = A - 1;
    b0 = A * (p - k * m * cw + two); b1 = k * 2 * A * (m - k * p * cw); b2 = A * (p - k * m * cw - two);
    a0 = p + k * m * cw + two; a1 = -k * 2 * (m + k * p * cw); a2 = p + k * m * cw - two;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** 2nd order high or low pass (RBJ), Butterworth at the default Q. */
export function pass(kind: "hp" | "lp", freq: number, sampleRate: number, q = Math.SQRT1_2): Coefs {
  const w0 = (2 * Math.PI * clampFreq(freq, sampleRate)) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q), cw = Math.cos(w0), a0 = 1 + alpha;
  const b1 = kind === "hp" ? -(1 + cw) : 1 - cw, b0 = Math.abs(b1) / 2;
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}

/** Magnitude of a biquad at freq, in dB. */
export function coefsDb(c: Coefs, freq: number, sampleRate: number): number {
  const w = (2 * Math.PI * freq) / sampleRate;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2, ni = -(c.b1 * s1 + c.b2 * s2);
  const dr = 1 + c.a1 * c1 + c.a2 * c2, di = -(c.a1 * s1 + c.a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** Magnitude of a cascade at freq, in dB. */
export const cascadeDb = (cs: Coefs[], freq: number, sampleRate: number) => cs.reduce((s, c) => s + coefsDb(c, freq, sampleRate), 0);

const TINY = 1e-30;

/** Runs one biquad sample by sample (transposed direct form II, double precision state). */
export class Biquad {
  private z1 = 0;
  private z2 = 0;
  constructor(private c: Coefs) {}
  step(x: number): number {
    const c = this.c, y = c.b0 * x + this.z1;
    this.z1 = c.b1 * x - c.a1 * y + this.z2;
    this.z2 = c.b2 * x - c.a2 * y;
    // in silence the state decays into denormal numbers, which the CPU handles many times slower: end it at -600 dB
    if (this.z1 < TINY && this.z1 > -TINY) this.z1 = 0;
    if (this.z2 < TINY && this.z2 > -TINY) this.z2 = 0;
    return y;
  }
  /** The first n samples of buf, in place: step() for each, without its calls. */
  run(buf: Float64Array, n: number) {
    const { b0, b1, b2, a1, a2 } = this.c;
    let z1 = this.z1, z2 = this.z2;
    for (let i = 0; i < n; i++) {
      const x = buf[i]!, y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      if (z1 < TINY && z1 > -TINY) z1 = 0;
      if (z2 < TINY && z2 > -TINY) z2 = 0;
      buf[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
  }
  /** New coefficients keep the state (for slow parameter changes). */
  set(c: Coefs) { this.c = c; }
  reset() { this.z1 = this.z2 = 0; }
}

/** Runs a cascade of biquads. */
export class Cascade {
  private stages: Biquad[];
  constructor(cs: Coefs[]) { this.stages = cs.map((c) => new Biquad(c)); }
  step(x: number): number {
    for (let i = 0; i < this.stages.length; i++) x = this.stages[i].step(x);
    return x;
  }
  run(buf: Float64Array, n: number) { for (const s of this.stages) s.run(buf, n); }
  reset() { for (const s of this.stages) s.reset(); }
}
