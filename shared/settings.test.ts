import { expect, test } from "bun:test";
import { BUILTIN_ID, DEFAULT_FIXED, DEFAULT_GROUPS, DEFAULT_SETTINGS } from "./defaults";
import { addProfile, duplicateProfile, forkBuiltin, stored, switchProfile, synced } from "./profiles";
import { cleanSettings, mergeSettings, readExport } from "./settings";
import type { Settings } from "./types";

/** Settings with something in every part. */
function full(): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  addProfile(s, "p1");
  s.groups[0] = { ...s.groups[0]!, curve: "lut", params: { offset: 0.1, lut: [[0, 0], [1, 1]] }, fullAtLevelDb: 41.25, enabled: false };
  s.groups[1]!.fullAtMarker = "low";
  s.fixedFilters = [{ freq: 105.5, q: 0.707, gainDb: -3.4, type: "lsq", enabled: false }];
  duplicateProfile(s, "g2");
  s.gear.referenceDb = 101.5; s.gear.unknown = true; s.preampDb = -12.5; s.boostAmount = 1.2; s.magicRefDb = 70; s.abIds = [3, 1];
  s.earResults = [{ id: "e1", at: 1, song: "A - B", names: { bass: "Bass" }, points: [{ levelDb: 50, name: "Quiet", boosts: { bass: 9 } }, { levelDb: 60, marker: "low", name: "Low", boosts: { bass: 4 } }] }];
  return synced(s);
}
const json = (x: unknown) => JSON.parse(JSON.stringify(x));

test("good settings come back unchanged, with keys of a newer version", () => {
  for (const s of [structuredClone(DEFAULT_SETTINGS), full()]) expect(cleanSettings(json(s))).toEqual(s);
  expect(cleanSettings({ ...full(), later: { a: 1 } })).toMatchObject({ later: { a: 1 } });
});

test("garbage gives the defaults", () => {
  for (const x of [null, undefined, 5, "x", []]) expect(cleanSettings(x)).toEqual(DEFAULT_SETTINGS);
  expect(cleanSettings({})).toEqual({ ...DEFAULT_SETTINGS, fixedEnabled: true, profiles: [{ ...DEFAULT_SETTINGS.profiles[0]!, fixedEnabled: true }] }); // something was saved: see below
  // every part in turn replaced by something else: never throws, and always settings the app can use
  const s = full(), keys = Object.keys(s) as (keyof Settings)[];
  for (const k of keys) for (const bad of [null, 5, "x", [null, 5, {}], { a: [] }]) {
    const c = cleanSettings({ ...json(s), [k]: bad });
    expect(cleanSettings(c)).toEqual(c);
    expect(c.profiles.some((p) => p.id === c.profileId)).toBe(true);
    if (k !== "profiles" && k !== "profileId") expect(c.profiles.map((p) => p.name)).toEqual(s.profiles.map((p) => p.name));
  }
});

test("the fixed equalizer: off on a first run, on when saved settings have no switch for it, else as saved", () => {
  expect(cleanSettings(null).fixedEnabled).toBe(false);
  const { fixedEnabled: _, ...old } = full();
  old.profiles = old.profiles.map(({ fixedEnabled: __, ...p }) => p) as typeof old.profiles; // older versions had no switch there
  expect(cleanSettings(json(old)).fixedEnabled).toBe(true);
  const file = readExport(JSON.stringify({ app: "Dreepy", exportVersion: 1, settings: old, curves: [] }));
  expect(file!.settings.fixedEnabled).toBe(true);
  for (const fixedEnabled of [true, false]) expect(cleanSettings(json({ ...old, fixedEnabled })).fixedEnabled).toBe(fixedEnabled);
});

test("only the bad part is lost", () => {
  const s = full();
  const c = cleanSettings({ ...json(s), groups: null, markers: "x", preampDb: 900, fixedFilters: [null, { freq: 100, q: 1 }, { freq: 1e9, q: 1, gainDb: -99 }] });
  expect(c.groups).toEqual(s.groups); // from the saved entry of the profile
  expect(c.markers).toEqual(s.markers);
  expect(c.preampDb).toBe(30);
  expect(c.fixedFilters).toEqual([{ freq: 30000, q: 1, gainDb: -20 }]);
});

test("what is active is kept when its profile is not in the list; ids become unique", () => {
  const s = full();
  const c = cleanSettings({ ...json(s), profiles: [s.profiles[1], s.profiles[1]], profileId: "gone" });
  expect(c.profiles.map((p) => p.id)).toEqual([BUILTIN_ID, "p1", "p1x"]);
  expect(c.gear).toEqual(s.gear);
  expect(forkBuiltin(c, "f")).toBe(true); // (the store does this)
  expect(c.profiles.at(-1)!.groups).toEqual(s.groups);
  expect(c.profiles.at(-1)!.gear).toEqual(s.gear);
});

test("a new version's built-in profile replaces the old one without a copy; an edit of it stays", () => {
  const old = structuredClone(DEFAULT_SETTINGS);
  old.groups[0]!.power = 2; old.fixedFilters.pop();
  old.profiles[0] = { ...old.profiles[0]!, groups: structuredClone(old.groups), fixedFilters: structuredClone(old.fixedFilters) };
  const c = cleanSettings(json(old));
  expect([c.groups, c.fixedFilters, forkBuiltin(c, "f")]).toEqual([DEFAULT_GROUPS, DEFAULT_FIXED, false]);
  old.groups[0]!.power = 3;
  const e = cleanSettings(json(old));
  expect(e.groups[0]!.power).toBe(3);
  expect(e.profiles[0]!.groups).toEqual(DEFAULT_GROUPS);
  expect(forkBuiltin(e, "f")).toBe(true);
});

test("an exported file is read; anything else is refused", () => {
  const curves = [{ id: "custom-a", name: "A", kind: "target", builtIn: false, points: [[100, 1], [20, 0.5]] }, { id: "bad", points: [] }];
  const file = { app: "Dreepy", exportVersion: 1, settings: stored(full()), curves, folders: ["x"] };
  const text = JSON.stringify(file);
  expect(readExport(text)).toEqual({ settings: full(), curves: [{ id: "custom-a", name: "A", kind: "target", builtIn: false, points: [[20, 0.5], [100, 1]] }] });
  for (const bad of ["", "null", "[]", text.slice(0, -40), JSON.stringify(full()), JSON.stringify({ ...file, app: "Other" }), JSON.stringify({ ...file, settings: {} }), JSON.stringify({ ...file, settings: { ...full(), profiles: null } })])
    expect(readExport(bad)).toBeNull();
});

test("two windows: what each changed stays, and an EQ is never put into another profile", () => {
  const base = full(), mine = structuredClone(base), theirs = structuredClone(base);
  theirs.lowMarginDb = 5; addProfile(theirs, "new");
  expect(mergeSettings(base, mine, theirs)).toEqual(theirs);
  mine.playerVolumeDb = -9; delete mine.magicRefDb;
  const m = mergeSettings(base, mine, theirs);
  expect([m.playerVolumeDb, m.lowMarginDb, m.profileId, "magicRefDb" in m]).toEqual([-9, 5, "new", false]);
  switchProfile(mine, BUILTIN_ID);
  const n = mergeSettings(base, mine, theirs);
  expect([n.profileId, n.groups]).toEqual([BUILTIN_ID, mine.groups]);
});
