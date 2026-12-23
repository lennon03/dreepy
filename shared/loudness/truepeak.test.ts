import { describe, expect, test } from "bun:test";
import { TruePeak } from "./truepeak";

let seed = 3;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const noise = (n: number, a: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => a(i) * rnd());

// run() leaves out the stretches that cannot hold a higher peak; push() interpolates every sample
describe("the peak with quiet stretches left out is the full one", () => {
  const cases: [string, Float32Array][] = [
    ["noise", noise(20000, () => 0.5)],
    ["loud then quiet", noise(20000, (i) => (i < 300 ? 0.9 : 0.05))],
    ["quiet then loud", noise(20000, (i) => (i > 19000 ? 0.9 : 0.05))],
    ["a swell, mostly just under the highest so far", noise(20000, (i) => 0.2 + 0.7 * Math.abs(Math.sin(i / 900)))],
    ["between the samples", Float32Array.from({ length: 4000 }, (_, i) => Math.SQRT2 * Math.sin((Math.PI / 2) * i + Math.PI / 4))],
    // the worst there is: one loud sample early, then a quieter run whose signs line up with the filter's, twice as high between
    ["signs that add up", (() => {
      const x = new Float32Array(3000);
      x[10] = 0.9;
      for (let at = 500; at < 2900; at += 137) for (let k = 0; k < 16; k++) x[at + k] = (k < 8 ? (k % 2 ? 1 : -1) : k % 2 ? -1 : 1) * 0.6;
      return x;
    })()],
  ];
  test.each(cases)("%s", (_name, x) => {
    const full = new TruePeak();
    for (const v of x) full.push(v);
    for (const piece of [x.length, 4096, 1000, 33, 7]) {
      const quick = new TruePeak();
      for (let at = 0; at < x.length; at += piece) quick.run(x, at, Math.min(piece, x.length - at));
      expect(quick.peak).toBeCloseTo(full.peak, 12);
    }
  });
});
