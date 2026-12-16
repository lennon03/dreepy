import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-settings-"));
const { validateSettings } = await import("./settings");
const { DEFAULT_SETTINGS, DEFAULT_MARKERS, DEFAULT_PROFILE_NAME, BUILTIN_ID } = await import("../shared/defaults");

const NEW_NAME = "Custom " + DEFAULT_PROFILE_NAME;
const edited = () => { const s: any = structuredClone(DEFAULT_SETTINGS); s.fixedFilters[0].gainDb = 7; return s; };
const twice = (s: any) => { const a = validateSettings(s); expect(validateSettings(structuredClone(a))).toEqual(a); return a; };

test("a pristine built-in profile is always first, whatever is stored", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.profiles[0].groups = []; s.profiles[0].name = "x";
  const r = twice(s);
  expect(r.profiles).toEqual(DEFAULT_SETTINGS.profiles);
  expect(r.profileId).toBe(BUILTIN_ID);
});

test("the old default profile with the defaults is dropped, and the built-in becomes active", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.profiles = [{ ...s.profiles[0], id: "custom" }, { ...s.profiles[0], id: "p1", name: "Mine", fixedFilters: [] }];
  s.profileId = "custom";
  const r = twice(s);
  expect(r.profiles.map((p) => p.id)).toEqual([BUILTIN_ID, "p1"]);
  expect(r.profileId).toBe(BUILTIN_ID);
});

test("the real case: an edited old default profile is kept under a new name, still active, with the others", () => {
  const s = edited();
  s.profiles = [{ ...s.profiles[0], id: "custom", name: "Custom", fixedFilters: [] }, ...[2, 3, 4].map((n) => ({ ...s.profiles[0], id: "p" + n, name: "Custom " + n }))];
  s.profileId = "custom"; // the top level is what is used; the saved entry is behind
  const r = twice(s);
  expect(r.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, NEW_NAME, "Custom 2", "Custom 3", "Custom 4"]);
  expect(r.profileId).toBe("custom");
  expect(r.profiles[1]!.fixedFilters).toEqual(r.fixedFilters);
  expect(r.fixedFilters[0]!.gainDb).toBe(7);
});

test("the old default profile named Custom or the default name is renamed; other names stay", () => {
  for (const name of ["Custom", DEFAULT_PROFILE_NAME, "Mine"]) {
    const s = edited();
    s.profiles = [{ ...s.profiles[0], id: "custom", name, fixedFilters: [] }];
    s.profileId = "custom";
    expect(twice(s).profiles[1]!.name).toBe(name === "Mine" ? "Mine" : NEW_NAME);
  }
});

test("settings without profiles: the top level content is kept as a profile when it differs", () => {
  const s = edited();
  delete s.profiles; delete s.profileId;
  const r = twice(s);
  expect(r.profiles.map((p) => p.id)).toEqual([BUILTIN_ID, "custom"]);
  expect(r.profileId).toBe("custom");
  const d: any = structuredClone(DEFAULT_SETTINGS);
  delete d.profiles; delete d.profileId;
  expect(twice(d).profiles).toEqual(DEFAULT_SETTINGS.profiles);
});

test("the built-in active with changed content forks into a new profile; settings that load again are unchanged", () => {
  const s = edited();
  const r = twice(s);
  expect(r.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, NEW_NAME]);
  expect(r.profileId).toBe(r.profiles[1]!.id);
  expect(r.profiles[1]!.fixedFilters[0]!.gainDb).toBe(7);
  expect(r.profiles[0]!.fixedFilters).toEqual(DEFAULT_SETTINGS.fixedFilters);
});

test("up to 100 profiles", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.profiles = Array.from({ length: 100 }, (_, i) => ({ ...s.profiles[0], id: "q" + i, name: "N" + i }));
  expect(validateSettings(s).profiles.length).toBe(101);
  s.profiles.push({ ...s.profiles[0], id: "z" });
  expect(() => validateSettings(s)).toThrow();
});

test("a blank EQ is allowed, and the old setByEar key is ignored", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.profileId = "p1"; s.profiles.push({ ...s.profiles[0], id: "p1", name: "Blank", fixedFilters: [] }); s.fixedFilters = [];
  s.setByEar = { enabled: true, quiet: {}, loud: {}, powers: {} }; s.profiles[1].setByEar = 5;
  const r: any = twice(s);
  expect(r.fixedFilters).toEqual([]);
  expect("setByEar" in r).toBe(false);
  expect("setByEar" in r.profiles[1]).toBe(false);
});

const point = (levelDb: number, boosts: Record<string, number>) => ({ levelDb, marker: "low", name: "Low", boosts });
const result = (id = "r1") => ({ id, at: 1700000000000, song: "A - B", names: { bass: "Bass" }, points: [point(54, { bass: 8 }), { ...point(62, { bass: 3 }), marker: undefined }] });

test("old results with quiet and loud become points, quietest first", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  const { points, ...rest } = result();
  s.earResults = [{ ...rest, quiet: point(62, { bass: 3 }), loud: point(54, { bass: 8 }) }];
  const r = twice(s);
  expect(r.earResults[0]!.points.map((p) => p.levelDb)).toEqual([54, 62]);
  expect("quiet" in r.earResults[0]!).toBe(false);
});

test("earResults: missing is empty, results are validated and capped at 30", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  delete s.earResults;
  expect(validateSettings(s).earResults).toEqual([]);
  s.earResults = [result()];
  const r = twice(s);
  expect(r.earResults[0]).toEqual({ ...result(), points: [point(54, { bass: 8 }), { levelDb: 62, name: "Low", boosts: { bass: 3 } }] });
  s.earResults = Array.from({ length: 31 }, (_, i) => result("r" + i));
  expect(() => validateSettings(s)).toThrow();
  s.earResults = [{ ...result(), points: [point(54, { bass: 99 }), point(60, {})] }];
  expect(() => validateSettings(s)).toThrow();
  s.earResults = [{ ...result(), points: [point(54, {})] }];
  expect(() => validateSettings(s)).toThrow(); // 2 points at least
  s.earResults = [{ ...result(), points: Array.from({ length: 21 }, (_, i) => point(50 + i, {})) }];
  expect(() => validateSettings(s)).toThrow();
  s.earResults = [{ ...result(), names: { bass: 5 } }];
  expect(() => validateSettings(s)).toThrow();
  s.earResults = [{ ...result(), at: "now" }];
  expect(() => validateSettings(s)).toThrow();
});

const old = (range: unknown, gear: object = {}, extra: object = {}) => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  delete s.markers;
  s.hearingRange = range;
  s.gear = { ...s.gear, ...gear };
  delete s.gear.flatAtMarker;
  return { ...s, ...extra };
};

test("an old range becomes markers, and flat at the same marker", () => {
  const s = validateSettings(old({ minDb: 40.4, lowDb: null, midDb: 55.5, highDb: 70, maxDb: 78.2 }, { flatAtMode: "max" }, { levelUnit: "percent" }));
  expect(s.markers).toEqual([
    { id: "min", name: "Barely audible", db: 40 }, { id: "mid", name: "Mid", db: 56 },
    { id: "high", name: "High", db: 70 }, { id: "max", name: "Dangerously high", db: 78 },
  ]);
  expect(s.gear.flatAtMarker).toBe("max");
  expect(s.levelUnit).toBe("percent");
});

test("an old range without the quietest level shows dB; custom flat at has no marker", () => {
  const s = validateSettings(old({ minDb: null, maxDb: 70 }, { flatAtMode: "custom" }, { levelUnit: "percent" }));
  expect(s.markers).toEqual([{ id: "max", name: "Dangerously high", db: 70 }]);
  expect(s.levelUnit).toBe("db");
  expect(s.gear.flatAtMarker).toBeUndefined();
});

test("no old range gives the default markers; broken old values never fail", () => {
  expect(validateSettings(old(null)).markers).toEqual(DEFAULT_MARKERS);
  expect(validateSettings(old({ minDb: "x", maxDb: 1e9, midDb: NaN })).markers).toEqual(DEFAULT_MARKERS);
});

test("markers are validated", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  expect(validateSettings(s).markers).toEqual(DEFAULT_MARKERS);
  s.markers = [{ id: "a", name: "A", db: 1 }, { id: "a", name: "B", db: 2 }];
  expect(() => validateSettings(s)).toThrow();
  s.markers = [{ id: "a", name: "A", db: 999 }];
  expect(() => validateSettings(s)).toThrow();
  s.markers = [];
  expect(validateSettings(s).markers).toEqual([]);
});

test("fullAtMarker survives in groups and profiles", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.groups[0].fullAtMarker = "low";
  s.profiles.push({ ...structuredClone(s.profiles[0]), id: "p1", name: "P1" });
  s.profiles[1].groups[0].fullAtMarker = "low";
  const v = validateSettings(s);
  expect(v.groups[0]!.fullAtMarker).toBe("low");
  expect(v.profiles.find((p) => p.id === "p1")!.groups[0]!.fullAtMarker).toBe("low");
});

test("settings without gear profiles or the newer gear fields get them", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  delete s.gearProfiles; delete s.gearProfileId;
  for (const k of ["kind", "unknown", "referenceDb", "comfortDb"]) delete s.gear[k];
  s.gear.startingGainDb = 99; s.volumeWarnPercent = 45;
  const r = validateSettings(s);
  expect(r.gear).toMatchObject({ kind: "iem", unknown: false, referenceDb: null, comfortDb: 80, startingGainDb: 99 });
  expect(r.gearProfiles).toEqual([{ id: "gear1", name: "My gear", gear: r.gear, markers: r.markers, volumeWarnPercent: 45 }]);
  expect(r.gearProfileId).toBe("gear1");
});

test("gear fields and gear profiles are validated", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.gear.comfortDb = 120;
  expect(() => validateSettings(s)).toThrow();
  s.gear.comfortDb = 80; s.gear.referenceDb = 999;
  expect(() => validateSettings(s)).toThrow();
  s.gear.referenceDb = 12; s.gear.kind = "tv";
  expect(() => validateSettings(s)).toThrow();
  s.gear.kind = "speakers";
  expect(validateSettings(s).gear).toMatchObject({ kind: "speakers", referenceDb: 12 });
  s.gearProfiles[0].markers = [{ id: "a", name: "A", db: 1 }, { id: "a", name: "B", db: 2 }];
  expect(() => validateSettings(s)).toThrow();
  s.gearProfiles[0].markers = [];
  s.gearProfileId = "nope";
  expect(validateSettings(s).gearProfileId).toBe("gear1");
});

test("an old settings file still loads; removed keys are dropped", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  Object.assign(s, { replayGainMode: "album", untaggedGainDb: -3, writeTags: true });
  const r: any = validateSettings(s);
  expect("replayGainMode" in r).toBe(false);
  expect("writeTags" in r).toBe(false);
});

test("volume EQ is always on, even when old settings have it off or lack it", () => {
  const off: any = structuredClone(DEFAULT_SETTINGS);
  off.volumeEqEnabled = false;
  expect(validateSettings(off).volumeEqEnabled).toBe(true);
  delete off.volumeEqEnabled;
  expect(validateSettings(off).volumeEqEnabled).toBe(true);
});

test("a group that is off stays off and boosts nothing", async () => {
  const { computeLevel } = await import("../shared/math");
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.groups[0].enabled = false;
  const r = validateSettings(s);
  expect(r.groups.map((g) => g.enabled)).toEqual([false, undefined]);
  const live = computeLevel({ settings: r, windowsVolumeDb: -60, track: null, sampleRate: 48000 }, { bass: 5, treble: 4 });
  expect(live.groups.map((g) => g.boostDb)).toEqual([0, 4]);
  expect(live.groups[0]!.filters.every((f) => f.gainDb === 0)).toBe(true);
});

test("old sensitivity and DAC fields become the starting gain", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  delete s.gear.startingGainDb;
  Object.assign(s.gear, { sensitivityDb: 100, dacVrms: 2, dacVolumeDb: -10 });
  expect(validateSettings(s).gear.startingGainDb).toBe(96);
});

test("Magic value finder: its level is kept, checked, and optional; a fitted fork of the built-in survives a save", async () => {
  const { applyMagic, findMagicValues } = await import("../shared/magic");
  const s: any = structuredClone(DEFAULT_SETTINGS);
  expect("magicRefDb" in validateSettings(s)).toBe(false); // old files have none
  s.magicRefDb = 70;
  expect(validateSettings(s).magicRefDb).toBe(70);
  expect(() => validateSettings({ ...s, magicRefDb: 500 })).toThrow();
  expect(() => validateSettings({ ...s, magicRefDb: "75" })).toThrow();
  applyMagic(s.groups, findMagicValues(s.groups, { refDb: 75, flatDb: 67, lowDb: 40 })!);
  const r = twice(s);
  expect(r.profiles[0]!.groups).toEqual(DEFAULT_SETTINGS.groups);
  expect(r.profileId).not.toBe(BUILTIN_ID);
  expect(r.groups).toEqual(s.groups);
  expect(r.profiles.find((p) => p.id === r.profileId)!.name).toBe(NEW_NAME);
});

test("loudnessLab: absent or invalid is off, a valid one is kept with its numbers clamped", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  expect(validateSettings(s).loudnessLab).toBeUndefined();
  s.loudnessLab = { mode: "sideways" };
  expect(validateSettings(s).loudnessLab).toBeUndefined();
  s.loudnessLab = { mode: "hybrid", maxSwingDb: 99, strength: "x" };
  const lab = twice(s).loudnessLab!;
  expect(lab.mode).toBe("hybrid");
  expect(lab.maxSwingDb).toBe(12);
  expect(lab.strength).toBe(0.85);
});
