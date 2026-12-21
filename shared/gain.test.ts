import { expect, test } from "bun:test";
import { KNOWN_GEAR as DEFAULT_SETTINGS } from "./test-settings";
import { calibrateLoud, gainModeOf, LOUD_DB, loudLevelDb, modeGainDb, setGainMode } from "./gain";
import { loudestDb } from "./math";

test("make it loud: the gain found loud becomes High, LOUD_DB at 100%; Mid and Low are 10 and 20 dB below", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.preampDb = -6;
  calibrateLoud(s);
  expect(loudLevelDb(s)).toBeCloseTo(LOUD_DB, 9);
  expect(loudestDb(s.markers)).toBe(LOUD_DB);
  expect(gainModeOf(s)).toBe("high");
  expect(modeGainDb(s, "mid")).toBe(-16);
  setGainMode(s, "low");
  expect(s.preampDb).toBe(-26);
  expect(gainModeOf(s)).toBe("low");
  s.preampDb = -20;
  expect(gainModeOf(s)).toBe("custom");
});
