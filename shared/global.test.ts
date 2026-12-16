import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { appliedGain, FLAT_ROW, globalX, lookupRow, movedEnough, parseGlobalTable, type GlobalTable } from "./global";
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
    bad({ rows: [[0, 0, 0], [0, 0, 0]] });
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
