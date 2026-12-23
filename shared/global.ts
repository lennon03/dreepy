// Global mode (docs/next/GLOBAL.md): Dreepy's gain and EQ on all system sound, written into the user's EQ software by a helper.
// TypeScript keeps the only copy of the level and EQ math and samples it into a GlobalTable; the helpers (C# on Windows,
// the Linux helper) only look rows up and interpolate. The pure functions here are shared by both, and
// helper/DreepyHelper's C# twins are checked against them by helper/global-vectors.json.
import { REFERENCE_LUFS } from "./defaults";
import { computeLevel, gearBaseDb, volumeCapDb } from "./math";
import type { Convolution, ConvolutionStatus, IrUpload } from "./convolution";
import type { MathResult, Settings } from "./types";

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
  loudness: boolean; // true: measure and even out (live correction). false: "already evened out": nothing is captured, only the EQ follows the volume
  eq: boolean; // EQ and volume boost from the table (always true while loudness is false)
  active: boolean; // really applying: enabled, set up, and the output device is covered
  problem: string | null; // one plain sentence for the user, null when fine
  lufs: number | null;
  correctionDb: number;
  gainDb: number;
  peakDb: number | null;
  convolution?: ConvolutionStatus; // missing: a helper from before it
}
/** PUT /api/global. `convolution` null removes it. `convolutionHold`: a player that already renders for headphones plays; lasts IR_HOLD_MS. */
export interface GlobalPatch { enabled?: boolean; loudness?: boolean; eq?: boolean; convolution?: Convolution | null; convolutionHold?: boolean }
export type GlobalUpload = IrUpload;
export const IR_HOLD_MS = 15_000;
/** While it convolves, Equalizer APO starts the response over at every write: fewer of them. */
export const IR_MIN_MOVE_DB = 1, IR_MIN_WRITE_MS = 1000;

/** GET /api/global/output: what the EQ software was last given, exactly. Nothing is worked out again on the page. */
export interface GlobalOutput {
  backend: "equalizerapo" | "easyeffects" | null;
  on: boolean; // false: nothing filters
  secondsAgo: number | null; // since the last write
  pregain: GlobalPregain | null; // null while off
  filters: (GlobalFilter & { gainDb: number })[];
  convolution: string | null; // the file's name while it is used
  texts: { name: string; where: string; text: string }[]; // the files, or the commands
}
/** gainDb = min(correctionDb + tableDb, -songPeakDb - boostPeakDb - convPeakDb), as it was written. tableDb: the preamp and the volume limit. */
export interface GlobalPregain { gainDb: number; correctionDb: number; tableDb: number; songPeakDb: number; boostPeakDb: number; convPeakDb: number }
/** A file longer than this is cut. */
export const OUTPUT_MAX_TEXT = 32_000;

/** The helper's answer, or why there is none. */
export function outputReply(http: number, body: unknown): GlobalOutput | "none" | "old" {
  const b = body as Partial<GlobalOutput> | null;
  if (http === 200 && b && Array.isArray(b.filters) && Array.isArray(b.texts)) return b as GlobalOutput;
  return http === 0 || http === 503 ? "none" : "old"; // 404: an older helper; 400: an older extension does not pass it on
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

/** The peak the headroom is kept for: a higher one counts at once, a lower one by at most `fallDb` per tick, so the gain never jumps up inside a song. */
export function easePeak(heldDb: number, peakDb: number | null, fallDb = 0.25): number {
  return Math.max(peakDb ?? 0, heldDb - fallDb);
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
    // the gain is the preamp plus the volume cap cut, which can be far below the filters' limits
    if (!within(r[0], -120, 30)) return "row gain must be -120..30";
    if (!r.slice(1).every((v) => within(v, -30, 30))) return "row gains must be -30..30";
  }
  return {
    v: 1, referenceLufs: t.referenceLufs, minDb: t.minDb, stepDb: t.stepDb,
    filters: t.filters.map((f) => ({ type: f.type, freq: f.freq, q: f.q })), rows: t.rows.map((r) => [...r]),
  };
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const round3 = (v: number) => Math.round(v * 100) / 100; // 0.01 dB: keeps the table well under the 64 KB body limit
const TABLE_MIN_DB = -150;
const TABLE_STEP_DB = 1;

/**
 * Samples computeLevel into the table the helper looks up. x is the system volume dB plus the track loudness plus the live
 * correction, so a row is computeLevel at windowsVolumeDb = x with the player at 0 dB and a song at the reference loudness
 * (the song gain is the helper's live correction, the clip cut its `appliedGain`; both stay out of the row).
 * Row gainDb = the preamp plus the volume cap cut (the static gain of the player's chain). Filters = the fixed filters, then every
 * volume group's, in the settings' order, with the enabled flags applied by computeLevel. With more than 32 filters those without
 * gain anywhere go first; if there are still too many a sentence says so instead of a table.
 */
export function buildGlobalTable(settings: Settings): GlobalTable | string {
  // the player's own volume is not part of it: it would count against every other app, and what the player puts out is measured anyway
  const input = { settings: { ...settings, playerVolumeDb: 0 }, windowsVolumeDb: 0, track: { trackGainDb: 0, loudnessLufs: 0 }, sampleRate: 48000 };
  // from far below the quietest sound to well past the volume cap (past it the row only goes on falling, linearly)
  const capX = volumeCapDb(settings) - gearBaseDb(settings.gear, settings.volumeWarnPercent) - settings.preampDb;
  const maxDb = Math.min(TABLE_MIN_DB + (GLOBAL_MAX_ROWS - 1) * TABLE_STEP_DB, Math.max(20, Math.ceil(Number.isFinite(capX) ? capX : 0) + 10));
  const count = Math.round((maxDb - TABLE_MIN_DB) / TABLE_STEP_DB) + 1;

  const fixedFilters = settings.fixedFilters;
  const slots = [...fixedFilters, ...settings.groups.flatMap((g) => g.filters)];
  const rows: number[][] = [];
  for (let i = 0; i < count; i++) {
    const r = computeLevel({ ...input, windowsVolumeDb: TABLE_MIN_DB + i * TABLE_STEP_DB });
    // computeLevel leaves the fixed filters out when they are off, and keeps the groups' filters (at gain 0 when off)
    const gains = [
      ...fixedFilters.map((_, k) => r.fixed[k]?.gainDb ?? 0),
      ...r.groups.flatMap((g) => g.filters.map((f) => f.gainDb)),
    ];
    rows.push([
      round3(clampTo(r.replayGainDb + r.capCutDb, -120, 30)),
      round3(clampTo(r.peakBoostDb, 0, 30)),
      ...gains.map((g) => round3(clampTo(g, -30, 30))),
    ]);
  }
  let filters: GlobalFilter[] = slots.map((f) => ({
    type: f.type ?? "pk", freq: round3(clampTo(f.freq, 20, 20000)), q: round3(clampTo(f.q, 0.1, 20)),
  }));
  let keep = filters.map((_, k) => k);
  if (filters.length > GLOBAL_MAX_FILTERS) {
    keep = keep.filter((k) => rows.some((row) => row[2 + k] !== 0));
    if (keep.length > GLOBAL_MAX_FILTERS) return `Too many EQ filters for all system sound: ${keep.length} of them do something, at most ${GLOBAL_MAX_FILTERS} fit. Turn some off.`;
    filters = keep.map((k) => filters[k]!);
  }
  return { v: 1, referenceLufs: REFERENCE_LUFS, filters, minDb: TABLE_MIN_DB, stepDb: TABLE_STEP_DB, rows: rows.map((row) => [row[0]!, row[1]!, ...keep.map((k) => row[2 + k]!)]) };
}

/** What a client gets back from the helper's global routes: the status, or why not (no helper, an older one, or a refusal). */
export type GlobalReply = { ok: true; status: GlobalStatus } | { ok: false; reason: "none" | "old" | "error"; message: string };

/** Reads the helper's answer to one of the global routes; `http` 0 or 503 = nothing answered. */
export function globalReply(http: number, body: unknown): GlobalReply {
  const b = body as { error?: unknown; supported?: unknown } | null;
  if (http === 0 || http === 503) return { ok: false, reason: "none", message: "The helper is not running." };
  if (http === 404 || http === 405 || http === 501) return { ok: false, reason: "old", message: "The helper needs an update." };
  if (http >= 200 && http < 300 && b && typeof b === "object" && typeof b.supported === "boolean") return { ok: true, status: body as GlobalStatus };
  return { ok: false, reason: "error", message: b && typeof b.error === "string" ? b.error : `The helper answered ${http}.` };
}

/** Global mode really applies the gain and EQ: the player and the captured tabs must not do it a second time. */
export const globalActive = (s: GlobalStatus | null | undefined): boolean => !!s && s.active;

/**
 * The same result without the boost and the equalizer ("Hold for original"): every filter at 0 dB, everything else as it was, so
 * it is never louder than what played and no level moves. The filters stay in place, so the chain only ramps their gains.
 */
export function originalLevel(r: MathResult): MathResult {
  const flat = <T extends { gainDb: number }>(f: T): T => ({ ...f, gainDb: 0 });
  return { ...r, fixed: r.fixed.map(flat), groups: r.groups.map((g) => ({ ...g, boostDb: 0, filters: g.filters.map(flat) })), peakBoostDb: 0 };
}

/**
 * The same result with the chain made neutral: no EQ (fixed filters and groups), no preamp or song gain, no cap or clip cut. The player
 * volume (and the silence over the volume warning) stay. `songGainDb`: the song's ReplayGain, kept in "Already evened out", where the
 * helper does not touch the loudness and counts every song as evened out. The user's settings are not touched; this is only what the audio chain is given.
 */
export function neutralLevel(r: MathResult, songGainDb = 0): MathResult {
  return { ...r, groups: [], fixed: [], replayGainDb: songGainDb, clipCutDb: 0, capCutDb: 0, peakBoostDb: 0, finalLevelDb: r.levelDb };
}
