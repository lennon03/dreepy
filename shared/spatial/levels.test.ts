import { expect, test } from "bun:test";
import { binBands, FRAME_BYTES, HOP, LevelMeter, NB, NCH, POWER, toByte } from "./levels";

const SR = 48000;
const tone = (hz: number, amp: number, n: number, at = 0) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * (at + i)) / SR));
const collect = () => { const got = new Map<number, Uint8Array>(); return { got, m: new LevelMeter(SR, (i, b) => got.set(i, b.slice())) }; };
const db = (b: number) => 10 * Math.log10(POWER[b]!);

test("bytes keep dB to 0.2", () => {
  for (const d of [-99, -60.3, -20, 0]) expect(Math.abs(db(toByte(10 ** (d / 10))) - d)).toBeLessThan(0.21);
  expect(toByte(0)).toBe(0);
  expect(POWER[0]).toBe(0);
  expect(toByte(100)).toBe(255);
});

test("a tone lands in its band, on its channel, at its level", () => {
  const { got, m } = collect(), n = 48000;
  const ch = Array.from({ length: NCH }, () => new Float32Array(n));
  const tones: [number, number, number, number][] = [[0, 40, 0.5, 0], [1, 120, 0.1, 1], [2, 800, 0.02, 2], [5, 4000, 0.5, 3], [11, 10000, 0.01, 4]]; // channel, Hz, peak, band
  for (const [c, hz, a] of tones) ch[c] = tone(hz, a, n);
  m.push(ch, 0, n);
  const f = got.get(30)!;
  expect(f.length).toBe(FRAME_BYTES);
  for (const [c, , a, band] of tones) {
    expect(Math.abs(db(f[c * NB + band]!) - 20 * Math.log10(a / Math.SQRT2))).toBeLessThan(0.5);
    for (let b = 0; b < NB; b++) if (Math.abs(b - band) > 1) expect(f[c * NB + b]!).toBeLessThan(f[c * NB + band]! - 60);
  }
  expect([...f.slice(3 * NB, 4 * NB)]).toEqual([0, 0, 0, 0, 0]);
});

test("the pieces it is fed in do not matter, and a start in the middle gives the same frames", () => {
  const n = HOP * 40, x = Float32Array.from({ length: n }, (_, i) => Math.sin(i * i * 1e-5) * 0.3), ch = [x, x];
  const a = collect(), b = collect(), c = collect();
  a.m.push(ch, 0, n); a.m.finish();
  for (let at = 0; at < n; at += 1000) b.m.push(ch, at, Math.min(n, at + 1000));
  b.m.finish();
  expect(a.got.size).toBe(41);
  expect(b.got).toEqual(a.got);
  c.m.reset(9000);
  c.m.push(ch, 9000, n);
  const first = Math.min(...c.got.keys());
  expect(first).toBe(Math.ceil((9000 + 1024) / HOP));
  for (const [i, f] of c.got) expect(f).toEqual(a.got.get(i)!);
});

test("bins: the edges belong to the band above", () => {
  const b = binBands(1024, 10);
  expect([b[0], b[5], b[6], b[24], b[25], b[199], b[200], b[599], b[600]]).toEqual([-1, 0, 1, 1, 2, 2, 3, 3, 4]);
});
