import { expect, test } from "bun:test";
import { computeLevel } from "./math";
import { fromMode, hasPlayer, hiddenEntries, isMode, isPlace, modeOf, PLACES, syncGear, type Mode } from "./mode";
import { KNOWN_GEAR } from "./test-settings";

const fresh = () => structuredClone(KNOWN_GEAR);
const lvl = (s: ReturnType<typeof fresh>) => computeLevel({ settings: s, windowsVolumeDb: -20, track: { trackGainDb: -6, loudnessLufs: null }, sampleRate: 48000, noCap: true }).levelDb;

test("the mode the extension is told follows from the place and whether the system volume is read", () => {
  expect([modeOf("player", true), modeOf("player", false)]).toEqual(["music", "music"]);
  expect([modeOf("browser", true), modeOf("browser", false)]).toEqual(["tabs", "web"]);
  expect(modeOf("computer", false)).toBe("computer");
  expect(isMode("web") && !isMode("global") && isPlace("browser") && !isPlace("web")).toBe(true);
});

test("a mode saved by an older version keeps its meaning", () => {
  for (const m of ["tabs", "web", "computer", "music"] as Mode[]) { const { place, follow } = fromMode(m); expect(modeOf(place, follow)).toBe(m); }
  expect(fromMode("web").follow).toBe(false); // the one that ignored the system volume on purpose
});

test("the gear is estimated while the system volume is not read, and gets its exact specs back", () => {
  const s = fresh();
  const at = lvl(s) - s.markers[0]!.db;
  const ids = syncGear(false, s, []);
  expect(s.gear.estimated).toBe(true);
  expect(ids).toEqual([s.gearProfileId]);
  expect(lvl(s) - s.markers[0]!.db).toBeCloseTo(at, 1); // the level keeps its place among the markers
  expect(syncGear(false, s, ids!)).toBeNull(); // already estimated
  expect(syncGear(true, s, ids!)).toEqual([]);
  expect(s.gear.estimated).toBe(false);
  expect(syncGear(true, s, [])).toBeNull();
});

test("the helper coming and going many times does not move the markers", () => {
  const s = fresh(), before = structuredClone(s.markers);
  let ids: string[] = [];
  for (let i = 0; i < 200; i++) { ids = syncGear(false, s, ids) ?? ids; ids = syncGear(true, s, ids) ?? ids; }
  expect(s.markers).toEqual(before);
});

test("a gear the user made estimated themselves stays so", () => {
  const s = fresh();
  s.gear.estimated = true;
  expect(syncGear(true, s, [])).toBeNull();
  expect(syncGear(true, s, ["other"])).toBeNull();
  expect(s.gear.estimated).toBe(true);
});

test("the music player is there in its own place only", () => {
  expect(PLACES.filter((p) => hasPlayer(p.id)).map((p) => p.id)).toEqual(["player"]);
});

test("settings entries: inside the player all, without it no Library, and Set by ear only where it can say what it needs", () => {
  for (const p of PLACES) expect(hiddenEntries(false, p.id)).toEqual([]);
  expect(hiddenEntries(true, "player")).toEqual(["library", "ear"]);
  expect(hiddenEntries(true, "browser")).toEqual(["library"]);
  expect(hiddenEntries(true, "computer")).toEqual(["library"]);
});
