import { expect, test } from "bun:test";
import { BASS, Ear, EAR_STEP, EAR_WARM, INSTRUMENT, Judge, MIX, PAST, SHIMMER, SUB, VOCALS } from "./kinds";
import { AU_SAMPLES } from "./units";

const SR = 48000, TAU = 2 * Math.PI;
let seed = 1;
const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
/** A sound of `sec` seconds, scaled to a mean square of -32 dB, as access units. */
function make(sec: number, f: (t: number, i: number) => number): Float32Array {
  const x = new Float32Array(Math.round((sec * SR) / AU_SAMPLES) * AU_SAMPLES);
  let e = 0;
  for (let i = 0; i < x.length; i++) { x[i] = f(i / SR, i); e += x[i]! ** 2; }
  const k = 0.025 / Math.sqrt(e / x.length);
  return x.map((v) => v * k);
}
const add = (...l: [Float32Array, number][]) => l[0]![0].map((_, i) => l.reduce((s, [x, g]) => s + x[i]! * g, 0));
const cat = (...l: Float32Array[]) => { const out = new Float32Array(l.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };
function hear(x: Float32Array, from = 0): Map<number, Uint8Array> {
  const ear = new Ear(SR, 1), out = new Map<number, Uint8Array>();
  for (let a = from; (a + 1) * AU_SAMPLES <= x.length; a++) { const r = ear.hear(x.subarray(a * AU_SAMPLES, (a + 1) * AU_SAMPLES), a === 0); if (r) out.set(a, r); }
  return out;
}
function judge(x: Float32Array): (sec: number) => number {
  const j = new Judge(x.length / AU_SAMPLES, 1);
  for (const [a, b] of hear(x)) j.add(a, b);
  return (sec) => j.at(Math.floor((sec * SR) / AU_SAMPLES), 0);
}
const all = (x: Float32Array) => { const j = judge(x), got = new Set<number>(); for (let t = 1; t < x.length / SR - 1; t += 0.25) got.add(j(t)); return [...got]; };

const NOTES = [0, 7, 3, 10, 5, 12, 8, 2];
/** Plucked harmonic notes from `root` Hz, a new one every 0.4 s: they decay, and their pitch stands. */
const plucked = (root: number, sec = 12, top = 12) => make(sec, (t) => {
  const f = root * 2 ** (NOTES[Math.floor(t / 0.4) % 8]! / 12), u = t % 0.4;
  let v = 0;
  for (let k = 1; k <= top; k++) v += (Math.sin(TAU * f * k * u) * Math.exp(-u * (2 + k))) / k;
  return v * Math.min(1, u * 400);
});
/** A voice: harmonics under three formants, gliding from note to note with some vibrato, and short breaths. */
function voice(sec = 12): Float32Array {
  let ph = 0, f = 220;
  return make(sec, (t) => {
    const want = 220 * 2 ** (NOTES[Math.floor(t / 0.45) % 8]! / 12);
    f += (want - f) * (1 / (0.05 * SR));
    ph += (f * (1 + 0.03 * Math.sin(TAU * 5.5 * t))) / SR;
    if (t % 1.8 > 1.6) return 0.02 * noise();
    let v = 0;
    for (let k = 1; k * f < 5000; k++) { let g = 0; for (const [c, w, a] of [[600, 120, 1], [1300, 150, 0.6], [2700, 200, 0.35]] as const) g += a / (1 + ((k * f - c) / w) ** 2); v += g * Math.sin(TAU * ph * k); }
    return v;
  });
}
const hats = (sec = 12) => { let a = 0, b = 0, c = 0; return make(sec, (t) => { const x = noise(), y = x - 2 * a + b; b = a; a = x; const z = y - c; c = y; return z * Math.exp(-(t % 0.25) * 12); }); };
const beat = (sec = 12) => make(sec, (t) => { const u = t % 0.5, s = (t + 0.25) % 0.5; return Math.sin(TAU * (50 * u + 4 * (1 - Math.exp(-u * 40)))) * Math.exp(-u * 18) + 0.6 * noise() * Math.exp(-s * 25); });
const chimes = (sec = 12) => make(sec, (t) => { const n = Math.floor(t / 0.35), u = t - n * 0.35, f = 2600 + 400 * NOTES[n % 8]!; return [1, 2.76].reduce((s, q) => s + (f * q < 22000 ? Math.sin(TAU * f * q * u) * Math.exp(-u * 4 * q) : 0), 0); });

test("single sounds get their own kind, the whole time", () => {
  expect(all(make(12, (t) => Math.sin(TAU * 45 * t)))).toEqual([SUB]);
  expect(all(plucked(55, 12, 6))).toEqual([BASS]);
  expect(all(plucked(220))).toEqual([INSTRUMENT]);
  expect(all(voice())).toEqual([VOCALS]);
  expect(all(hats())).toEqual([SHIMMER]);
  expect(all(chimes())).toEqual([SHIMMER]);
});

test("drums, noise and a whole band are a mix; a voice over a band is heard", () => {
  expect(all(beat())).toEqual([MIX]);
  const band = add([beat(), 1.4], [plucked(55, 12, 6), 1], [plucked(330), 0.7], [hats(), 0.35]);
  expect(all(band)).toEqual([MIX]);
  expect(all(add([band, 0.7], [voice(), 1.6]))).toEqual([VOCALS]);
});

test("a change of sound changes the kind once, near the change; a pause keeps it", () => {
  const j = judge(cat(plucked(220, 12), voice(12), make(8, () => 0), plucked(220, 12)));
  let changes = 0, when = 0;
  for (let t = 1; t < 31; t += 0.25) if (j(t) !== j(t - 0.25)) { changes++; when ||= t; }
  expect(changes).toBe(1);
  expect(Math.abs(when - 12)).toBeLessThan(2);
  expect(j(28)).toBe(VOCALS); // silence
  expect(j(38)).toBe(INSTRUMENT);
});

test("the same moment gives the same kind, played or jumped to, once the seconds around it are read", () => {
  const x = cat(plucked(220, 10), voice(8), plucked(220, 14)), n = x.length / AU_SAMPLES, whole = judge(x);
  const at = Math.floor((24 * SR) / AU_SAMPLES), from = at - PAST, late = hear(x, from - EAR_WARM);
  expect(Math.min(...late.keys())).toBe(from);
  const j = new Judge(n, 1);
  for (const [a, b] of late) if (a >= at && a < at + 40) j.add(a, b);
  expect(j.at(at, 0)).toBe(INSTRUMENT); // a bit more than a second is enough for a first answer
  for (const [a, b] of late) j.add(a, b);
  for (let a = at; a < n; a += 7) expect(j.at(a, 0)).toBe(whole((a * AU_SAMPLES + 1) / SR));
});

test("nothing is said of silence, and pairs do not leak into each other", () => {
  const j = judge(make(3, () => 0));
  expect(j(1)).toBe(-1);
  const a = plucked(220, 4), b = voice(4), both = new Ear(SR, 2), one = hear(a), two = hear(b), pcm = new Float32Array(2 * AU_SAMPLES);
  for (let u = 0; (u + 1) * AU_SAMPLES <= a.length; u++) {
    pcm.set(a.subarray(u * AU_SAMPLES, (u + 1) * AU_SAMPLES)); pcm.set(b.subarray(u * AU_SAMPLES, (u + 1) * AU_SAMPLES), AU_SAMPLES);
    const r = both.hear(pcm, u === 0)!;
    for (let i = 0; i < EAR_STEP; i++) for (const [o, w] of [[0, one], [EAR_STEP, two]] as const) if (w.get(u)![i]! > 40 || i > 4) expect(Math.abs(r[o + i]! - w.get(u)![i]!)).toBeLessThanOrEqual(2);
  }
});
