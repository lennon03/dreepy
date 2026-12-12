import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS } from "./defaults";
import type { Settings } from "./types";
import {
  combinedResponseDb, computeLevel, curveShape, filterResponseDb, interpolateCurve, logFreqs, setByEarBoost, targetShift, levelPercent, isGainCapped, shelfParts, flatAt, fullAtDbOf, capDb, percentRange, sortedMarkers,
} from "./math";

const clone = (): Settings => ({ ...structuredClone(DEFAULT_SETTINGS), markers: [] }); // no markers: no cap, flat at gear.flatAtDb
const tagged = { trackGainDb: -4, albumGainDb: -3 };

/** Settings + Windows volume that give exactly `d` dB below flat for a track tagged -4 dB. */
function atD(d: number, patch?: (s: Settings) => void) {
  const s = clone();
  patch?.(s);
  const base = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
  const win = s.gear.flatAtDb - d - base.levelDb;
  return computeLevel({ settings: s, windowsVolumeDb: win, track: tagged, sampleRate: 48000 });
}

describe("README check values", () => {
  test("AirPods bass/treble at d 5/9/15/18/25", () => {
    const want: [number, number, number][] = [[5, 1.59, 1.41], [9, 3.65, 2.74], [15, 7.5, 4.88], [18, 9.7, 6], [25, 9.7, 6]];
    for (const [d, bass, treble] of want) {
      const r = atD(d);
      expect(r.belowFlatDb).toBeCloseTo(d, 6);
      expect(r.groups[0].boostDb).toBeCloseTo(bass, 1);
      expect(r.groups[1].boostDb).toBeCloseTo(treble, 1);
    }
  });

  test("top of scale is 133.3 dB", () => {
    const r = computeLevel({ settings: clone(), windowsVolumeDb: 0, track: null, sampleRate: 48000 });
    const top = r.rows[0].db + r.rows[1].db;
    expect(top).toBeCloseTo(133.3, 1);
  });

  test("target shift is 61.0 for Kasier with the tilted target", () => {
    const read = (p: string) =>
      readFileSync(new URL(p, import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^\d/.test(l))
        .map((l) => l.split(/[,\s]+/).map(Number) as [number, number]);
    const shift = targetShift(read("../data/kasier.csv"), read("../data/targets/iem-df-tilt-0.4-bass-8.txt"));
    expect(shift).toBeCloseTo(61.0, 1);
  });
});

describe("level rows and clip cut", () => {
  test("rows add up to levelDb, with and without tags / RG modes", () => {
    for (const mode of ["off", "track", "album"] as const) {
      for (const track of [null, tagged, { trackGainDb: -4, albumGainDb: null }]) {
        const s = clone();
        s.replayGainMode = mode;
        s.gear.trimDb = 1.5;
        const r = computeLevel({ settings: s, windowsVolumeDb: -26.4, track, sampleRate: 44100 });
        expect(r.rows.reduce((a, x) => a + x.db, 0)).toBeCloseTo(r.levelDb, 9);
      }
    }
  });

  test("tagged and untagged songs total -18 in track mode", () => {
    const s = clone();
    const song = (track: any) => {
      const r = computeLevel({ settings: s, windowsVolumeDb: 0, track, sampleRate: 48000 });
      return r.rows.find((x) => x.id === "song")!.db + r.rows.find((x) => x.id === "replayGain")!.db;
    };
    expect(song(tagged)).toBeCloseTo(-18, 9);
    expect(song(null)).toBeCloseTo(-18, 9);
  });

  test("the preamp applies in every ReplayGain mode", () => {
    for (const mode of ["off", "track", "album"] as const) {
      const s = clone();
      s.replayGainMode = mode;
      const run = () => computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
      const before = run();
      s.preampDb = -6;
      expect(run().replayGainDb - before.replayGainDb).toBeCloseTo(-6, 9);
      expect(run().levelDb - before.levelDb).toBeCloseTo(-6, 9);
    }
  });

  test("clip cut cancels boost above 0 dB headroom, never positive", () => {
    const s = clone();
    s.playerVolumeDb = 0;
    s.replayGainMode = "off";
    const r = computeLevel({ settings: s, windowsVolumeDb: -60, track: null, sampleRate: 48000 });
    expect(r.peakBoostDb).toBeGreaterThan(5);
    expect(r.clipCutDb).toBeCloseTo(-r.peakBoostDb, 9);
    expect(r.finalLevelDb).toBeCloseTo(r.levelDb + r.clipCutDb, 9);
    const quiet = computeLevel({ settings: clone(), windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
    expect(quiet.clipCutDb).toBeCloseTo(0, 12);
  });

  test("switches off the EQ", () => {
    const s = clone();
    s.eqEnabled = false;
    const r = computeLevel({ settings: s, windowsVolumeDb: -60, track: tagged, sampleRate: 48000 });
    expect(r.fixed).toEqual([]);
    expect(r.peakBoostDb).toBe(0);
    expect(r.groups.every((g) => g.boostDb === 0)).toBe(true);
  });

  test("no NaN with garbage input", () => {
    const s = clone();
    (s.gear as any).trimDb = NaN;
    const r = computeLevel({ settings: s, windowsVolumeDb: NaN, track: null, sampleRate: 48000 });
    expect(Number.isFinite(r.levelDb)).toBe(true);
    expect(Number.isFinite(r.clipCutDb)).toBe(true);
  });
});

describe("Set by ear", () => {
  const quiet = { levelDb: 40, boosts: { bass: 8, treble: 4 } };
  const loud = { levelDb: 60, boosts: { bass: 1, treble: 0 } };
  test("endpoints and clamping", () => {
    expect(setByEarBoost(40, quiet, loud, "bass", 1.41)).toBeCloseTo(8, 9);
    expect(setByEarBoost(60, quiet, loud, "bass", 1.41)).toBeCloseTo(1, 9);
    expect(setByEarBoost(20, quiet, loud, "bass", 1.41)).toBeCloseTo(8, 9);
    expect(setByEarBoost(95, quiet, loud, "bass", 1.41)).toBeCloseTo(1, 9);
    expect(setByEarBoost(50, quiet, loud, "bass", 1)).toBeCloseTo(4.5, 9);
  });
  test("equal levels and missing data fall back", () => {
    expect(setByEarBoost(70, { levelDb: 70, boosts: { bass: 5 } }, { levelDb: 70, boosts: { bass: 1 } }, "bass", 1)).toBeNull();
    expect(setByEarBoost(70, quiet, loud, "nope", 1)).toBeNull();
  });
  test("override replaces the curve and scales other filters", () => {
    const s = clone();
    s.groups = [{ id: "bass", name: "Bass", curve: "steady", power: 1, fullAtDb: 30, filters: [{ freq: 20, q: 0.52, gainDb: 12.8 }, { freq: 89, q: 0.32, gainDb: 7.2 }] }];
    const r = computeLevel({ settings: s, windowsVolumeDb: -20, track: tagged, sampleRate: 48000 }, { bass: 6.4 });
    const bass = r.groups.find((g) => g.id === "bass")!;
    expect(bass.boostDb).toBeCloseTo(6.4, 9);
    expect(bass.filters[0].gainDb).toBeCloseTo(6.4, 9);
    expect(bass.filters[1].gainDb).toBeCloseTo(7.2 * 6.4 / 12.8, 9);
  });
  test("enabled setByEar is used", () => {
    const s = clone();
    s.setByEar = { enabled: true, quiet, loud, powers: {} };
    const r = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
    expect(r.levelDb).toBeGreaterThan(60); // beyond the loud end
    expect(r.groups[0].boostDb).toBeCloseTo(1, 9);
  });
});

describe("filters and helpers", () => {
  test("peaking response peaks at the centre with the gain", () => {
    const f = { freq: 1000, q: 1, gainDb: 6 };
    expect(filterResponseDb(f, 1000, 48000)).toBeCloseTo(6, 6);
    expect(Math.abs(filterResponseDb(f, 20, 48000))).toBeLessThan(0.1);
  });
  test("curve shapes", () => {
    expect(curveShape("fast", 1, 1)).toBeCloseTo(1, 9);
    expect(curveShape("steady", 1, 0.3)).toBeCloseTo(0.3, 9);
    expect(curveShape("power", 2, NaN)).toBe(0);
  });
  test("logFreqs and interpolation", () => {
    const f = logFreqs(5, 10, 1000);
    expect(f[2]).toBeCloseTo(100, 6);
    expect(interpolateCurve([[10, 0], [1000, 10]], [100])[0]).toBeCloseTo(5, 9);
  });
});

test("level as a percentage of the user's range", () => {
  const range = { minDb: 40, maxDb: 80 };
  expect(levelPercent(40, range)).toBe(0);
  expect(levelPercent(60, range)).toBe(50);
  expect(levelPercent(80, range)).toBe(100);
  expect(levelPercent(90, range)).toBe(125);
});

test("spots a gain held back by clipping protection", () => {
  expect(isGainCapped(6.02, 0.5)).toBe(true); // on the limit
  expect(isGainCapped(4, 0.5)).toBe(false); // room to spare
  expect(isGainCapped(0, 1.05)).toBe(true); // held at 0
  expect(isGainCapped(-7, 1.05)).toBe(false); // turned down anyway
  expect(isGainCapped(3, null)).toBe(false);
});

test("a measured loudness replaces the one implied by the tag", () => {
  const settings = clone();
  const level = (track: { trackGainDb: number; albumGainDb: null; loudnessLufs?: number }) =>
    computeLevel({ settings, windowsVolumeDb: 0, track, sampleRate: 48000 }).levelDb;
  expect(level({ trackGainDb: 4, albumGainDb: null, loudnessLufs: -26 })).toBeCloseTo(level({ trackGainDb: 4, albumGainDb: null }) - 4, 6);
});

test("the loudest marker caps the volume", () => {
  const s = clone();
  s.markers = [];
  const open = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
  s.markers = [{ id: "a", name: "A", db: open.levelDb - 20 }, { id: "b", name: "B", db: open.levelDb - 12 }];
  const r = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
  expect(r.capCutDb).toBeCloseTo(-12, 9);
  expect(r.levelDb).toBeCloseTo(open.levelDb - 12, 9);
  expect(r.rows.reduce((a, x) => a + x.db, 0)).toBeCloseTo(r.levelDb, 9);
  const quiet = computeLevel({ settings: s, windowsVolumeDb: -40, track: tagged, sampleRate: 48000 });
  expect(quiet.capCutDb).toBe(0);
  expect(capDb(s.markers)).toBe(open.levelDb - 12);
  expect(capDb([])).toBeNull();
  expect(sortedMarkers([s.markers[1]!, s.markers[0]!])[0]!.id).toBe("a");
});

test("percent needs two markers at different levels", () => {
  expect(percentRange([])).toBeNull();
  expect(percentRange([{ id: "a", name: "A", db: 50 }])).toBeNull();
  expect(percentRange([{ id: "a", name: "A", db: 50 }, { id: "b", name: "B", db: 50 }])).toBeNull();
  expect(percentRange([{ id: "b", name: "B", db: 70 }, { id: "a", name: "A", db: 50 }])).toEqual({ minDb: 50, maxDb: 70 });
});

test("a shelf built from three pass filters equals the RBJ shelf", () => {
  const sr = 48000;
  // complex response of the Web Audio high, band and low pass (RBJ), added with the shelf gains
  const built = (filter: Parameters<typeof shelfParts>[0], f: number) => {
    const { freq, q, gains } = shelfParts(filter, sr);
    const w0 = (2 * Math.PI * freq) / sr, c = Math.cos(w0), al = Math.sin(w0) / (2 * q), w = (2 * Math.PI * f) / sr;
    const num = [[(1 + c) / 2, -(1 + c), (1 + c) / 2], [al, 0, -al], [(1 - c) / 2, 1 - c, (1 - c) / 2]];
    const b = [0, 1, 2].map((n) => gains.reduce((a, g, k) => a + g * num[k][n], 0));
    const mag = (x: number[]) => Math.hypot(x[0] + x[1] * Math.cos(w) + x[2] * Math.cos(2 * w), x[1] * Math.sin(w) + x[2] * Math.sin(2 * w));
    return 20 * Math.log10(mag(b) / mag([1 + al, -2 * c, 1 - al]));
  };
  for (const type of ["lsq", "hsq"] as const)
    for (const gainDb of [-9, 6])
      for (const q of [0.4, 0.707, 2]) {
        const filter = { type, gainDb, q, freq: type === "lsq" ? 105 : 9000 };
        for (const f of [20, 80, 200, 1000, 6000, 12000, 20000]) expect(built(filter, f)).toBeCloseTo(filterResponseDb(filter, f, sr), 6);
      }
});

test("flat at follows a marker, or the custom number when the marker is missing", () => {
  const s = clone();
  s.markers = [{ id: "m1", name: "One", db: 70 }, { id: "m2", name: "Two", db: 78 }];
  delete s.gear.flatAtMarker;
  expect(flatAt(s)).toBe(s.gear.flatAtDb);
  s.gear.flatAtMarker = "m1";
  expect(flatAt(s)).toBe(70);
  s.gear.flatAtMarker = "m2";
  expect(flatAt(s)).toBe(78);
  s.gear.flatAtMarker = "gone";
  expect(flatAt(s)).toBe(s.gear.flatAtDb);
  s.gear.flatAtMarker = "m2";
  s.markers = [];
  expect(flatAt(s)).toBe(s.gear.flatAtDb);
});

test("full at a marker is the distance below flat, with fullAtDb as the fallback", () => {
  const s = clone();
  s.markers = [{ id: "lo", name: "Lo", db: 50 }, { id: "hi", name: "Hi", db: 70 }];
  s.gear.flatAtMarker = "hi";
  const g = { fullAtDb: 18, fullAtMarker: "lo" };
  expect(fullAtDbOf(g, s)).toBe(20);
  expect(fullAtDbOf({ fullAtDb: 18, fullAtMarker: "hi" }, s)).toBe(18); // not below flat
  expect(fullAtDbOf({ fullAtDb: 18, fullAtMarker: "gone" }, s)).toBe(18);
  expect(fullAtDbOf({ fullAtDb: 18 }, s)).toBe(18);
  // the boost is full at the marker
  s.groups = [{ id: "g", name: "G", curve: "steady", power: 1, fullAtDb: 18, fullAtMarker: "lo", filters: [{ freq: 100, q: 1, gainDb: 6 }] }];
  const r = (levelDb: number) => {
    const base = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000, noCap: true }).levelDb;
    return computeLevel({ settings: s, windowsVolumeDb: levelDb - base, track: tagged, sampleRate: 48000, noCap: true }).groups[0]!;
  };
  expect(r(50).u).toBeCloseTo(1, 9);
  expect(r(60).u).toBeCloseTo(0.5, 9);
});
