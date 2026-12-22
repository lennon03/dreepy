import { expect, test } from "bun:test";
import { NCH } from "../../../shared/spatial/levels";
import { cover, FRAME, NAMES, pick, project, TALL, SPEAKERS, TARGET, view, onSpeaker } from "./layout";

test("no speaker's bars or name cover another's", () => {
  const bad: string[] = [];
  for (let a = 0; a < NCH; a++) for (let b = 0; b < a; b++) {
    const p = cover(a), q = cover(b);
    if (Math.min(p.right, q.right) > Math.max(p.left, q.left) && Math.min(p.top, q.top) > Math.max(p.bottom, q.bottom)) bad.push(`${NAMES[a]} ${NAMES[b]}`);
  }
  expect(bad).toEqual([]);
});
test("everything is in the frame, left stays left and the front is at the top", () => {
  for (let c = 0; c < NCH; c++) { const b = cover(c); expect(b.left >= FRAME.left && b.right <= FRAME.right && b.bottom >= FRAME.bottom && b.top <= FRAME.top).toBe(true); }
  const at = (c: number) => project(SPEAKERS[c]!);
  for (const [l, r] of [[0, 3], [3, 2], [2, 1], [4, 5], [6, 7], [8, 9], [10, 11]] as const) expect(at(l)[0]).toBeLessThan(at(r)[0]);
  for (const [f, b] of [[0, 6], [6, 4], [8, 10]] as const) expect(at(f)[1]).toBeGreaterThan(at(b)[1]);
  expect(project(TARGET)).toEqual([0, 0]);
});

test("a click finds the object, then the speaker behind it, then nothing", () => {
  const w = 900, h = 600, v = view(w, h), px = (p: readonly number[]) => [w / 2 + (p[0]! - v.x) / v.k, h / 2 - (p[1]! - v.y) / v.k] as const;
  const place = new Float32Array(6), shown = [0, 1];
  place.set(SPEAKERS[4]!, 3);
  const [x, y] = px(project([place[3]!, place[4]! + 0.05, place[5]!]));
  expect(pick(x, y, w, h, place, shown)).toEqual({ kind: "objects", index: 1 });
  expect(pick(x, y, w, h, place, [0, 0])).toEqual({ kind: "speakers", index: 4 });
  for (let c = 0; c < NCH; c++) { const b = cover(c), [a, d] = px([(b.left + b.right) / 2, (b.top + b.bottom) / 2]); expect(pick(a, d, w, h, place, [0, 0])).toEqual({ kind: "speakers", index: c }); }
  expect(pick(1, 1, w, h, place, [0, 0])).toBeNull();
});

test("what stands on a speaker", () => {
  for (const p of [[0, 0, 0], [1, 0, 0], [0.5, 0, 0], [0, 0.5, 0], [1, 1, 0], [0, 0, 1], [0.23, 0.77, 1]] as [number, number, number][]) expect(onSpeaker(...p, false)).toBe(true);
  for (const p of [[0, 0.16, 0], [0, 0.5, 1]] as [number, number, number][]) expect([onSpeaker(...p, false), onSpeaker(...p, true)]).toEqual([false, true]); // wide and top middle
  for (const p of [[0.5, 0.5, 0], [0, 0, 0.5], [0.3, 0, 0], [0.5, 0.5, 1]] as [number, number, number][]) expect(onSpeaker(...p, true)).toBe(false);
});

test("bars on the loudspeakers: every one is in the picture and found by a click, also at the bars' top", () => {
  const w = 900, h = 600, v = view(w, h, TALL), none = new Float32Array(3);
  for (let c = 0; c < NCH; c++) {
    const b = cover(c, true);
    expect(b.left >= TALL.left && b.right <= TALL.right && b.bottom >= TALL.bottom && b.top <= TALL.top).toBe(true);
    for (let o = 0; o < c; o++) { const q = cover(o, true); expect(b.right <= q.left || q.right <= b.left || b.top <= q.bottom || q.top <= b.bottom).toBe(true); }
    expect(pick(w / 2 + ((b.left + b.right) / 2 - v.x) / v.k, h / 2 - (b.top - 0.02 - v.y) / v.k, w, h, none, [0], TALL, true)).toEqual({ kind: "speakers", index: c });
  }
});
