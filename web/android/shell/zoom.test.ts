import { expect, test } from "bun:test";
import { itemAt, keepInPlace, layout, LEVELS, originOf, pinchStep, range } from "./zoom";

test("five layouts, densest last", () => {
  const all = LEVELS.map((_, i) => layout(i, 390));
  expect(all.map((l) => l.cols)).toEqual([2, 3, 1, 1, 2]);
  expect(all.map((l) => l.cover.o)).toEqual([1, 1, 1, 0, 0]);
  expect(all.map((l) => l.text.o)).toEqual([0, 1, 1, 1, 1]);
});

test("only what is near the screen is drawn, however long the list", () => {
  for (let level = 0; level < 5; level++) {
    const [a, b] = range(layout(level, 390), 20000, 50000, 50800);
    expect(b - a).toBeLessThan(80);
    expect(b).toBeGreaterThan(a);
  }
});

test("zooming keeps the item under the fingers where it is", () => {
  const rows = layout(2, 390), two = layout(4, 390), a = itemAt(rows, 1000, 100, 6400 + 30);
  expect(a).toBe(100);
  const to = keepInPlace(rows, two, a, 6200, 1000, 0, 800);
  expect(originOf(two, a).y - to).toBe(originOf(rows, a).y - 6200);
});

test("pinch", () => {
  expect(pinchStep(1.5, 2)).toEqual({ to: 1, p: 1 });
  expect(pinchStep(0.85, 2).to).toBe(3);
  expect(pinchStep(0.85, 2).p).toBeCloseTo(0.5);
  expect(pinchStep(2, 0)).toEqual({ to: 0, p: 0 });
  expect(pinchStep(0.2, 4)).toEqual({ to: 4, p: 0 });
});
