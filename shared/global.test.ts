import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS } from "./defaults";
import { computeLevel } from "./math";
import { appliedGain, buildGlobalTable, easePeak, FLAT_ROW, globalActive, globalReply, neutralLevel, originalLevel, globalX, lookupRow, movedEnough, parseGlobalTable, type GlobalTable } from "./global";
import { LiveMeter, LiveTracker } from "./liveCorrection";
import { lufsToEnergy } from "./loudness";

const V = JSON.parse(readFileSync(new URL("../helper/global-vectors.json", import.meta.url), "utf8"));
const table: GlobalTable = V.table;

describe("global table", () => {
  test("interpolates linearly and holds the ends", () => {
    expect(lookupRow(table, -60).gainDb).toBe(-3);
    expect(lookupRow(table, -55).gainDb).toBeCloseTo(-2.5, 9);
    expect(lookupRow(table, -55).filterGains).toEqual([5, 1.5, 0.75]);
    expect(lookupRow(table, -1000).gainDb).toBe(-3);
    expect(lookupRow(table, 1000).gainDb).toBe(-1.5);
    expect(lookupRow({ ...table, rows: [] }, 0)).toBe(FLAT_ROW);
  });
  test("x is the volume plus the loudness and its correction, or the reference until a loudness is known", () => {
    expect(globalX(-20, -10, -8)).toBe(-38);
    expect(globalX(-20, null, 0)).toBe(-38);
    expect(globalX(-20, null, 0, -23)).toBe(-43);
  });
  test("applied gain never goes into clipping", () => {
    const row = { gainDb: -1, responsePeakDb: 3, filterGains: [] };
    expect(appliedGain(-4, row, -2)).toBe(-5); // the song gain and the static part win
    expect(appliedGain(5, row, -1)).toBe(-2); // the clip cut wins
    expect(appliedGain(2, { gainDb: 0, responsePeakDb: 0, filterGains: [] }, null)).toBeCloseTo(0, 9); // unknown peak: 0 dBFS
  });
  test("a write is due at 0.3 dB", () => {
    expect(movedEnough([0, 1], [0.29, 1])).toBe(false);
    expect(movedEnough([0, 1], [0, 1.3])).toBe(true);
    expect(movedEnough([0], [0, 0])).toBe(true);
  });
  test("a pushed table is checked", () => {
    expect(typeof parseGlobalTable(table)).toBe("object");
    const bad = (patch: object) => expect(typeof parseGlobalTable({ ...table, ...patch })).toBe("string");
    bad({ v: 2 });
    bad({ referenceLufs: NaN });
    bad({ stepDb: 0 });
    bad({ filters: [{ type: "pk", freq: 10, q: 1 }], rows: [[0, 0, 0], [0, 0, 0]] });
    bad({ filters: [{ type: "pk", freq: 100, q: 50 }], rows: [[0, 0, 0], [0, 0, 0]] });
    bad({ rows: [[0, 0, 0, 0, 0]] });
    bad({ rows: [[0, 0, 0, 0, 99], [0, 0, 0, 0, 0]] });
    bad({ rows: [[-121, 0, 0, 0, 0], [0, 0, 0, 0, 0]] });
    bad({ rows: [[0, 0, -31, 0, 0], [0, 0, 0, 0, 0]] });
    expect(typeof parseGlobalTable({ ...table, rows: [[-100, 0, 0, 0, 0], [0, 0, 0, 0, 0]] })).toBe("object");
    bad({ rows: [[0, 0, 0], [0, 0, 0]] });
  });
});

describe("buildGlobalTable", () => {
  const settings = () => ({ ...structuredClone(DEFAULT_SETTINGS), fixedEnabled: true, preampDb: -6 });
  const built = (s = settings()) => { const t = buildGlobalTable(s); if (typeof t === "string") throw new Error(t); return t; };

  test("always passes the helper's validation, and the interpolated row is what computeLevel gives", () => {
    for (const s of [settings(), { ...settings(), preampDb: -40 }, { ...settings(), eqEnabled: false }, { ...settings(), volumeEqEnabled: false }]) {
      const t = built(s);
      expect(typeof parseGlobalTable(t)).toBe("object");
      for (const x of [-140.3, -90, -63.7, -48.2, -40, -33.3, -25.5, -18.1, -9.9, -3, 0, 7.5]) {
        const row = lookupRow(t, x);
        const r = computeLevel({ settings: { ...s, playerVolumeDb: 0 }, windowsVolumeDb: x, track: { trackGainDb: 0, loudnessLufs: 0 }, sampleRate: 48000 });
        expect(row.gainDb).toBeCloseTo(r.replayGainDb + r.capCutDb, 1);
        expect(row.responsePeakDb).toBeCloseTo(Math.max(0, r.peakBoostDb), 0);
        const want = [...s.fixedFilters.map((_, k) => r.fixed[k]?.gainDb ?? 0), ...r.groups.flatMap((g) => g.filters.map((f) => f.gainDb))];
        const got = row.filterGains;
        expect(got.length).toBe(t.filters.length);
        if (t.filters.length === want.length) got.forEach((g, k) => expect(g).toBeCloseTo(want[k]!, 0));
      }
    }
  });
  test("the song gain and the clip cut stay out of the row", () => {
    const s = settings();
    const t = built(s);
    // a quiet level (no cap): the row's gain is the preamp alone
    expect(lookupRow(t, -80).gainDb).toBeCloseTo(-6, 6);
  });
  test("the player's own volume does not change it: other apps do not go through the player", () => {
    expect(built({ ...settings(), playerVolumeDb: -30 })).toEqual(built({ ...settings(), playerVolumeDb: 0 }));
  });
  test("a low preamp gives a gain below -30 that is still valid", () => {
    const t = built({ ...settings(), preampDb: -60 });
    expect(t.rows[0]![0]).toBe(-60);
    expect(typeof parseGlobalTable(t)).toBe("object");
  });
  test("the enabled flags decide which filters have gain", () => {
    const off = built({ ...settings(), eqEnabled: false });
    expect(off.rows.every((r) => r.slice(2).every((g) => g === 0))).toBe(true);
    const on = built();
    expect(on.rows.some((r) => r.slice(2).some((g) => g !== 0))).toBe(true);
    expect(on.filters.length).toBe(settings().fixedFilters.length + settings().groups.flatMap((g) => g.filters).length);
  });
  test("more than 32 filters: those without gain go first, else a sentence", () => {
    const s = settings();
    s.fixedFilters = Array.from({ length: 30 }, (_, i) => ({ freq: 100 + i * 100, q: 1, gainDb: 0 }));
    const t = built(s);
    expect(t.filters.length).toBeLessThanOrEqual(32);
    s.fixedFilters = Array.from({ length: 40 }, (_, i) => ({ freq: 100 + i * 100, q: 1, gainDb: 2 }));
    expect(typeof buildGlobalTable(s)).toBe("string");
  });
});

describe("global mode in the apps", () => {
  test("the neutral chain has no EQ, preamp or cuts, but keeps the player volume", () => {
    const r = computeLevel({ settings: { ...structuredClone(DEFAULT_SETTINGS), preampDb: -6, playerVolumeDb: -12 }, windowsVolumeDb: -30, track: { trackGainDb: -4 }, sampleRate: 48000 });
    expect(r.groups.length + r.fixed.length).toBeGreaterThan(0);
    const n = neutralLevel(r);
    expect([n.groups.length, n.fixed.length, n.replayGainDb, n.clipCutDb, n.capCutDb, n.peakBoostDb]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(n.playerVolumeDb).toBe(-12);
    expect(neutralLevel(r, -7).replayGainDb).toBe(-7); // "Already evened out" keeps the song's gain
    expect(r.replayGainDb).not.toBe(0); // the original is untouched
  });
  test("the held peak rises at once and falls slowly", () => {
    expect(easePeak(-10, -1)).toBe(-1);
    expect(easePeak(-1, -10)).toBe(-1.25);
    expect(easePeak(-10, null)).toBe(0);
  });
  test("replies: no helper, an old one, a refusal", () => {
    expect(globalReply(0, null)).toMatchObject({ ok: false, reason: "none" });
    expect(globalReply(503, { error: "x" })).toMatchObject({ reason: "none" });
    expect(globalReply(404, null)).toMatchObject({ reason: "old" });
    expect(globalReply(501, null)).toMatchObject({ reason: "old" });
    expect(globalReply(400, { error: "bad" })).toMatchObject({ reason: "error", message: "bad" });
    expect(globalReply(200, { supported: true, active: true })).toMatchObject({ ok: true });
    expect(globalActive(null)).toBe(false);
  });
  test("the table is small enough for the 64 KB body", () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.fixedEnabled = true;
    s.fixedFilters = Array.from({ length: 24 }, (_, i) => ({ freq: 50 * 1.25 ** i, q: 1.1, gainDb: 3.37 }));
    const t = buildGlobalTable(s);
    if (typeof t === "string") throw new Error(t);
    expect(JSON.stringify(t).length).toBeLessThan(64 * 1024);
  });
});

describe("shared vectors (helper/global-vectors.json, also run by DreepyHelper.exe --self-test)", () => {
  test("the tracker follows them", () => {
    for (const s of V.tracker) {
      const t = new LiveTracker(s.reference);
      let i = 0;
      const checks = [...s.checks];
      for (const seg of s.segments) {
        for (let b = 0; b < seg.blocks; b++) {
          t.push(seg.lufs === null ? 0 : lufsToEnergy(seg.lufs));
          i++;
          if (checks.length && checks[0].at === i) {
            const c = checks.shift();
            expect([s.name, i, t.lufs]).toEqual([s.name, i, expect.closeTo(c.lufs, 6)]);
            expect([s.name, i, t.correctionDb]).toEqual([s.name, i, expect.closeTo(c.correctionDb, 6)]);
            expect(t.held).toBe(c.held);
          }
        }
      }
      expect(checks.length).toBe(0);
    }
  });
  test("the meter follows them", () => {
    for (const s of V.meter) {
      const got: number[] = [];
      const m = new LiveMeter(s.sr, (e) => got.push(e));
      const n = Math.round(s.sr * s.seconds);
      for (let from = 0, chunk = 128; from < n; from += chunk, chunk = chunk === 128 ? 480 : 128) {
        const len = Math.min(chunk, n - from), l = new Float32Array(len), r = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          l[i] = s.ampL * Math.sin((2 * Math.PI * s.freqL * (from + i)) / s.sr);
          r[i] = s.ampR * Math.sin((2 * Math.PI * s.freqR * (from + i)) / s.sr);
        }
        m.process([l, r]);
      }
      expect(got.length).toBe(s.energies.length);
      got.forEach((e, i) => expect(Math.abs(e - s.energies[i]) / s.energies[i]).toBeLessThan(1e-6));
    }
  });
  test("the lookups and the applied gains follow them", () => {
    for (const l of V.lookups) {
      const row = lookupRow(table, l.x);
      [row.gainDb, row.responsePeakDb, ...row.filterGains].forEach((v, i) => expect(v).toBeCloseTo(l.row[i], 6));
    }
    for (const a of V.applied) expect(appliedGain(a.correction, { gainDb: a.row[0], responsePeakDb: a.row[1], filterGains: [] }, a.peakDb)).toBeCloseTo(a.expected, 6);
  });
});

test("Hold for original: the filters go flat in place and nothing gets louder than the clip rule allows", () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.playerVolumeDb = -30; s.fixedEnabled = true; s.fixedFilters = [{ freq: 3000, q: 1, gainDb: 6 }];
  const r = computeLevel({ settings: s, track: { trackGainDb: 8 }, windowsVolumeDb: 0, sampleRate: 48000 });
  const o = originalLevel(r);
  expect(o.fixed.length).toBe(r.fixed.length);
  expect([...o.fixed, ...o.groups.flatMap((g) => g.filters)].every((f) => f.gainDb === 0)).toBe(true);
  expect([o.replayGainDb, o.clipCutDb, o.capCutDb]).toEqual([r.replayGainDb, r.clipCutDb, r.capCutDb]);
  expect(o.replayGainDb + o.clipCutDb + s.playerVolumeDb + o.capCutDb).toBeLessThanOrEqual(1e-9);
  expect(r.fixed[0]!.gainDb).toBe(6); // the given result is left as it was
});
