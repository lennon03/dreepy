import { expect, test } from "bun:test";
import { BUILTIN_ID, DEFAULT_GROUPS, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "./defaults";
import { addProfile, contentOf, duplicateProfile, forkBuiltin, MAX_PROFILES, removeProfile, stored, switchCutDb, switchProfile, synced } from "./profiles";
import { computeLevel } from "./math";
import { cleanSettings } from "./settings";
import { KNOWN_GEAR } from "./test-settings";
import type { Settings } from "./types";

test("profiles keep their own bands when switching; Duplicate copies the active one", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  duplicateProfile(s, "b");
  expect(s.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, `${DEFAULT_PROFILE_NAME} copy`]);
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
  expect(s.profiles[1]!.gear).toEqual(s.gear);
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

/** A second profile with everything different. */
function two(): Settings {
  const s = structuredClone(KNOWN_GEAR);
  addProfile(s, "b");
  s.profiles[1]!.name = "HD 600";
  s.fixedFilters = [{ freq: 100, q: 1, gainDb: 3 }]; s.groups[0]!.power = 2; s.groups[1]!.fullAtLevelDb = 60;
  s.gear.kind = "headphones"; s.gear.startingGainDb = 90; s.gear.iemCurveId = "x"; s.markers = [{ id: "a", name: "A", db: 50 }, { id: "max", name: "M", db: 85 }]; s.volumeWarnPercent = 30;
  s.preampDb = -3; s.boostAmount = 0.5; s.volumeEqEnabled = false; s.fixedEnabled = true;
  switchProfile(s, BUILTIN_ID);
  return s;
}
const level = (s: Settings) => computeLevel({ settings: s, windowsVolumeDb: -10, track: { trackGainDb: -6, loudnessLufs: -12 }, sampleRate: 48000 });

test("a profile switches all it holds, there and back changes nothing", () => {
  const s = two(), was = structuredClone(s), heard = level(s);
  switchProfile(s, "b");
  expect([s.gear.kind, s.volumeWarnPercent, s.preampDb, s.boostAmount, s.volumeEqEnabled, s.fixedEnabled, s.markers.length]).toEqual(["headphones", 30, -3, 0.5, false, true, 2]);
  expect(level(s)).not.toEqual(heard);
  switchProfile(s, BUILTIN_ID);
  expect(s).toEqual(was);
  expect(level(s)).toEqual(heard);
});

test("the built-in keeps its sound, and takes headphones and levels", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gear.kind = "speakers"; s.preampDb = -4;
  expect(forkBuiltin(s, "f")).toBe(false);
  addProfile(s, "b");
  switchProfile(s, BUILTIN_ID);
  expect([s.gear.kind, s.preampDb, s.profiles[0]!.groups]).toEqual(["speakers", -4, DEFAULT_GROUPS]);
});

test("Add starts with the built-in sound and unknown headphones, without the loud that was said", () => {
  const s = structuredClone(KNOWN_GEAR);
  s.preampDb = -20; s.gear.loud = { systemDb: null, gainDb: -2, shiftDb: -18 };
  addProfile(s, "n");
  expect([s.profiles.at(-1)!.name, s.gear.estimated, s.gear.loud, s.preampDb, s.groups, s.fixedEnabled]).toEqual(["Profile 2", true, undefined, -2, DEFAULT_GROUPS, false]);
});

test("removing and renaming: names of copies stay apart", () => {
  const s = two();
  switchProfile(s, "b");
  duplicateProfile(s, "c");
  switchProfile(s, "b");
  duplicateProfile(s, "d");
  expect(s.profiles.slice(1).map((p) => p.name)).toEqual(["HD 600", "HD 600 copy", "HD 600 copy (2)"]);
});

test("the player volume gives up what a switch would make a blast", () => {
  const a = structuredClone(DEFAULT_SETTINGS), b = structuredClone(DEFAULT_SETTINGS);
  expect(switchCutDb(a, b, 0)).toBe(0);
  expect(switchCutDb(a, b, -6)).toBe(-6); // what the limit cuts now may let go
  a.gear.loud = { systemDb: null, gainDb: 0, shiftDb: -20 }; a.preampDb = -20;
  expect(switchCutDb(a, b, 0)).toBe(-20); // the volume had moved into "loud", which the other one has not
  b.gear.loud = { systemDb: null, gainDb: 0, shiftDb: -5 };
  expect(switchCutDb(a, b, 0)).toBe(0); // its own loud is its own level
});

// ---------- an older version on the same settings ----------
type Stored = ReturnType<typeof stored>;
const HEAD = ["gear", "markers", "volumeWarnPercent"] as const;
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** What the version before did to the saved settings when a gear profile or an EQ profile was picked there. */
function oldPickGear(x: any, id: string) {
  const now = x.gearProfiles.find((p: any) => p.id === x.gearProfileId), to = x.gearProfiles.find((p: any) => p.id === id);
  for (const k of HEAD) now[k] = json(x[k]);
  for (const k of HEAD) x[k] = json(to[k]);
  x.gearProfileId = id;
}
function oldPickEq(x: any, id: string) {
  const now = x.profiles.find((p: any) => p.id === x.profileId), to = x.profiles.find((p: any) => p.id === id);
  if (now.id !== BUILTIN_ID) Object.assign(now, json({ groups: x.groups, fixedFilters: x.fixedFilters }));
  Object.assign(x, json({ groups: to.groups, fixedFilters: to.fixedFilters }), { profileId: id });
}
const saved = (): Stored => json(stored(two()));
const names = (s: Settings) => s.profiles.map((p) => p.name);
const holds = (s: Settings, id: string) => contentOf(s.profiles.find((p) => p.id === id)!);

test("older version: only opening changes nothing", () => {
  const x = saved();
  // it replaces the built-in entry with its own, which holds nothing but the sound
  x.profiles[0] = { id: BUILTIN_ID, name: DEFAULT_PROFILE_NAME, groups: x.profiles[0]!.groups, fixedFilters: x.profiles[0]!.fixedFilters } as any;
  expect(cleanSettings(x)).toEqual(synced(two()));
});

test("older version: an edit goes into the profile in use", () => {
  const x = saved() as any;
  x.fixedFilters = [{ freq: 50, q: 1, gainDb: 2 }]; x.gear.kind = "speakers"; x.profileId = x.gearProfileId = x.savedProfileId;
  const s = cleanSettings(x);
  expect([s.profileId, s.gear.kind, names(s)]).toEqual([BUILTIN_ID, "speakers", [DEFAULT_PROFILE_NAME, "HD 600"]]);
  expect(holds(s, "b")).toEqual(contentOf(two().profiles[1]!));
});

test("older version: both picked there, or one, loses nothing", () => {
  const b = contentOf(two().profiles[1]!), a = contentOf(two().profiles[0]!);
  const both = saved();
  oldPickGear(both, "b"); oldPickEq(both, "b");
  const s = cleanSettings(both);
  expect([holds(s, BUILTIN_ID), holds(s, "b").gear, holds(s, "b").preampDb]).toEqual([a, b.gear, b.preampDb]);
  expect(s.gear).toEqual(b.gear);
  for (const pick of [(x: Stored) => oldPickGear(x, "b"), (x: Stored) => oldPickEq(x, "b")]) {
    const x = saved();
    pick(x);
    const t = cleanSettings(x);
    expect([holds(t, BUILTIN_ID), holds(t, "b")]).toEqual([a, b]); // neither changed
    expect([t.gear, t.fixedFilters]).toEqual([x.gear, x.fixedFilters]); // and what is heard is what was heard there
    expect(names(t).length).toBe(3);
    expect(cleanSettings(json(stored(t)))).toEqual(t);
  }
});

test("older version: a new profile, a new gear, a removed one, a renamed one", () => {
  const x = saved() as any;
  x.profiles.push({ id: "n", name: "Old EQ", groups: x.groups, fixedFilters: [] });
  x.gearProfiles.push({ id: "g", name: "Old gear", gear: x.gear, markers: x.markers, volumeWarnPercent: 20 });
  x.gearProfiles.find((p: any) => p.id === "b").name = "Sennheiser";
  const s = cleanSettings(x);
  expect(names(s)).toEqual([DEFAULT_PROFILE_NAME, "Sennheiser · HD 600", "Old EQ", "Old gear"]);
  const y = saved() as any;
  y.profiles.splice(1, 1); y.gearProfiles.splice(1, 1);
  expect(names(cleanSettings(y))).toEqual([DEFAULT_PROFILE_NAME]);
});

test("gear that is exact again later is remembered from older versions", () => {
  const old = structuredClone(DEFAULT_SETTINGS) as any;
  old.gearProfiles = [{ id: "gear1", name: "My gear", gear: old.gear, markers: old.markers, volumeWarnPercent: 60 }]; old.gearProfileId = "gear1";
  expect(cleanSettings(old, ["gear1"]).gear.exactLater).toBe(true);
  expect(cleanSettings(old, ["other"]).gear.exactLater).toBeUndefined();
});
