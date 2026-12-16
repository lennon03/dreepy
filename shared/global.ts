// Global mode (docs/next/GLOBAL.md): Dreepy's gain and EQ on all system sound, written into the user's EQ software by a helper.
// TypeScript keeps the only copy of the level and EQ math and samples it into a GlobalTable; the helpers (C# on Windows,
// the Linux helper) only look rows up and interpolate. The pure functions here are shared by both, and
// helper/DreepyHelper's C# twins are checked against them by helper/global-vectors.json.
import { REFERENCE_LUFS } from "./defaults";

export const GLOBAL_MAX_FILTERS = 32;
export const GLOBAL_MAX_ROWS = 400;
export const GLOBAL_MAX_BODY = 64 * 1024; // PUT /api/global/table only
/** A write of the EQ file is only worth it when the gain or a filter moved this far (dB). */
export const GLOBAL_MIN_MOVE_DB = 0.3;
/** At most this many writes per second. */
export const GLOBAL_MAX_WRITES_PER_SEC = 4;

export interface GlobalFilter { type: "pk" | "lsq" | "hsq"; freq: number; q: number }

export interface GlobalTable {
  v: 1;
  referenceLufs: number;
  filters: GlobalFilter[]; // at most 32
  minDb: number;
  stepDb: number; // row i is for x = minDb + i * stepDb
  rows: number[][]; // [gainDb, responsePeakDb, gain of filter 1, gain of filter 2, ...]
}

export interface GlobalStatus {
  supported: boolean; // EQ software found
  backend: "equalizerapo" | "easyeffects" | null;
  enabled: boolean; // the user's switch
  loudness: boolean; // even out loudness (live correction)
  eq: boolean; // EQ and volume boost from the table
  active: boolean; // really applying: enabled, set up, and the output device is covered
  problem: string | null; // one plain sentence for the user, null when fine
  lufs: number | null;
  correctionDb: number;
  gainDb: number;
  peakDb: number | null;
}

/** What the EQ file is made of at one moment: the preamp (the applied gain) and the filters' gains. */
export interface GlobalRow { gainDb: number; responsePeakDb: number; filterGains: number[] }

/** A table with no rows is "no table": the same as `eq` off. */
export const FLAT_ROW: GlobalRow = { gainDb: 0, responsePeakDb: 0, filterGains: [] };

/** x = system volume dB + track loudness (LUFS) + live correction dB. Until a loudness is known: the volume plus the reference. */
export function globalX(volumeDb: number, lufs: number | null, correctionDb: number, referenceLufs = REFERENCE_LUFS): number {
  return volumeDb + (lufs === null ? referenceLufs : lufs + correctionDb);
}

/** The row for x: linear interpolation between the table's rows, the first or last row beyond its ends. */
export function lookupRow(table: GlobalTable, x: number): GlobalRow {
  const n = table.rows.length;
  if (n === 0) return FLAT_ROW;
  const pos = Math.min(n - 1, Math.max(0, (x - table.minDb) / table.stepDb));
  const i = Math.min(n - 2, Math.floor(pos));
  if (n === 1 || i < 0) return rowOf(table.rows[0]!);
  const f = pos - i, a = table.rows[i]!, b = table.rows[i + 1]!;
  return rowOf(a.map((v, k) => v + (b[k]! - v) * f));
}

const rowOf = (r: number[]): GlobalRow => ({ gainDb: r[0]!, responsePeakDb: r[1]!, filterGains: r.slice(2) });

/** gain = min(correction + row.gainDb, -peak - row.responsePeakDb): the song gain plus what is static, but never into clipping. */
export function appliedGain(correctionDb: number, row: GlobalRow, peakDb: number | null): number {
  return Math.min(correctionDb + row.gainDb, -(peakDb ?? 0) - row.responsePeakDb);
}

/** True when a write is due: any gain moved by `minMove` dB or more since the last one. */
export function movedEnough(last: number[], next: number[], minMove = GLOBAL_MIN_MOVE_DB): boolean {
  if (last.length !== next.length) return true;
  return next.some((v, i) => Math.abs(v - last[i]!) >= minMove);
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const within = (v: unknown, lo: number, hi: number): v is number => finite(v) && v >= lo && v <= hi;

/** Checks a pushed table; returns it, or a sentence saying what is wrong. The helpers apply the same limits. */
export function parseGlobalTable(raw: unknown): GlobalTable | string {
  const t = raw as Partial<GlobalTable> | null;
  if (!t || typeof t !== "object" || t.v !== 1) return "v must be 1";
  if (!within(t.referenceLufs, -40, 0)) return "referenceLufs must be -40..0";
  if (!within(t.minDb, -300, 300)) return "minDb must be -300..300";
  if (!within(t.stepDb, 0.05, 50)) return "stepDb must be 0.05..50";
  if (!Array.isArray(t.filters) || t.filters.length > GLOBAL_MAX_FILTERS) return `at most ${GLOBAL_MAX_FILTERS} filters`;
  for (const f of t.filters) {
    if (!f || typeof f !== "object" || !["pk", "lsq", "hsq"].includes(f.type)) return "filter type must be pk, lsq or hsq";
    if (!within(f.freq, 20, 20000)) return "filter freq must be 20..20000";
    if (!within(f.q, 0.1, 20)) return "filter q must be 0.1..20";
  }
  if (!Array.isArray(t.rows) || t.rows.length < 2 || t.rows.length > GLOBAL_MAX_ROWS) return `rows must be 2..${GLOBAL_MAX_ROWS}`;
  for (const r of t.rows) {
    if (!Array.isArray(r) || r.length !== 2 + t.filters.length) return "each row needs gain, peak and one gain per filter";
    if (!r.every((v) => within(v, -30, 30))) return "row gains must be -30..30";
  }
  return {
    v: 1, referenceLufs: t.referenceLufs, minDb: t.minDb, stepDb: t.stepDb,
    filters: t.filters.map((f) => ({ type: f.type, freq: f.freq, q: f.q })), rows: t.rows.map((r) => [...r]),
  };
}
