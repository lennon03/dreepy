import { expect, test } from "bun:test";
import { dbToPos, posToDb } from "./taper";

test("loudness taper: ends, half way is -10 dB, round trip", () => {
  expect(posToDb(0, -60, 0)).toBe(-60);
  expect(posToDb(1, -60, 0)).toBe(0);
  expect(posToDb(0.5, -60, 0)).toBeCloseTo(-10, 0);
  for (const db of [-60, -40, -20, -10, -3, 0]) expect(posToDb(dbToPos(db, -60, 0), -60, 0)).toBeCloseTo(db, 0);
});
