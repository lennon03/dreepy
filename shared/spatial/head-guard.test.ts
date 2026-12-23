import { describe, expect, test } from "bun:test";
import { PeakGuard } from "./head-guard";

const N = 128;
const run = (guard: PeakGuard, blocks: Float32Array[]) => blocks.map((b) => { const l = b.slice(), r = b.slice(); guard.run(l, r); return l; });
const tone = (amp: number, i: number) => Float32Array.from({ length: N }, (_, k) => amp * Math.sin((i * N + k) * 0.05));
const top = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe("the head turner's peak guard", () => {
  test("under the song's peak nothing changes: the input comes out one block later", () => {
    const guard = new PeakGuard(N, 48000), blocks = Array.from({ length: 20 }, (_, i) => tone(0.5, i));
    guard.setPeakDb(20 * Math.log10(0.5));
    const out = run(guard, blocks);
    for (let i = 1; i < out.length; i++) expect(out[i]).toEqual(blocks[i - 1]!);
  });
  test("something louder is held at the peak, its first sample included, and let go slowly", () => {
    const guard = new PeakGuard(N, 48000), ceiling = 10 ** (-5.99 / 20);
    guard.setPeakDb(-6);
    const out = run(guard, Array.from({ length: 900 }, (_, i) => tone(i >= 10 && i < 20 ? 0.9 : 0.4, i)));
    for (const o of out) expect(top(o)).toBeLessThanOrEqual(ceiling + 1e-6);
    expect(top(out[25]!)).toBeLessThan(0.3); // still turned down just after
    expect(top(out.at(-1)!)).toBeCloseTo(0.4, 2);
  });
  test("with no peak known it holds full scale", () => {
    const guard = new PeakGuard(N, 48000);
    for (const o of run(guard, Array.from({ length: 8 }, (_, i) => tone(2, i)))) expect(top(o)).toBeLessThanOrEqual(10 ** (0.01 / 20) + 1e-6);
  });
});
