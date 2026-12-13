import { expect, test } from "bun:test";
import { BUILTIN_ID, DEFAULT_GROUPS, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "./defaults";
import { addGear, addProfile, forkBuiltin, MAX_PROFILES, removeGear, removeProfile, switchGear, switchProfile, synced } from "./profiles";

test("profiles keep their own bands when switching; New copies the active one", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  addProfile(s, "b");
  expect(s.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, "Custom 2"]);
  s.fixedFilters = [{ freq: 100, q: 1, gainDb: 3 }];
  switchProfile(s, BUILTIN_ID);
  expect(s.fixedFilters).toEqual(DEFAULT_SETTINGS.fixedFilters);
  switchProfile(s, "b");
  expect(s.fixedFilters).toEqual([{ freq: 100, q: 1, gainDb: 3 }]);
});

test("removing goes to the built-in profile, which cannot be removed", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  addProfile(s, "b");
  addProfile(s, "c");
  switchProfile(s, "b");
  removeProfile(s);
  expect(s.profileId).toBe(BUILTIN_ID);
  expect(s.profiles.map((p) => p.id)).toEqual([BUILTIN_ID, "c"]);
  removeProfile(s);
  expect(s.profiles.length).toBe(2);
  expect(s.profileId).toBe(BUILTIN_ID);
});

test("the New limit leaves the built-in out, and a fork ignores it", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  for (let i = 0; i < MAX_PROFILES + 3; i++) addProfile(s, "n" + i);
  expect(s.profiles.length).toBe(MAX_PROFILES + 1);
  switchProfile(s, BUILTIN_ID);
  s.fixedFilters = [];
  expect(forkBuiltin(s, "f")).toBe(true);
  expect(s.profiles.length).toBe(MAX_PROFILES + 2);
});

test("forkBuiltin saves edits of the built-in in a new profile and keeps the edited objects", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  expect(forkBuiltin(s, "f1")).toBe(false);
  const groups = s.groups, filters = s.fixedFilters;
  s.groups[0]!.filters[0]!.gainDb = 5;
  expect(forkBuiltin(s, "f1")).toBe(true);
  expect(s.profileId).toBe("f1");
  expect(s.groups).toBe(groups);
  expect(s.fixedFilters).toBe(filters);
  expect(s.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, "Custom " + DEFAULT_PROFILE_NAME]);
  expect(s.profiles[0]!.groups).toEqual(DEFAULT_GROUPS);
  expect(s.profiles[1]!.groups[0]!.filters[0]!.gainDb).toBe(5);
  expect(forkBuiltin(s, "f2")).toBe(false); // not the built-in any more
  switchProfile(s, BUILTIN_ID);
  expect(s.groups).toEqual(DEFAULT_GROUPS);
  s.fixedFilters = [];
  expect(forkBuiltin(s, "f2")).toBe(true);
  expect(s.profiles.at(-1)!.name).toBe("Custom " + DEFAULT_PROFILE_NAME + " (2)");
});

test("key order does not matter when comparing with the defaults", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.fixedFilters = s.fixedFilters.map((f) => ({ gainDb: f.gainDb, q: f.q, freq: f.freq }));
  expect(forkBuiltin(s, "f")).toBe(false);
});

test("gear profiles keep their own gear and markers, add copies the active one, the last stays", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  addGear(s, "g2");
  expect(s.gearProfileId).toBe("g2");
  expect(s.gearProfiles.map((p) => p.name)).toEqual(["My gear", "Gear 2"]);
  s.gear.kind = "speakers"; s.gear.startingGainDb = 90; s.markers = [{ id: "a", name: "A", db: 50 }]; s.volumeWarnPercent = 30;
  s.preampDb = 3; // global, not part of a gear profile
  switchGear(s, "gear1");
  expect(s.gear).toEqual(DEFAULT_SETTINGS.gear);
  expect(s.markers).toEqual(DEFAULT_SETTINGS.markers);
  expect(s.volumeWarnPercent).toBe(60);
  expect(s.preampDb).toBe(3);
  const out = synced(s);
  expect(out.gearProfiles[1]!.gear.startingGainDb).toBe(90);
  switchGear(s, "g2");
  expect(s.gear.kind).toBe("speakers");
  expect(s.markers).toEqual([{ id: "a", name: "A", db: 50 }]);
  removeGear(s);
  expect(s.gearProfileId).toBe("gear1");
  removeGear(s);
  expect(s.gearProfiles.length).toBe(1);
  expect(s.profiles.length).toBe(1); // EQ profiles untouched
});
