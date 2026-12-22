import { describe, expect, test } from "bun:test";
import { dbScale, fitNames, passedMark, signed } from "./graphScale";

describe("dbScale", () => {
  test("0 to 12 whatever the boost up to 12", () => {
    for (const v of [[], [0], [0.3], [6, 9.7], [12], [12.04]]) expect(dbScale(v)).toEqual({ low: 0, top: 12, step: 3 });
  });
  test("steps up only when a boost needs it", () => {
    expect(dbScale([12.1]).top).toBe(15);
    expect(dbScale([15.1]).top).toBe(20);
    expect(dbScale([20.1]).top).toBe(30);
    expect(dbScale([30.1]).top).toBe(40);
    expect([dbScale([14]).step, dbScale([20]).step, dbScale([25]).step]).toEqual([5, 5, 10]);
  });
  test("below 0 only for cuts, in the same steps", () => {
    expect(dbScale([6, -0.01]).low).toBe(0);
    expect(dbScale([6, -2]).low).toBe(-3);
    expect(dbScale([6, -3]).low).toBe(-3);
    expect(dbScale([6, -3.5]).low).toBe(-6);
    expect(dbScale([14, -1]).low).toBe(-5);
  });
});

describe("fitNames", () => {
  const marks = (at: number[], name = "Name") => at.map((a, i) => ({ name: `${name} ${i}`, at: a }));
  test("all fit on one row when they are apart", () => {
    const n = fitNames(marks([34, 300, 600, 950]), 0, 26, 974, 24);
    expect(n.map((x) => [x.i, x.row])).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
  });
  test("two rows at most, and the current marker's name always shows", () => {
    const at = [40, 60, 80, 100, 120, 140, 160, 180];
    for (let cur = 0; cur < at.length; cur++) {
      const n = fitNames(marks(at, "A rather long name"), cur, 26, 260, 16);
      expect(n.some((x) => x.i === cur)).toBe(true);
      expect(n.length).toBeLessThan(at.length);
      expect(Math.max(...n.map((x) => x.row))).toBeLessThanOrEqual(1);
    }
  });
  test("names on one row do not touch, and stay inside", () => {
    const n = fitNames(marks([34, 50, 130, 210, 270, 280], "Somewhere quiet"), 2, 26, 296, 16);
    const half = (t: string) => t.length * 3.35 + 2;
    for (const a of n) {
      expect(a.x - half(a.text)).toBeGreaterThanOrEqual(25.99);
      expect(a.x + half(a.text)).toBeLessThanOrEqual(296);
      for (const b of n) if (a.i < b.i && a.row === b.row) expect(b.x - a.x).toBeGreaterThan(half(a.text) + half(b.text));
    }
  });
  test("long names are cut", () => expect(fitNames([{ name: "Train with the noise cancelling on", at: 100 }], 0, 0, 500, 16)[0]!.text).toBe("Train with the …"));
  test("no markers", () => expect(fitNames([], -1, 0, 100, 16)).toEqual([]));
});

test("passedMark", () => {
  expect([40, 50, 60, 95].map((db) => passedMark([50, 70, 90], db))).toEqual([-1, 0, 0, 2]);
});
test("signed", () => expect([9.7, -2, 0.01, -0.01, 6].map(signed)).toEqual(["+9.7", "−2.0", "0", "0", "+6.0"]));
