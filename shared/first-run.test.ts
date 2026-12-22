// What someone gets who opens Dreepy and changes nothing: the boost has to be there.
import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, PLAYER_MIN_DB } from "./defaults";
import { computeLevel, unreadSystemDb } from "./math";
import { posToDb } from "./taper";

const at = (pos: number, amount?: number, override?: Record<string, number>) => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.playerVolumeDb = posToDb(pos, PLAYER_MIN_DB, 0);
  if (amount !== undefined) s.boostAmount = amount;
  return computeLevel({ settings: s, windowsVolumeDb: unreadSystemDb(s), track: { trackGainDb: 0 }, sampleRate: 48000 }, override);
};
const bass = (r: ReturnType<typeof at>) => r.groups.find((g) => g.id === "bass")!.boostDb;

test("nothing at full volume, a clear boost at half the slider, all of it when quiet", () => {
  expect(bass(at(1))).toBe(0);
  expect(bass(at(0.5))).toBeGreaterThan(3);
  expect(bass(at(0.2))).toBeCloseTo(9.7, 1);
  let last = 0;
  for (let p = 1; p >= 0.1; p -= 0.05) { const b = bass(at(p)); expect(b).toBeGreaterThanOrEqual(last - 1e-9); last = b; }
});

test("the fixed equalizer is off until switched on, its bands are there", () => {
  expect(DEFAULT_SETTINGS.fixedEnabled).toBe(false);
  expect(DEFAULT_SETTINGS.profiles[0]!.fixedFilters.length).toBeGreaterThan(0);
  expect(at(0.5).fixed).toEqual([]);
});

test("the whole slider does something: no stretch at the top is cut by the volume cap", () => {
  expect(at(1).levelDb).toBeCloseTo(90, 6);
  for (const p of [1, 0.9, 0.7]) expect(at(p).capCutDb).toBeCloseTo(0, 6);
  expect(at(0.9).levelDb).toBeLessThan(at(1).levelDb);
});

test("the boost amount scales the boost and its filters, and never clips", () => {
  const one = at(0.3), half = at(0.3, 0.5);
  expect(bass(half)).toBeCloseTo(bass(one) / 2, 6);
  expect(half.groups[0]!.filters[0]!.gainDb).toBeCloseTo(one.groups[0]!.filters[0]!.gainDb / 2, 6);
  expect(bass(at(0.3, 0))).toBe(0);
  expect(bass(at(0.3, 99))).toBeCloseTo(bass(one) * 1.5, 6); // limited
  expect(bass(at(0.3, NaN))).toBeCloseTo(bass(one), 6);
  for (const p of [1, 0.6, 0.3]) { const r = at(p, 1.5); expect(r.clipCutDb + r.peakBoostDb + r.replayGainDb + r.playerVolumeDb).toBeLessThanOrEqual(1e-9); }
});

test("Set by ear hears its own boost, not a scaled one", () => {
  expect(bass(at(0.3, 0.5, { bass: 6 }))).toBe(6);
});
