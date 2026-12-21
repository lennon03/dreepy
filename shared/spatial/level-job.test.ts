import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { loadOpenJoc } from "../openjoc";
import { LevelJob, REC } from "./level-job";
import { FRAME_BYTES, HOP, LFE, NB } from "./levels";
import { auTable } from "./units";

const root = new URL("../../", import.meta.url).pathname;
const joc = await loadOpenJoc(readFileSync(root + "vendor/openjoc/openjoc.wasm"));
const file = new Uint8Array(readFileSync(root + "shared/fixtures/openjoc/joc.lifecycle.ec3"));
const read = async (o: number, n: number) => file.subarray(o, o + n);
const units = await auTable(read);

function job(have = new Uint8Array(Math.floor(units.totalSamples / HOP) + 1)) {
  const d = joc.create({ renderer: "speaker", layout: "7.1.4" });
  d.enablePositions();
  const frames = new Map<number, Uint8Array>(), pos = new Map<number, Float64Array>();
  const j = new LevelJob(units, read, d, have, { frame: (i, b) => frames.set(i, b.slice()), positions: (a, r) => pos.set(a, r) });
  return { j, d, frames, pos, have };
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

test("a start in the middle, and going back, give the same frames at the same places", async () => {
  const b = job();
  for (let i = 0; i < 12; i++) await b.j.step(90_000, 190_000);
  const first = Math.min(...b.frames.keys());
  expect(first).toBe(Math.floor(90_000 / HOP));
  for (let i = 0; i < 8; i++) await b.j.step(20_000, 40_000);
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
