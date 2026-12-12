import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./defaults";
import { calibrate, setComfort, setUnknown, shiftLevels } from "./gear";
import { capDb, computeLevel, gearBaseDb } from "./math";
import type { Settings } from "./types";

const track = { trackGainDb: -6, loudnessLufs: null };
const level = (s: Settings, noCap = true, win = -20) => computeLevel({ settings: s, windowsVolumeDb: win, track, sampleRate: 48000, noCap });
const fresh = () => structuredClone(DEFAULT_SETTINGS);

test("gearBaseDb and the rows: the known rows, or one reference row once set up", () => {
  const s = fresh();
  expect(gearBaseDb(s.gear)).toBeCloseTo(121 + 20 * Math.log10(4.1), 9);
  s.gear.unknown = true; // not set up yet: nothing changes
  expect(gearBaseDb(s.gear)).toBeCloseTo(121 + 20 * Math.log10(4.1), 9);
  expect(level(s).rows.map((r) => r.id).slice(0, 3)).toEqual(["sensitivity", "dac", "dacVolume"]);
  s.gear.referenceDb = 100;
  expect(gearBaseDb(s.gear)).toBe(100);
  const r = level(s);
  expect(r.rows[0]).toEqual({ id: "reference", label: "Set up by ear", db: 100 });
  expect(r.rows.some((x) => x.id === "sensitivity" || x.id === "dac" || x.id === "dacVolume")).toBe(false);
  s.gear.kind = "speakers";
  s.gear.unknown = false;
  expect(level(s).rows.map((x) => x.label).slice(0, 2)).toEqual(["Speaker sensitivity", "Amp output"]);
});

test("calibrate: the loudest comfortable volume gets comfortDb, and the cap is there too", () => {
  const s = fresh();
  s.gear.comfortDb = 75;
  const at = level(s, true, -12).levelDb;
  calibrate(s, at);
  expect(s.gear.unknown).toBe(true);
  expect(level(s, true, -12).levelDb).toBeCloseTo(75, 9);
  expect(capDb(s.markers)).toBe(75);
  expect(level(s, false, -5).levelDb).toBe(75); // the cap holds it
});

test("calibrate keeps the markers' distances, and without markers only adds the cap", () => {
  const s = fresh();
  const gaps = s.markers.map((m) => m.db - s.markers[3]!.db);
  calibrate(s, 90);
  expect(s.markers.map((m) => m.db - s.markers[3]!.db)).toEqual(gaps);
  const n = fresh();
  n.markers = [];
  calibrate(n, 90);
  expect(n.markers).toEqual([{ id: "max", name: "Dangerously high", db: 80 }]);
});

test("setUnknown on and off restores the markers", () => {
  const s = fresh();
  calibrate(s, level(s, true, -12).levelDb);
  const markers = structuredClone(s.markers), flat = s.gear.flatAtDb;
  setUnknown(s, false);
  expect(gearBaseDb(s.gear)).toBeCloseTo(121 + 20 * Math.log10(4.1), 9);
  expect(s.markers).not.toEqual(markers);
  setUnknown(s, true);
  for (let i = 0; i < markers.length; i++) expect(s.markers[i]!.db).toBeCloseTo(markers[i]!.db, 1);
  expect(s.gear.flatAtDb).toBeCloseTo(flat, 1);
  // not set up: switching changes nothing
  const t = fresh();
  setUnknown(t, true);
  expect(t.markers).toEqual(DEFAULT_SETTINGS.markers);
});

test("setComfort moves the reference, and the markers in unknown mode", () => {
  const s = fresh();
  setComfort(s, 90); // not set up: only the number
  expect(s.gear.comfortDb).toBe(90);
  expect(s.gear.referenceDb).toBeNull();
  calibrate(s, 50);
  const ref = s.gear.referenceDb!;
  setComfort(s, 85);
  expect(s.gear.referenceDb).toBe(ref - 5);
  expect(capDb(s.markers)).toBe(85);
  const t = fresh();
  t.gear.referenceDb = 100; // set up, but known specs are used
  setComfort(t, 90);
  expect(t.gear.referenceDb).toBe(110);
  expect(t.markers).toEqual(DEFAULT_SETTINGS.markers);
});

test("shiftLevels rounds to 0.01", () => {
  const s = fresh();
  shiftLevels(s, 0.123456);
  expect(s.markers.find((m) => m.id === "low")!.db).toBe(54.12);
  expect(s.gear.flatAtDb).toBe(80.12);
});
