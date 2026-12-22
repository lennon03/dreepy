import { expect, test } from "bun:test";
import { NB, NCH } from "../../../shared/spatial/levels";
import { Display, TRAIL } from "./display";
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
  for (let a = 0; a < 200; a++) s.addObjects(a, new Float64Array(a === 0 ? [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1] : a === 60 ? [1, 60 * 1536, 96000, 1, 1, 1, 1] : []), loud());
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } };
  to(0, 1.5);
  expect(Math.abs(d.place[0]! - d.place[3]!)).toBeCloseTo(0.15, 3);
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
    for (const h of [0, SLOTS * n]) { l[h] = toByte(0.01); l[h + n] = toByte(a < 100 ? 0.0001 : 0); l[h + n + 1] = 51; }
    s.addObjects(a, new Float64Array(a ? [] : [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1]), l);
  }
  expect(10 * Math.log10(s.loudestObject)).toBeCloseTo(-20, 1);
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } };
  to(0, 2);
  expect(d.loud[0]).toBeCloseTo(1 - 4 / 50, 2);
  expect(d.loud[0]! - d.loud[1]!).toBeCloseTo(0.4, 2);
  expect(d.extent[1]).toBeCloseTo(0.2, 2);
  to(2, 5);
  expect(d.loud[1]).toBeLessThan(0.01);
  expect(d.shown[1]).toBeGreaterThan(0.95); // it may only be between two notes
  to(5, 6.3);
  expect(d.shown[1]).toBeLessThan(0.01);
});

/** Every object with a sound of its own. */
const loud = () => { const l = new Uint8Array(OBJ_BYTES); for (let o = 0; o < OBJ_BYTES; o += OBJ_STEP) l[o] = l[o + 2] = toByte(0.01); return l; };

test("an object that is put somewhere else leaves no trail: at once, in a blink, or slowly while it is silent", () => {
  for (const [ramp, sound] of [[0, true], [1536, true], [48000, false]] as const) {
    const s = new Song(1536 * 300, 48000, 300), o = new Objects(), d = new Display();
    for (let a = 0; a < 300; a++) s.addObjects(a, new Float64Array(a === 0 ? [0, 0, 0, 0, 0, 0, 1] : a === 100 ? [0, 100 * 1536, ramp, 1, 1, 1, 1] : []), sound ? loud() : new Uint8Array(OBJ_BYTES));
    let trail = 0;
    for (let t = 0; t < 6; t += 0.016) {
      o.seek(s, t * 48000);
      d.objects(o, 0.016);
      if (d.moving[0]! > 0.02) for (let i = 1; i < d.trailLength[0]!; i++) trail = Math.max(trail, Math.abs(d.trail[((d.trailHead - i + TRAIL) % TRAIL) * 3]! - d.trail[d.trailHead * 3]!));
    }
    expect(trail).toBeLessThan(0.01);
    if (!sound) { expect(d.shown[0]).toBe(0); continue; } // never heard
    expect(d.shown[0]).toBeGreaterThan(0.95);
    expect(d.place[0]).toBeGreaterThan(0);
  }
});

test("an object shows once it sounds and two seconds longer; what is not known is no silence", () => {
  const s = new Song(1536 * 700, 48000, 700), o = new Objects(), d = new Display(), n = OBJ_STEP;
  // 0: always there; 1: noise at -90 dB; 2: 50 dB under the first; 3: one note at 3.2 s. All at one place
  const at = [0, 1, 2, 3].flatMap((i) => [i, 0, 0, 0, 0, 0, 1]);
  for (let a = 0; a < 400; a++) {
    const l = new Uint8Array(OBJ_BYTES);
    for (const h of [0, SLOTS * n]) { l[h] = toByte(0.01); l[h + n] = toByte(1e-9); l[h + 2 * n] = toByte(1e-7); l[h + 3 * n] = toByte(a >= 100 && a < 104 ? 0.01 : 0); }
    s.addObjects(a, new Float64Array(a ? [] : at), l);
  }
  s.addObjects(430, new Float64Array(at.map((v, i) => (i % 7 === 1 ? 430 * 1536 : v))), null);
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); d.objects(o, 0.016); } }, shown = () => [0, 1, 2, 3].map((i) => Math.round(d.shown[i]!));
  to(0, 3);
  expect(shown()).toEqual([1, 0, 1, 0]);
  expect(s.heard).toBe(0b101);
  expect(d.place[6]! - d.place[0]!).toBeCloseTo(0.15, 2); // no gap for the silent one
  to(3, 3.35);
  expect(shown()).toEqual([1, 0, 1, 1]);
  to(3.35, 5.2);
  expect(shown()).toEqual([1, 0, 1, 1]);
  to(5.2, 6.5);
  expect(shown()).toEqual([1, 0, 1, 0]);
  expect(s.heard).toBe(0b1101);
  for (let a = 431; a < 480; a++) s.addObjects(a, new Float64Array(0), null);
  to(14, 15); // the places are known there, the levels are not
  expect(shown()).toEqual([1, 0, 1, 0]);
});

test("one that stands on a speaker is the speaker's own: no diamond, its logo at the name; one that leaves is drawn again", () => {
  const s = new Song(1536 * 400, 48000, 400), o = new Objects(), d = new Display();
  // 0 stays at the left speaker, 1 stands in the room, 2 leaves the right speaker at 3.2 s
  for (let a = 0; a < 400; a++) s.addObjects(a, new Float64Array(a === 0 ? [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0.5, 0.5, 0, 1, 2, 0, 0, 1, 0, 0, 1] : a === 100 ? [2, 100 * 1536, 96000, 0.5, 1, 1, 1] : []), loud());
  const to = (from: number, end: number) => { for (let t = from; t < end; t += 0.016) { o.seek(s, t * 48000); o.kind.fill(3); d.objects(o, 0.016); } }, drawn = () => [0, 1, 2].map((i) => Math.round(d.drawn[i]!));
  to(0, 3);
  expect(drawn()).toEqual([0, 1, 0]);
  expect([...d.home].slice(0, 3)).toEqual([0, -1, 1]);
  expect([d.signs[3], d.signs[5 + 3], d.signs[10 + 3]].map((v) => Math.round(v!))).toEqual([1, 1, 0]);
  d.only({ objects: 1, speakers: 0 });
  expect([d.lit[0], d.lit[1]! < 1]).toEqual([1, true]); // its speaker is lit with it
  d.only(null);
  to(3, 4.4);
  expect(drawn()).toEqual([0, 1, 1]);
  expect(Math.round(d.signs[5 + 3]!)).toBe(0);
});
