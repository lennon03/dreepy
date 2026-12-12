import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-settings-"));
const { validateSettings } = await import("./settings");
const { DEFAULT_SETTINGS, DEFAULT_MARKERS, DEFAULT_PROFILE_NAME } = await import("../shared/defaults");

test("the profile once called Custom gets the new default name; other names stay", () => {
  const s: any = structuredClone(DEFAULT_SETTINGS);
  s.profiles = [{ ...s.profiles[0], name: "Custom" }, { ...s.profiles[0], id: "p1", name: "Custom" }, { ...s.profiles[0], id: "custom2", name: "Mine" }];
  const r = validateSettings(s);
  expect(r.profiles.map((p) => p.name)).toEqual([DEFAULT_PROFILE_NAME, "Custom", "Mine"]);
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
  s.profiles[0].groups[0].fullAtMarker = "low";
  const v = validateSettings(s);
  expect(v.groups[0]!.fullAtMarker).toBe("low");
  expect(v.profiles[0]!.groups[0]!.fullAtMarker).toBe("low");
});
