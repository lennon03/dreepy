import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { computeLevel } from "./math";
import { isMode, syncGear, usesSystem } from "./mode";

const fresh = () => structuredClone(DEFAULT_SETTINGS);
const lvl = (s: ReturnType<typeof fresh>) => computeLevel({ settings: s, windowsVolumeDb: -20, track: { trackGainDb: -6, loudnessLufs: null }, sampleRate: 48000, noCap: true }).levelDb;

test("which modes use the system volume", () => {
  expect(["music", "tabs", "web", "computer"].map((m) => usesSystem(m as never))).toEqual([false, true, false, true]);
  expect(isMode("web") && !isMode("global")).toBe(true);
});

test("music and web make the gear estimated and remember it; tabs and computer give it back", () => {
  const s = fresh();
  s.gear.estimated = false;
  const at = lvl(s) - s.markers[0]!.db;
  const ids = syncGear("music", s, []);
  expect(s.gear.estimated).toBe(true);
  expect(ids).toEqual([s.gearProfileId]);
  expect(lvl(s) - s.markers[0]!.db).toBeCloseTo(at, 1); // the level keeps its place among the markers
  expect(syncGear("web", s, ids!)).toBeNull(); // already estimated
  const back = syncGear("tabs", s, ids!);
  expect(s.gear.estimated).toBe(false);
  expect(back).toEqual([]);
  expect(syncGear("computer", s, back!)).toBeNull();
});

test("a gear the user made estimated themselves stays so in tabs and computer", () => {
  const s = fresh();
  s.gear.estimated = true;
  expect(syncGear("tabs", s, [])).toBeNull();
  expect(syncGear("computer", s, ["other"])).toBeNull();
  expect(s.gear.estimated).toBe(true);
});
