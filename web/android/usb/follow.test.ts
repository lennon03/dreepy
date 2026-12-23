import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../../../shared/defaults";
import { computeLevel, volumeCapDb } from "../../../shared/math";
import { followedDb, heard, type Heard } from "./follow";
import type { Status } from "./usb.svelte";

const own: Status = { open: true, sdk: 34, route: "usb", volume: { db: -30, min: -64, max: 0 } };

test("the DAC's level counts only on our driver, with a volume control, switched on", () => {
  expect(followedDb(true, true, own)).toBe(-30);
  expect(followedDb(false, true, own)).toBeUndefined();
  expect(followedDb(true, false, own)).toBeUndefined();
  expect(followedDb(true, true, { ...own, route: "mixer" })).toBeUndefined();
  expect(followedDb(true, true, { ...own, volume: undefined })).toBeUndefined();
  expect(followedDb(true, true, null)).toBeUndefined();
});

test("it moves the level and the boost, never the volume cap or its cut", () => {
  const at = (dacDb?: number, warn = 100) => computeLevel({ settings: { ...structuredClone(DEFAULT_SETTINGS), volumeWarnPercent: warn }, windowsVolumeDb: 0, dacDb, track: { trackGainDb: 0 }, sampleRate: 48000 });
  const off = at(), quiet = at(-30);
  expect(quiet.levelDb).toBeCloseTo(off.levelDb - 30);
  expect(quiet.peakBoostDb).toBeGreaterThan(off.peakBoostDb);
  expect(quiet.rows.reduce((a, r) => a + r.db, 0)).toBeCloseTo(quiet.levelDb);
  // over a limit: the same cut as without, and the DAC still counts below it
  const capped = at(undefined, 30), followed = at(-30, 30);
  expect(capped.capCutDb).toBeLessThan(0);
  expect(followed.capCutDb).toBe(capped.capCutDb);
  expect(followed.levelDb).toBeCloseTo(volumeCapDb({ ...DEFAULT_SETTINGS, volumeWarnPercent: 30 }) - 30);
  expect(followed.silent).toBe(false);
});

test("a large rise of the DAC drops what waits, also in small steps", () => {
  let h: Heard | null = null, last: number | undefined;
  const move = (db: number | undefined, at: number, playing = true) => {
    const r = heard(h, last, db, playing, at);
    h = r.heard;
    last = db;
    return r.drop;
  };
  expect(move(-40, 0)).toBe(false);
  expect(move(-38, 100)).toBe(false);
  expect(move(-36, 200)).toBe(false);
  expect(move(-34, 300)).toBe(true); // 6 dB over what waits
  expect(move(-30, 5000)).toBe(false); // what waited has played since
  expect(move(-26, 9000)).toBe(false);
  expect(move(-22, 20000, false)).toBe(true); // paused: it still waits
  expect(move(-60, 30000)).toBe(false); // down never
  expect(move(undefined, 30100)).toBe(false);
  expect(move(0, 30200)).toBe(false);
});
