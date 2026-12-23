import { expect, test } from "bun:test";
import { NCH } from "../../../shared/spatial/levels";
import { barsOf, EAR, Eye, LIMIT, METER, NAMES, onSpeaker, PITCH, ROW, speakerAt, YAW } from "./layout";

/** An eye on a picture of this size; the living room's when it is raised or furnished. */
function eye(w = 900, h = 600, furnished = false, raised = furnished): Eye { const e = new Eye(); e.furnished = furnished; e.raised = raised; e.resize(w, h); return e; }
const SIZES = [[1600, 800], [1180, 700], [755, 660], [470, 640]] as const;
const none = new Float32Array(3);

test("no speaker's bars or name cover another's, in any shape of the room", () => {
  const bad: string[] = [];
  for (const [w, h] of SIZES) for (const [f, r] of [[false, false], [true, true], [true, false]] as const) {
    const e = eye(w, h, f, r), all = NAMES.map((_, c) => e.cover(c));
    for (let a = 0; a < NCH; a++) for (let b = 0; b < a; b++) {
      const p = all[a]!, q = all[b]!;
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 0.01 && Math.min(p.top, q.top) > Math.max(p.bottom, q.bottom)) bad.push(`${w}x${h} ${f} ${NAMES[a]}, ${NAMES[b]}`);
    }
  }
  expect(bad).toEqual([]);
});

test("every speaker is in the picture, also turned; left stays left and the front is at the top", () => {
  const e = eye();
  for (const az of [0, LIMIT.az, -LIMIT.az]) for (const pitch of [LIMIT.low, PITCH, LIMIT.high]) {
    Object.assign(e.now, { az, pitch }); e.update();
    for (let c = 0; c < NCH; c++) { const b = e.cover(c), half = (e.width / 2) * e.k, high = (e.height / 2) * e.k; expect(b.left >= e.mx - half && b.right <= e.mx + half && b.bottom >= e.my - high && b.top <= e.my + high).toBe(true); }
  }
  Object.assign(e.now, { az: 0, pitch: PITCH }); e.update();
  const at = (c: number) => e.pixel(e.at[c * 3]!, e.at[c * 3 + 1]!, e.at[c * 3 + 2]!);
  for (const [l, r] of [[0, 3], [3, 2], [2, 1], [4, 5], [6, 7], [8, 9], [10, 11]] as const) expect(at(l)[0]).toBeLessThan(at(r)[0]);
  for (const [f, b] of [[0, 6], [6, 4], [8, 10]] as const) expect(at(f)[1]).toBeLessThan(at(b)[1]);
});

test("equal levels are equally long in the room, on every speaker and from every angle", () => {
  const e = eye();
  for (const az of [0, 0.5, -0.8]) for (const pitch of [0.3, PITCH, 1]) {
    Object.assign(e.now, { az, pitch }); e.update();
    for (const level of [0.5, 1]) for (let c = 0; c < NCH; c++) for (let b = 0; b < barsOf(c); b++) {
      const a = e.bar(c, b), t = e.bar(c, b, level);
      expect([t[0], t[2]]).toEqual([a[0], a[2]]); // upright
      expect((t[1] - a[1]) / e.size[c]!).toBeCloseTo(level * METER.h, 5); // relative to its speaker
    }
  }
});

test("each speaker's bars run along its cabinet, low to high from left to right, and apart from every angle", () => {
  for (let c = 0; c < NCH; c++) {
    const [x, z] = ROW[c]!, across = Math.abs(x * Math.cos(YAW[c]!) - z * Math.sin(YAW[c]!)), deep = Math.abs(x * Math.sin(YAW[c]!) + z * Math.cos(YAW[c]!));
    expect(Math.max(across, deep)).toBeCloseTo(1, 6); // along its front or along its side
    expect(x).toBeGreaterThan(0);
  }
  expect([2, 6].map((c) => Math.abs(Math.sin(YAW[c]!)) > 0.9)).toEqual([false, true]);
  const e = eye();
  for (const az of [0, LIMIT.az, -LIMIT.az]) for (const pitch of [LIMIT.low, PITCH, LIMIT.high]) {
    Object.assign(e.now, { az, pitch }); e.update();
    for (let c = 0; c < NCH; c++) for (let b = 1; b < barsOf(c); b++) {
      const p = e.pixel(...e.bar(c, b - 1)), q = e.pixel(...e.bar(c, b));
      expect((q[0] - p[0]) * e.k).toBeGreaterThan(METER.step * 0.3 * e.size[c]!);
    }
  }
});

test("a click finds the object, then the speaker behind it and its bar, then nothing", () => {
  const e = eye(), place = new Float32Array(6), shown = [0, 1], x = e.at[12]!, y = e.at[13]! + 0.2, z = e.at[14]!;
  place.set([x, y, z], 3);
  const [px, py] = e.pixel(x, y, z);
  expect(e.pick(px, py, place, shown)).toEqual({ kind: "objects", index: 1, band: -1 });
  expect(e.pick(px, py, place, [0, 0])).toEqual({ kind: "speakers", index: 4, band: 2 });
  for (let c = 0; c < NCH; c++) { const b = e.cover(c); expect(e.pick(e.width / 2 + ((b.left + b.right) / 2 - e.mx) / e.k, e.height / 2 - ((b.top + b.bottom) / 2 - e.my) / e.k, place, [0, 0])).toMatchObject({ kind: "speakers", index: c }); }
  const low = e.bar(4, 0, 0.1), [bx, by] = e.pixel(...low);
  expect(e.pick(bx, by, place, [0, 0])).toEqual({ kind: "speakers", index: 4, band: 0 });
  expect(e.pick(1, 1, place, [0, 0])).toBeNull();
});

test("bars on the loudspeakers are found by a click, also at their top", () => {
  const e = eye(900, 600, true);
  for (let c = 0; c < NCH; c++) { const b = e.cover(c); expect(e.pick(e.width / 2 + ((b.left + b.right) / 2 - e.mx) / e.k, e.height / 2 - (b.top - 0.03 - e.my) / e.k, none, [0])).toMatchObject({ kind: "speakers", index: c }); }
});

test("it turns and zooms within limits, keeps the point under the pointer, and goes back", () => {
  const e = eye(), before = e.pixel(1, 0, 1);
  expect(e.turned).toBe(false);
  e.turn(9, 9); e.step(0, true);
  expect([e.now.az, e.now.pitch]).toEqual([LIMIT.az, LIMIT.high]);
  e.turn(-99, -99); e.step(0, true);
  expect([e.now.az, e.now.pitch]).toEqual([-LIMIT.az, LIMIT.low]);
  e.back(); e.step(0, true);
  expect(e.turned).toBe(false);
  expect(e.pixel(1, 0, 1)).toEqual(before);
  const [x, y] = before;
  e.zoom(1.6, x, y); e.step(0, true);
  expect(e.pixel(1, 0, 1)[0]).toBeCloseTo(x, 3);
  expect(e.pixel(1, 0, 1)[1]).toBeCloseTo(y, 3);
  e.zoom(100); e.step(0, true);
  expect(e.now.zoom).toBe(LIMIT.near);
  e.back();
  for (let i = 0; i < 200; i++) e.step(0.016, false);
  expect(e.step(0.016, false)).toBe(false); // it comes to rest
  expect(e.pixel(1, 0, 1)).toEqual(before);
});

test("a stereo song: its two speakers are closer and larger, the others are gone", () => {
  const e = eye(), wide = e.at[3]! - e.at[0]!, b = e.cover(0), was = (b.right - b.left) / e.k;
  e.to.pair = 1; e.step(0, true);
  const n = e.cover(0);
  expect(e.at[3]! - e.at[0]!).toBeLessThan(wide);
  expect((n.right - n.left) / e.k).toBeGreaterThan(was * 1.4);
  expect([...e.size].slice(2)).toEqual(Array(10).fill(0));
  const [x, y] = e.pixel(e.at[0]!, 0.3, e.at[2]!);
  expect(e.pick(x, y, none, [0])).toMatchObject({ kind: "speakers", index: 0 });
});

test("what stands on a speaker, and on which", () => {
  for (const [p, c] of [[[0, 0, 0], 0], [[1, 0, 0], 1], [[0.5, 0, 0], 2], [[0, 0.5, 0], 6], [[1, 1, 0], 5], [[0, 0, 1], 8], [[0.23, 0.77, 1], 10]] as [[number, number, number], number][]) { expect(speakerAt(...p)).toBe(c); expect(onSpeaker(...p, false)).toBe(true); }
  for (const p of [[0, 0.16, 0], [0, 0.5, 1]] as [number, number, number][]) { expect([onSpeaker(...p, false), onSpeaker(...p, true)]).toEqual([false, true]); expect(speakerAt(...p)).toBe(-1); } // wide and top middle
  for (const p of [[0.5, 0.5, 0], [0, 0, 0.5], [0.3, 0, 0], [0.5, 0.5, 1]] as [number, number, number][]) expect(onSpeaker(...p, true)).toBe(false);
});

test("height 0 is at the listener's ears, 1 at the ceiling speakers, below 0 towards the floor", () => {
  const e = eye(), at = [0, 0, 0];
  const high = (z: number) => { e.object(0.5, 0.5, z, at, 0); return at[1]!; };
  expect([high(0), high(1), high(-1)]).toEqual([EAR, e.shape.h, 0]);
  expect(high(0.5)).toBeGreaterThan(high(0));
});
