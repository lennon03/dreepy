import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS as SHIPPED, PLAYER_MIN_DB } from "./defaults";
import { KNOWN_GEAR as DEFAULT_SETTINGS } from "./test-settings";
import type { Settings } from "./types";
import {
  EAR_BEYOND_DB, combinedResponseDb, computeLevel, headroomPeakDb, MIX_PEAK_DB, unreadSystemDb, curveShape, filterResponseDb, interpolateCurve, logFreqs, earFit, targetShift, levelPercent, isGainCapped, shelfParts, flatAt, fullAtDbOf, loudestDb, volumeCapDb, percentRange, sortedMarkers,
} from "./math";

const clone = (): Settings => ({ ...structuredClone(DEFAULT_SETTINGS), markers: [], playerVolumeDb: -40 }); // no markers, player at -40 dB so the volume cap does not hold the level
const tagged = { trackGainDb: -4 };

/** Settings + Windows volume that give exactly `d` dB below flat for a track tagged -4 dB. */
function atD(d: number, patch?: (s: Settings) => void) {
  const s = clone();
  patch?.(s);
  const base = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
  const win = s.gear.flatAtDb - d - base.levelDb;
  return computeLevel({ settings: s, windowsVolumeDb: win, track: tagged, sampleRate: 48000 });
}

describe("roadmap.txt check values", () => {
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
  test("rows add up to levelDb, with and without a gain", () => {
    for (const track of [null, tagged, { trackGainDb: null }]) {
      const s = clone();
      const r = computeLevel({ settings: s, windowsVolumeDb: -26.4, track, sampleRate: 44100 });
      expect(r.rows.reduce((a, x) => a + x.db, 0)).toBeCloseTo(r.levelDb, 9);
    }
  });

  test("songs with a gain and the fallback for none total -18", () => {
    const s = clone();
    const song = (track: any) => {
      const r = computeLevel({ settings: s, windowsVolumeDb: 0, track, sampleRate: 48000 });
      return r.rows.find((x) => x.id === "song")!.db + r.rows.find((x) => x.id === "replayGain")!.db;
    };
    expect(song(tagged)).toBeCloseTo(-18, 9);
    expect(song(null)).toBeCloseTo(-18, 9);
    expect(song({ trackGainDb: null })).toBeCloseTo(-18, 9);
  });

  test("the preamp is added to the track gain", () => {
    const s = clone();
    const run = () => computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
    const before = run();
    expect(before.replayGainDb).toBeCloseTo(-4, 9);
    s.preampDb = -6;
    expect(run().replayGainDb - before.replayGainDb).toBeCloseTo(-6, 9);
    expect(run().levelDb - before.levelDb).toBeCloseTo(-6, 9);
  });

  test("clip cut cancels boost above 0 dB headroom, never positive", () => {
    const s = clone();
    s.playerVolumeDb = 0;
    s.preampDb = 8; // cancels the fallback gain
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
    (s.gear as any).startingGainDb = NaN;
    const r = computeLevel({ settings: s, windowsVolumeDb: NaN, track: null, sampleRate: 48000 });
    expect(Number.isFinite(r.levelDb)).toBe(true);
    expect(Number.isFinite(r.clipCutDb)).toBe(true);
  });
});

describe("Set by ear", () => {
  test("override replaces the curve and scales other filters", () => {
    const s = clone();
    s.groups = [{ id: "bass", name: "Bass", curve: "steady", power: 1, fullAtDb: 30, filters: [{ freq: 20, q: 0.52, gainDb: 12.8 }, { freq: 89, q: 0.32, gainDb: 7.2 }] }];
    const r = computeLevel({ settings: s, windowsVolumeDb: -20, track: tagged, sampleRate: 48000 }, { bass: 6.4 });
    const bass = r.groups.find((g) => g.id === "bass")!;
    expect(bass.boostDb).toBeCloseTo(6.4, 9);
    expect(bass.filters[0].gainDb).toBeCloseTo(6.4, 9);
    expect(bass.filters[1].gainDb).toBeCloseTo(7.2 * 6.4 / 12.8, 9);
  });
  const P = (...a: [number, number][]) => a.map(([levelDb, boost]) => ({ levelDb, boost }));
  test("earFit: two points that can be reached go through both", () => {
    const f = earFit(P([54, 9], [62, 3]), 67)!;
    expect(f.gainDb).toBeCloseTo(9, 0);
    expect(f.power).toBeCloseTo(Math.log(3 / 9) / Math.log(5 / 13), 1);
    expect(f.exact).toBe(true);
  });
  test("earFit: three points from a known curve give it back", () => {
    const pts = [54, 58, 63].map((l) => ({ levelDb: l, boost: 8 * Math.pow((67 - l) / 13, 1.8) }));
    const f = earFit(pts, 67)!;
    expect(f).toMatchObject({ gainDb: 8, power: 1.8, exact: true });
    expect(f.missDb).toBeLessThan(0.1);
  });
  test("earFit: nothing to fit gives null or keeps the power", () => {
    expect(earFit([], 67)).toBeNull();
    expect(earFit(P([54, 9]), 67)).toMatchObject({ gainDb: 9, power: null, params: null, spanDb: 13 }); // one dot: the group's own curve, through it
    expect(earFit(P([70, 9], [75, 3]), 67)).toBeNull(); // quietest at or above flat
    expect(earFit(P([54, 9], [67, 0.1]), 67)).toMatchObject({ gainDb: 9, power: null, exact: true }); // loud at flat
    expect(earFit(P([54, 9], [67, 2]), 67)).toMatchObject({ power: null, exact: false });
    expect(earFit(P([54, 0.02], [62, 0]), 67)).toMatchObject({ gainDb: 0, power: null, exact: true }); // about no boost
  });
  test("earFit: a louder boost at loud is clamped, and the miss is told", () => {
    const f = earFit(P([54, 4], [62, 8]), 67)!;
    expect(f.power).toBe(0.4);
    expect(f.exact).toBe(false);
    expect(f.missDb).toBeGreaterThan(2);
  });
  test("earFit: two near-equal dots do not make a step at flat", () => {
    for (const pts of [P([72, 5], [78, 5]), P([54, 5], [62, 5]), P([70, 5], [72, 5])]) {
      const flat = pts[0]!.levelDb >= 70 ? 90 : 67, f = earFit(pts, flat, "power", flat - 40)!;
      expect(f.power!).toBeGreaterThanOrEqual(0.4);
      expect(f.gainDb * Math.pow(1 / f.spanDb, f.power!)).toBeLessThan(2.2); // 1 dB below flat (it was 3)
      expect(f.missDb).toBeLessThan(1.2);
    }
  });
  test("earFit: enough dots may say something unusual", () => {
    const pts = [54, 57, 60, 63, 65].map((l) => ({ levelDb: l, boost: 6 * Math.pow((67 - l) / 13, 0.3) }));
    expect(earFit(pts, 67)!.missDb).toBeLessThan(0.3);
  });
  test("earFit: the boost goes on below the quietest dot, a little", () => {
    const pts = P([68, 7], [80, 2.6]), at = (f: NonNullable<ReturnType<typeof earFit>>, l: number) => f.gainDb * curveShape("power", f.power!, (90 - l) / f.spanDb, f.params!);
    const held = earFit(pts, 90)!, on = earFit(pts, 90, "power", 50)!;
    expect(held.spanDb).toBe(22);
    expect(on.spanDb).toBeGreaterThan(24);
    for (const p of pts) expect(Math.abs(at(on, p.levelDb) - p.boost)).toBeLessThan(0.3); // the dots stay where they are
    expect(at(on, 66)).toBeGreaterThan(at(on, 68));
    expect(at(on, 50)).toBeLessThanOrEqual(7 + EAR_BEYOND_DB + 0.1);
    expect(earFit(pts, 90, "power", 66)!.spanDb).toBe(24); // never past the floor
    expect(earFit(pts, 90, "power", 75)!.spanDb).toBe(22); // a floor above the quietest dot does nothing
    expect(earFit(P([68, 19], [80, 7]), 90, "power", 50)!.gainDb).toBeLessThanOrEqual(20);
  });
  test("earFit round trip through computeLevel: the boosts come back", () => {
    for (const [bq, bl] of [[9.7, 4], [6, 4], [-4, -1], [8, 0.8]] as const) {
      const s = clone();
      const flat = s.gear.flatAtDb, quiet = flat - 18, loud = flat - 7;
      const fit = earFit(P([quiet, bq], [loud, bl]), flat)!;
      expect(fit.exact).toBe(true);
      s.groups = [{ id: "g", name: "G", curve: "power", power: fit.power!, fullAtDb: flat - quiet, filters: [{ freq: 100, q: 1, gainDb: fit.gainDb }] }];
      const base = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 }).levelDb;
      const at = (lvl: number) => computeLevel({ settings: s, windowsVolumeDb: lvl - base, track: tagged, sampleRate: 48000 }).groups[0]!.boostDb;
      expect(Math.abs(at(quiet) - bq)).toBeLessThan(0.3);
      expect(Math.abs(at(loud) - bl)).toBeLessThan(0.3);
    }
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
  const level = (track: { trackGainDb: number; loudnessLufs?: number }) =>
    computeLevel({ settings, windowsVolumeDb: 0, track, sampleRate: 48000 }).levelDb;
  expect(level({ trackGainDb: 4, loudnessLufs: -26 })).toBeCloseTo(level({ trackGainDb: 4 }) - 4, 6);
});

test("the system volume warning caps the volume, not a marker", () => {
  const s = clone();
  const cap = volumeCapDb(s);
  expect(cap).toBeCloseTo(s.gear.startingGainDb + 20 * Math.log10(s.volumeWarnPercent / 100) - 18, 9);
  const open = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000, noCap: true });
  const r = computeLevel({ settings: s, windowsVolumeDb: 0, track: tagged, sampleRate: 48000 });
  expect(r.levelDb).toBeCloseTo(Math.min(open.levelDb, cap), 9);
  expect(r.rows.reduce((a, x) => a + x.db, 0)).toBeCloseTo(r.levelDb, 9);
  s.markers = [{ id: "a", name: "A", db: 10 }]; // markers do not move it
  expect(volumeCapDb(s)).toBe(cap);
  const quiet = computeLevel({ settings: s, windowsVolumeDb: -80, track: tagged, sampleRate: 48000 });
  expect(quiet.capCutDb).toBe(0);
  expect(loudestDb(s.markers)).toBe(10);
  expect(loudestDb([])).toBeNull();
  expect(sortedMarkers([{ id: "b", name: "B", db: 2 }, { id: "a", name: "A", db: 1 }])[0]!.id).toBe("a");
});

test("turning the volume down never makes it louder, whatever the preamp, song and volume groups", () => {
  // a song's gain and loudness: loud, at the reference, quiet, not measured
  const tracks = [{ trackGainDb: -10, loudnessLufs: -8 }, { trackGainDb: 0, loudnessLufs: -18 }, { trackGainDb: 10, loudnessLufs: -28 }, null];
  let capped = 0, cut = 0;
  // estimated gear at its unread system volume and at 100%, known gear at 100%
  for (const [base, windowsVolumeDb] of [[SHIPPED, unreadSystemDb(SHIPPED)], [SHIPPED, 0], [DEFAULT_SETTINGS, 0]] as const)
    for (const volumeEqEnabled of [true, false])
      for (const preampDb of [0, 3, 6])
        for (const track of tracks) {
          const s = { ...structuredClone(base), volumeEqEnabled, preampDb };
          let above = Infinity; // the output one step up
          for (let pv = 0; pv >= PLAYER_MIN_DB; pv -= 0.25) {
            const r = computeLevel({ settings: { ...s, playerVolumeDb: pv }, windowsVolumeDb, track, sampleRate: 48000 });
            const out = r.replayGainDb + r.playerVolumeDb + r.clipCutDb + r.capCutDb; // what the engine applies
            expect(out).toBeLessThanOrEqual(above + 1e-9);
            expect(out + r.peakBoostDb).toBeLessThanOrEqual(1e-9);
            expect(r.levelDb).toBeLessThanOrEqual(volumeCapDb(s) + 1e-9);
            expect(r.finalLevelDb).toBeLessThanOrEqual(volumeCapDb(s) + 1e-9);
            above = out;
            if (r.capCutDb < 0) capped++;
            if (r.clipCutDb < 0) cut++;
          }
        }
  expect(capped).toBeGreaterThan(0);
  expect(cut).toBeGreaterThan(0);
}, 30_000); // thousands of computeLevel calls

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

describe("estimated gear", () => {
  test("a song at the reference loudness is 90 dB at the system volume warning, which is also the cap", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.gear.estimated = true;
    s.volumeWarnPercent = 40;
    const r = computeLevel({ settings: { ...s, playerVolumeDb: 0 }, windowsVolumeDb: 20 * Math.log10(0.4), sampleRate: 48000, track: { trackGainDb: 0, loudnessLufs: -18 } });
    expect(r.levelDb).toBeCloseTo(90, 5);
    const loud = computeLevel({ settings: { ...s, playerVolumeDb: 0 }, windowsVolumeDb: 0, sampleRate: 48000, track: { trackGainDb: 0, loudnessLufs: -18 } });
    expect(loud.levelDb).toBeCloseTo(90, 5); // the warning level is the cap
  });
});

describe("the song's peak", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.playerVolumeDb = 0; s.preampDb = 0; s.fixedEnabled = true; s.fixedFilters = [{ freq: 3000, q: 1, gainDb: 6 }];
  const at = (peakDb: number | null | undefined, trackGainDb = 4) => computeLevel({ settings: s, track: { trackGainDb }, windowsVolumeDb: -20, sampleRate: 48000, peakDb });
  const out = (r: ReturnType<typeof at>, peak: number) => peak + r.peakBoostDb + r.replayGainDb + r.playerVolumeDb + r.capCutDb + r.clipCutDb;

  test("the loudest sample stays at or under full scale, the equalizer's own gain included", () => {
    for (const peak of [-20, -6, -0.1, 0, 1.4]) for (const gain of [-9, 0, 4, 12]) {
      const r = at(peak, gain);
      expect(out(r, peak)).toBeLessThanOrEqual(1e-9);
      if (r.clipCutDb < 0) expect(out(r, peak)).toBeCloseTo(0, 9); // and it is turned down no further than that
    }
  });
  test("a quiet song is turned down less; unknown counts as 0 dBFS", () => {
    expect(at(-8).clipCutDb).toBeGreaterThan(at(null).clipCutDb);
    expect(at(undefined).clipCutDb).toBe(at(0).clipCutDb);
    expect(at(null).clipCutDb).toBe(at(0).clipCutDb);
  });
  test("the peak does not count where it does not say what comes out", () => {
    expect(headroomPeakDb(-8)).toBe(-8);
    expect(headroomPeakDb(null)).toBe(0);
    for (const chain of [{ labGain: true }, { convolution: true }, { solo: true }]) expect(headroomPeakDb(-8, chain)).toBe(0);
  });
  test("more than two channels keep room for the mix down while the peak is not known", () => {
    expect(MIX_PEAK_DB).toBeCloseTo(7.66, 2); // L + 0.707 C + 0.707 Ls, all at full scale
    expect(headroomPeakDb(null, { multichannel: true })).toBe(MIX_PEAK_DB);
    expect(headroomPeakDb(null, { multichannel: false })).toBe(0);
    expect(headroomPeakDb(-1.5, { multichannel: true })).toBe(-1.5); // measured with the mix in it
    expect(headroomPeakDb(null, { multichannel: true, convolution: true })).toBe(MIX_PEAK_DB);
    expect(headroomPeakDb(-1.5, { multichannel: true, labGain: true })).toBe(0);
    expect(headroomPeakDb(3, { multichannel: true, labGain: true })).toBe(3);
    // a song with 0 dB ReplayGain at full volume: before +7.66 dBFS at the output, now 0
    const out = (peakDb: number) => {
      const r = computeLevel({ settings: { ...clone(), playerVolumeDb: 0, eqEnabled: false }, windowsVolumeDb: -40, track: { trackGainDb: 0 }, sampleRate: 48000, peakDb });
      return MIX_PEAK_DB + r.replayGainDb + r.playerVolumeDb + r.capCutDb + r.clipCutDb;
    };
    expect(out(headroomPeakDb(null))).toBeCloseTo(7.66, 2);
    expect(out(headroomPeakDb(null, { multichannel: true }))).toBeCloseTo(0, 6);
  });
});
