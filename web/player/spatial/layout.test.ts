import { expect, test } from "bun:test";
import { NCH } from "../../../shared/spatial/levels";
import { cover, FRAME, NAMES, project, SPEAKERS, TARGET } from "./layout";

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
