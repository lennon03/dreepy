// Fit Apple's level-dependent EQ from data/app3-fr (AirPods Pro 3, macOS volume steps, 5128 rig).
// Run: bun scripts/fit-app3.ts [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { filterResponseDb, interpolateCurve, logFreqs } from "../shared/math";
import { fitShape, shape } from "../shared/boostcurves";
import type { Filter } from "../shared/types";

const D = "data/app3-fr/";
const files: Record<number, string> = { 4: "MAC 4 16.csv", 7: "MAC 7 16.csv", 10: "MAC 10 16.csv", 13: "APP MACOS 13_16.csv", 16: "MAC OS 16_16.csv" };
const SR = 48000, F = logFreqs(240, 20, 16000);
const load = (f: string) => interpolateCurve(readFileSync(D + f, "utf8").split("\n").filter((l) => /^\s*[\d.]+\s*,/.test(l)).map((l) => l.split(",").map(Number) as [number, number]), F);
const fr: Record<number, number[]> = Object.fromEntries(Object.entries(files).map(([s, f]) => [+s, load(f)]));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const mid = F.map((f, i) => (f >= 300 && f <= 3000 ? i : -1)).filter((i) => i >= 0);

// 1) change vs the loudest step (16), aligned so the mean over 300 Hz - 3 kHz is 0 (the files are normalized: level is lost)
const steps = [4, 7, 10, 13];
const delta: Record<number, number[]> = {};
for (const s of steps) { const d = F.map((_, i) => fr[s]![i]! - fr[16]![i]!); const m = mean(mid.map((i) => d[i]!)); delta[s] = d.map((x) => x - m); }
const rms = (a: number[]) => Math.sqrt(mean(a.map((x) => x * x)));
console.log("1 kHz level per step (normalized, so no loudness info):", steps.concat(16).map((s) => s + ":" + fr[s]![F.findIndex((f) => f >= 1000)]!.toFixed(2)).join("  "));
console.log("Alignment offset removed over 300-3k (dB):", steps.map((s) => s + ":" + mean(mid.map((i) => fr[s]![i]! - fr[16]![i]!)).toFixed(2)).join("  "));

// 2) two peaking groups (bass, treble) fitted to the step 4 change; pattern search on (freq, q, gain) of each
const resp = (fl: Filter[]) => F.map((f) => fl.reduce((a, x) => a + filterResponseDb(x, f, SR), 0));
const err = (fl: Filter[], target: number[]) => rms(resp(fl).map((r, i) => r - target[i]!));
let best: Filter[] = [{ freq: 40, q: 0.5, gainDb: 9 }, { freq: 9000, q: 1.5, gainDb: 6 }];
const T = delta[4]!;
let bestE = err(best, T);
const lim = [[15, 400, 1.12], [0.2, 3, 1.1], [-20, 20, 0], [3000, 16000, 1.1], [0.3, 6, 1.1], [-20, 20, 0]];
for (let it = 0; it < 4000; it++) {
  const c = structuredClone(best), g = it % 2, k = it % 3, f = c[g]!;
  const key = (["freq", "q", "gainDb"] as const)[k]!, mult = 1 + (Math.random() - 0.5) * 0.2 * (1 - it / 4000), add = (Math.random() - 0.5) * 2 * (1 - it / 4000);
  f[key] = key === "gainDb" ? f[key] + add : f[key] * mult;
  const [lo, hi] = lim[g * 3 + k]!; f[key] = Math.min(hi!, Math.max(lo!, f[key]));
  const e = err(c, T); if (e < bestE) { best = c; bestE = e; }
}
best = best.map((f) => ({ freq: +f.freq.toFixed(0), q: +f.q.toFixed(2), gainDb: +f.gainDb.toFixed(1) }));
console.log("\nFitted filters (peaking) at step 4 (rms error " + err(best, T).toFixed(2) + " dB over 20-16k):");
console.log("  Bass  ", best[0], "\n  Treble", best[1]);
const cur = [{ freq: 31, q: 0.36, gainDb: 9.7 }, { freq: 9100, q: 1.5, gainDb: 6 }];
console.log("  current default filters rms error at step 4:", err(cur, T).toFixed(2), "dB");

// 3) per step gain of each group (least squares of the two filter shapes on that step's change), then Power fit vs level
const unit = best.map((f) => resp([{ ...f, gainDb: 1 }]));
const gains: Record<number, number[]> = {};
for (const s of steps) {
  const a = [[0, 0], [0, 0]], b = [0, 0];
  F.forEach((_, i) => { for (let p = 0; p < 2; p++) { b[p]! += unit[p]![i]! * delta[s]![i]!; for (let q = 0; q < 2; q++) a[p]![q]! += unit[p]![i]! * unit[q]![i]!; } });
  const det = a[0]![0]! * a[1]![1]! - a[0]![1]! * a[1]![0]!;
  gains[s] = [(b[0]! * a[1]![1]! - b[1]! * a[0]![1]!) / det, (a[0]![0]! * b[1]! - a[1]![0]! * b[0]!) / det];
}
console.log("\nBoost per step (dB of the group's filter):");
for (const s of steps) console.log(`  step ${s}/16  bass ${gains[s]![0]!.toFixed(2)}  treble ${gains[s]![1]!.toFixed(2)}`);
// u = steps below 16 over 12 (step 4 = full); the dB per step is unknown (files are normalized), so u is per STEP.
const out: any = { source: "data/app3-fr, step 16 = flat, u = (16 - step) / 12", filters: best, groups: {} };
for (const [g, name] of [[0, "bass"], [1, "treble"]] as const) {
  const pts = steps.map((s) => ({ u: (16 - s) / 12, b: gains[s]![g]! }));
  for (const kind of ["power", "steady", "fast", "classic"] as const) {
    const r = fitShape(kind, pts)!; const maxErr = Math.max(...pts.map((p) => Math.abs(r.gain * shape(kind, r.params, p.u) - p.b)));
    console.log(`  ${name} ${kind}: max gain ${r.gain.toFixed(2)} dB, params ${JSON.stringify(r.params)}, worst point ${maxErr.toFixed(2)} dB`);
    if (kind === "power") out.groups[name] = { gainDb: +r.gain.toFixed(2), power: r.params.exponent, outOffset: r.params.outOffset ?? 0, points: pts.map((p) => [p.u, +p.b.toFixed(2)]), worstDb: +maxErr.toFixed(2) };
  }
}
if (process.argv.includes("--write")) { writeFileSync("data/app3-fit.json", JSON.stringify(out, null, 2) + "\n"); console.log("\nwrote data/app3-fit.json"); }
