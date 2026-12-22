import { expect, test } from "bun:test";
import { bestAt, firstGuesses, guessAt, louderBy, narrow, plan, versions } from "./earCompare";

/** Somebody who always picks the version nearer to `right` dB at the quiet volume. */
function listen(right: number, now: number, largest: number) {
  let g = firstGuesses(now, largest);
  for (const q of plan(["x"]).concat(plan(["x"]))) {
    const [a, b] = versions(g, q.at), want = right * q.at, da = Math.abs(a - want), db = Math.abs(b - want);
    g = narrow(g, q.at, a, b, Math.abs(da - db) < 0.5 ? "same" : da < db ? "A" : "B");
  }
  return bestAt(g, 1).mean;
}
test("the answers lead to the boost that sounds right, up or down", () => {
  for (const right of [3, 8, 12]) expect(Math.abs(listen(right, 7, 8) - right)).toBeLessThan(2);
  expect(Math.abs(listen(-6, -3, -4) + 6)).toBeLessThan(2);
});
test("nothing at the loud volume, and never the other way", () => {
  expect(firstGuesses(5, 8).every((g) => guessAt(g, 0) === 0 && guessAt(g, 1) >= 0)).toBe(true);
  const [a, b] = versions(firstGuesses(0, 6), 1);
  expect(a).toBeGreaterThanOrEqual(0);
  expect(b - a).toBeGreaterThanOrEqual(3);
});
test("an answer makes it surer, and every group is asked about", () => {
  const g = firstGuesses(6, 8), [a, b] = versions(g, 1);
  expect(bestAt(narrow(g, 1, a, b, "A"), 1).mean).toBeLessThan(bestAt(g, 1).mean);
  expect(plan(["a", "b"]).filter((q) => q.group === "b").length).toBe(4);
});
test("more boost is louder, none is not", () => {
  const f = (gainDb: number) => louderBy([{ freq: 60, q: 0.5, gainDb }], 48000);
  expect(f(0)).toBeCloseTo(0, 6);
  expect(f(10)).toBeGreaterThan(f(5));
});
