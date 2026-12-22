import { expect, test } from "bun:test";
import { NB, NCH } from "../../../shared/spatial/levels";
import { Display } from "./display";
import { OBJ_BYTES, OBJ_STEP } from "../../../shared/spatial/level-job";
import { toByte } from "../../../shared/spatial/levels";
import { Objects, SLOTS, Song } from "./timeline";

const run = (d: Display, p: Float64Array, loudest: number, sec: number) => { let c = 0; for (let t = 0; t < sec; t += 0.016) c = d.levels(p, loudest, 0.016); return c; };

test("equal steps in dB are equal steps in length, on one scale for all speakers", () => {
  const d = new Display(), p = new Float64Array(NCH * NB);
  p[0] = 0.01; p[8 * NB + 4] = 0.0001; p[10 * NB] = 0.000001; // -20, -40, -60 dB
  run(d, p, 0.01, 3);
  expect(d.bars[0]! - d.bars[8 * NB + 4]!).toBeCloseTo(0.4, 2);
  expect(d.bars[8 * NB + 4]! - d.bars[10 * NB]!).toBeCloseTo(0.4, 2);
  expect(d.bars[0]).toBeCloseTo(1 - 4 / 50, 2);
});

test("a silent speaker goes faint after a while and is back at once; still pictures settle", () => {
  const d = new Display(), p = new Float64Array(NCH * NB).fill(0.001);
  p.fill(0, 2 * NB, 3 * NB);
  run(d, p, 0.01, 2);
  expect(d.alive[0]).toBeGreaterThan(0.95);
  expect(run(d, p, 0.01, 6)).toBeLessThan(0.002);
  expect(d.alive[2]).toBeLessThan(0.3);
  p.fill(0.001);
  run(d, p, 0.01, 0.3);
  expect(d.alive[2]).toBeGreaterThan(0.95);
});

test("silence is not blown up", () => {
  const d = new Display();
  run(d, new Float64Array(NCH * NB).fill(1e-10), 1e-10, 2);
  expect(Math.max(...d.bars)).toBeLessThan(0.01);
});

test("objects at one place stand apart, and only a moving one leaves a trail that counts", () => {
  const s = new Song(1536 * 200, 48000, 200), o = new Objects(), d = new Display();
  for (let a = 0; a < 200; a++) s.units[a] = new Float64Array(0);
  s.units[0] = new Float64Array([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1]);
  s.units[60] = new Float64Array([1, 60 * 1536, 96000, 1, 1, 1, 1]);
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } };
  to(0, 1.5);
  expect(Math.abs(d.place[0]! - d.place[3]!)).toBeCloseTo(0.13, 3);
  to(1.5, 3);
  expect(d.moving[0]).toBe(0);
  expect(d.moving[1]).toBeGreaterThan(0.9);
  expect(d.trailLength[1]).toBeGreaterThan(20);
  d.reduced = true;
  d.objects(o, 0.016);
  expect(d.trailLength[1]).toBe(0);
  d.objects(null, 0.016);
  expect(d.shown[0]).toBeLessThan(1);
});

test("an object is as big as its own sound, on the objects' own scale, and takes the size the file gives it", () => {
  const s = new Song(1536 * 200, 48000, 200), o = new Objects(), d = new Display();
  for (let a = 0; a < 200; a++) {
    const l = new Uint8Array(OBJ_BYTES), n = OBJ_STEP;
    for (const h of [0, SLOTS * n]) { l[h] = l[h + 2 + 3] = toByte(0.01); l[h + n] = toByte(a < 100 ? 0.0001 : 0); l[h + n + 1] = 51; }
    s.addObjects(a, new Float64Array(a ? [] : [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1]), l);
  }
  expect(10 * Math.log10(s.loudestObject)).toBeCloseTo(-20, 1);
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } };
  to(0, 2);
  expect(d.loud[0]).toBeCloseTo(1 - 4 / 50, 2);
  expect(d.loud[0]! - d.loud[1]!).toBeCloseTo(0.4, 2);
  expect(d.extent[1]).toBeCloseTo(0.2, 2);
  expect(d.objectTone[3]).toBeGreaterThan(0.99); // the colour of its loudest band
  to(2, 5.5);
  expect(d.loud[1]).toBeLessThan(0.01);
  expect(d.shown[1]).toBeGreaterThan(0.9); // silent, but still in its place
});

test("a jump while the song plays leaves a streak that fades; a seek leaves none", () => {
  const s = new Song(1536 * 300, 48000, 300), o = new Objects(), d = new Display();
  for (let a = 0; a < 300; a++) s.addObjects(a, new Float64Array(a === 0 ? [0, 0, 0, 0, 0, 0, 1] : a === 100 ? [0, 100 * 1536, 1536, 1, 1, 1, 1] : []), new Uint8Array(OBJ_BYTES));
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } };
  to(0, 3.1);
  expect(d.hop[0]).toBe(0);
  to(3.1, 3.3);
  expect(d.hop[0]).toBeGreaterThan(0.8);
  expect(d.hopFrom[0]).toBeLessThan(0);
  expect(d.place[0]).toBeGreaterThan(0);
  to(3.3, 5.2);
  expect(d.hop[0]).toBe(0);
  to(0, 1);
  expect(d.hop[0]).toBe(0);
});
