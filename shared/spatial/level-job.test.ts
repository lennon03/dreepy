import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { loadOpenJoc } from "../openjoc";
import { LevelJob, OBJ_BYTES, OBJ_STEP, REC, SLOTS } from "./level-job";
import { EAR_STEP, EAR_WARM, Judge, MIX, weigh, type Heard } from "./kinds";
import { FRAME_BYTES, HOP, LFE, NB, POWER } from "./levels";
import { auTable } from "./units";

const root = new URL("../../", import.meta.url).pathname;
const joc = await loadOpenJoc(readFileSync(root + "vendor/openjoc/openjoc.wasm"));
const file = new Uint8Array(readFileSync(root + "shared/fixtures/openjoc/joc.lifecycle.ec3"));
const read = async (o: number, n: number) => file.subarray(o, o + n);
const units = await auTable(read);

function job(have = new Uint8Array(Math.floor(units.totalSamples / HOP) + 1)) {
  const d = joc.create({ renderer: "speaker", layout: "7.1.4" });
  d.enablePositions();
  const frames = new Map<number, Uint8Array>(), pos = new Map<number, Float64Array>(), lev = new Map<number, Uint8Array>(), ear = new Map<number, Uint8Array>();
  const j = new LevelJob(units, read, d, have, { frame: (i, b) => frames.set(i, b.slice()), objects: (a, r, l, e) => { pos.set(a, r); if (l) lev.set(a, l); if (e) ear.set(a, e); } });
  return { j, d, frames, pos, lev, ear, have };
}
const all = job();
while (await all.j.step(0, units.totalSamples)) { /* the whole song */ }

test("a whole song gives every frame and the positions of every access unit", () => {
  expect(all.frames.size).toBe(all.j.frames);
  expect(all.frames.get(0)!.length).toBe(FRAME_BYTES);
  expect(all.pos.size).toBe(units.count);
  const r = all.pos.get(5)!;
  expect(r.length).toBe(5 * REC);
  expect([r[0], r[1], r[2], r[6]]).toEqual([0, 5 * 1536, 0, 1]);
  expect(all.frames.get(100)![LFE * NB]!).toBeGreaterThan(200); // the fixture's only loud channel
  expect(all.frames.get(100)![0]!).toBeLessThan(60);
});

test("an object's own level is measured, and is the same after a restart", async () => {
  expect(all.lev.size).toBe(units.count);
  const l = all.lev.get(50)!;
  expect(l.length).toBe(OBJ_BYTES);
  // the fixture's one object is steady noise at -69 dB, a point
  expect(l[0]!).toBeGreaterThan(70);
  expect(l[0]!).toBeLessThan(85);
  expect(l[1]).toBe(0);
  expect(Math.max(...l.slice(OBJ_STEP, OBJ_BYTES / 2))).toBe(0);
  const b = job();
  await b.j.step(90_000, 100_000);
  while (await b.j.step(90_000, 100_000)) { /* the stretch */ }
  const first = Math.min(...b.pos.keys());
  expect(first).toBeGreaterThan(0);
  expect(b.lev.has(first)).toBe(false); // nothing came before it: its level would be wrong
  expect(b.lev.size).toBe(b.pos.size - 1);
  for (const [a, x] of b.lev) for (let i = 0; i < OBJ_BYTES; i++) expect(Math.abs(x[i]! - all.lev.get(a)![i]!)).toBeLessThanOrEqual(3);
});

test("an object's sound is heard in the worker, and the same after a restart", async () => {
  expect(all.ear.size).toBe(units.count);
  const e = all.ear.get(50)!;
  expect(e.length).toBe(SLOTS * EAR_STEP);
  // its bands add up to its level, and no other object has any
  const sum = [...e.slice(0, NB)].reduce((a, b) => a + POWER[b]!, 0);
  expect(Math.abs(10 * Math.log10(sum / POWER[all.lev.get(50)![0]!]!))).toBeLessThan(1.5);
  expect(Math.max(...e.slice(EAR_STEP))).toBe(0);
  const b = job();
  while (await b.j.step(90_000, 140_000)) { /* the stretch */ }
  const first = Math.min(...b.ear.keys());
  expect(first).toBe(Math.min(...b.pos.keys()) + EAR_WARM);
  expect(first).toBeLessThanOrEqual(Math.floor(90_000 / 1536));
  for (const [a, x] of b.ear) for (let i = 0; i < EAR_STEP; i++) expect(Math.abs(x[i]! - all.ear.get(a)![i]!)).toBeLessThanOrEqual(1);
  const j = new Judge(units.count, SLOTS);
  for (const [a, x] of all.ear) j.add(a, x);
  expect(j.at(60, 0)).toBe(MIX); // steady noise is none of the others
  expect(j.at(60, 1)).toBe(-1);
  expect(weigh(all.ear.get(60)!, new Uint8Array(1), SLOTS, 0, 0, 1, {} as Heard)).toBeNull();
});

test("a start in the middle, and going back, give the same frames at the same places", async () => {
  const b = job();
  for (let i = 0; i < 12; i++) await b.j.step(90_000, 190_000);
  const first = Math.min(...b.frames.keys());
  expect(first).toBe(Math.floor(90_000 / HOP));
  for (let i = 0; i < 11; i++) await b.j.step(20_000, 40_000);
  expect(b.frames.has(Math.floor(20_000 / HOP))).toBe(true);
  for (const [i, f] of b.frames) for (let k = 0; k < FRAME_BYTES; k++) {
    const x = f[k]!, y = all.frames.get(i)![k]!;
    if (y > 25) expect(Math.abs(x - y)).toBeLessThanOrEqual(6); // above -90 dB, within 2.4 dB: the LFE filter remembers longer than the preroll
  }
  for (const [a, r] of b.pos) expect(r).toEqual(all.pos.get(a)!);
});

test("known frames are not decoded again, and there is an end", async () => {
  const have = new Uint8Array(all.j.frames).fill(1, 0, 200);
  const c = job(have);
  expect(c.j.missing(0, 1e9)).toBe(200);
  while (await c.j.step(0, 1e9)) { /* the rest */ }
  expect(Math.min(...c.frames.keys())).toBe(200);
  expect(c.frames.size).toBe(all.j.frames - 200);
  expect(await c.j.step(0, 1e9)).toBe(false);
});
