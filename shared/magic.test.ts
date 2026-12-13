import { describe, expect, test } from "bun:test";
import { BUILTIN_ID, DEFAULT_GROUPS, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "./defaults";
import { applyMagic, findMagicValues, iso226, loudnessCompDb, MAGIC_DEFAULT_DB } from "./magic";
import { computeLevel, flatAt } from "./math";
import { forkBuiltin } from "./profiles";
import type { Settings, VolumeGroup } from "./types";

const groups = (): VolumeGroup[] => structuredClone(DEFAULT_GROUPS);
const app3 = (flatDb = 75, lowDb = 40) => findMagicValues(groups(), { refDb: MAGIC_DEFAULT_DB, flatDb, lowDb })!;

describe("ISO 226:2003", () => {
  test("1 kHz is the phon value; values from the standard's table", () => {
    for (const p of [20, 40, 60, 80]) expect(iso226(p, [1000])[0]!).toBeCloseTo(p, 1);
    // the 40 phon contour as tabulated from the standard's formula
    const want: [number, number][] = [[20, 99.85], [31.5, 88.17], [100, 64.37], [4000, 36.65], [12500, 51.49]];
    const got = iso226(40, want.map((w) => w[0]));
    want.forEach(([, db], i) => expect(got[i]!).toBeCloseTo(db, 1));
  });

  test("compensation: nothing at and above the reference or at 1 kHz; more bass the quieter it gets", () => {
    const f = [31.5, 100, 1000, 12500];
    expect(loudnessCompDb(75, 75, f)).toEqual([0, 0, 0, 0]);
    expect(loudnessCompDb(80, 75, f)).toEqual([0, 0, 0, 0]);
    let last = 0;
    for (const L of [70, 60, 50, 40]) {
      const [bass, mid, k1, hi] = loudnessCompDb(L, 75, f);
      expect(k1!).toBeCloseTo(0, 9);
      expect(bass!).toBeGreaterThan(last);
      expect(bass!).toBeGreaterThan(mid!);
      expect(hi!).toBeGreaterThan(0);
      last = bass!;
    }
  });
});

describe("findMagicValues", () => {
  test("app3 at X = 75 with flat at 75: bass about linear to +18 dB at 40, a small treble boost", () => {
    const r = app3();
    expect(r.groups.map((g) => g.id)).toEqual(["bass", "treble"]);
    const [bass, treble] = r.groups;
    expect(bass!.gainDb).toBeCloseTo(18.2, 0);
    expect(bass!.power).toBeCloseTo(1, 1);
    expect(treble!.gainDb).toBeGreaterThan(0.5);
    expect(treble!.gainDb).toBeLessThan(3);
    for (const g of r.groups) {
      expect(g.outOffset).toBe(0);
      expect(g.fullAtDb).toBe(35);
      expect(g.fullAtLevelDb).toBe(40);
      expect(g.missDb).toBeLessThan(0.3);
      expect(g.points[0]!.levelDb).toBe(40);
      expect(g.points.at(-1)!).toEqual({ levelDb: 75, boost: 0 });
    }
  });

  test("deterministic, and the groups are not changed", () => {
    const g = groups();
    const a = findMagicValues(g, { refDb: 75, flatDb: 67, lowDb: 40 });
    expect(findMagicValues(g, { refDb: 75, flatDb: 67, lowDb: 40 })).toEqual(a);
    expect(g).toEqual(DEFAULT_GROUPS);
  });

  test("flat below the reference: the curve starts with a boost at flat (Start)", () => {
    const r = app3(67, 40);
    const bass = r.groups[0]!;
    expect(bass.outOffset).toBeGreaterThan(0.1);
    expect(bass.gainDb * bass.outOffset).toBeCloseTo(bass.points.at(-1)!.boost, 0);
  });

  test("a reference at or below the whole range asks for no boost", () => {
    const r = findMagicValues(groups(), { refDb: 40, flatDb: 75, lowDb: 40 })!;
    for (const g of r.groups) expect(g.gainDb).toBe(0);
  });

  test("groups that are off are left out; nothing to fit gives null", () => {
    const g = groups();
    g[1]!.enabled = false;
    expect(findMagicValues(g, { refDb: 75, flatDb: 75, lowDb: 40 })!.groups.map((x) => x.id)).toEqual(["bass"]);
    g[0]!.filters[0]!.enabled = false;
    expect(findMagicValues(g, { refDb: 75, flatDb: 75, lowDb: 40 })).toBeNull();
    expect(findMagicValues(groups(), { refDb: 75, flatDb: 60, lowDb: 60 })).toBeNull();
    expect(findMagicValues(groups(), { refDb: NaN, flatDb: 75, lowDb: 40 })).toBeNull();
  });
});

describe("applyMagic", () => {
  test("app3 is forked, and the boost the audio uses follows the fit", () => {
    const s: Settings = { ...structuredClone(DEFAULT_SETTINGS), markers: [] }; // no markers: flat at gear.flatAtDb, no cap
    s.gear.flatAtDb = 75; delete s.gear.flatAtMarker;
    const r = findMagicValues(s.groups, { refDb: 75, flatDb: flatAt(s), lowDb: 40 })!;
    expect(applyMagic(s.groups, r)).toBe(2);
    expect(forkBuiltin(s, "m1")).toBe(true);
    expect(s.profileId).toBe("m1");
    expect(s.profiles[0]!.id).toBe(BUILTIN_ID);
    expect(s.profiles[0]!.groups).toEqual(DEFAULT_GROUPS);
    expect(s.profiles[1]!.name).toBe("Custom " + DEFAULT_PROFILE_NAME);
    const bass = s.groups[0]!;
    expect(bass.curve).toBe("power");
    expect(bass.params).toBeUndefined();
    expect(bass.fullAtLevelDb).toBe(40);
    const base = computeLevel({ settings: s, windowsVolumeDb: 0, track: null, sampleRate: 48000, noCap: true }).levelDb;
    for (const p of r.groups[0]!.points.filter((_, i) => i % 7 === 0)) {
      const live = computeLevel({ settings: s, windowsVolumeDb: p.levelDb - base, track: null, sampleRate: 48000, noCap: true });
      expect(live.groups[0]!.boostDb).toBeCloseTo(p.boost, 0);
    }
  });

  test("other filters keep their share, Start is stored only when there is one, unknown groups are skipped", () => {
    const g = groups();
    g[0]!.filters.push({ freq: 60, q: 1, gainDb: 4.85 }); // half the largest
    g[0]!.fullAtMarker = "low";
    const r = findMagicValues(g, { refDb: 75, flatDb: 67, lowDb: 40 })!;
    r.groups.push({ ...r.groups[0]!, id: "gone" });
    expect(applyMagic(g, r)).toBe(2);
    expect(g[0]!.filters[1]!.gainDb).toBeCloseTo(g[0]!.filters[0]!.gainDb / 2, 0);
    expect(g[0]!.params?.outOffset).toBeGreaterThan(0);
    expect(g[0]!.fullAtMarker).toBeUndefined();
  });
});
