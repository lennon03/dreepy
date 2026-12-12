// Helpers for the EQ page. All math comes from shared/math.ts; nothing here is a second copy.
import { computeLevel, levelPercent } from "../../shared/math";
import type { CurveData, Filter, HearingRange, MathResult, Settings } from "../../shared/types";
import { api, app, player } from "../core";

export const SR = 48000;
/** Volume groups, in order. Fixed filters are blue. */
export const SERIES = ["#e0a458", "#63c58d", "#c792ea", "#ff7b9c", "#5fd1d1", "#e6d36a", "#d98f6c", "#9aa3c7"];
export const FIXED = "#507fc4";
export const groupColor = (i: number) => SERIES[i % SERIES.length];

/** What the server accepts. */
export const MAX_GAIN = 20, MIN_Q = 0.1, MAX_Q = 20, MIN_FREQ = 20, MAX_FREQ = 20000, MAX_FILTERS = 32;

/** "fixed" or the id of a volume group. */
export type SetId = string;
export const filtersOf = (set: SetId): Filter[] => (set === "fixed" ? app.settings.fixedFilters : (app.settings.groups.find((g) => g.id === set)?.filters ?? []));
/** Run a change to one set; a change to a volume group makes the preset Custom. */
export function change(set: SetId, fn: (f: Filter[]) => void) {
  fn(filtersOf(set));
  if (set !== "fixed") app.settings.preset = "custom";
}
const trim = (x: number, d: number) => String(+x.toFixed(d));
export const formatHz = (f: number) => (f >= 1000 ? `${trim(f / 1000, 2)} kHz` : `${Math.round(f)} Hz`);
export const formatDb = (g: number) => `${g > 0 ? "+" : ""}${trim(Math.abs(g) < 0.05 ? 0 : g, 1)} dB`;
export const formatQ = (q: number) => trim(q, 2);

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const fmt = (x: number, d = 2) => (Number.isFinite(x) ? (Math.abs(x) < 0.005 ? 0 : x).toFixed(d) : "-");
export const sgn = (x: number, d = 1) => (x > 0 ? "+" : "") + fmt(x, d);

/** The markers of "My range", quietest first. */
export const MARKS = [
  { key: "minDb", name: "Barely audible", color: "#9aa3c7", help: "Lower the volume until you can only just follow the song." },
  { key: "lowDb", name: "Low", color: "#63c58d", help: "Raise it to a quiet level that is still enjoyable." },
  { key: "midDb", name: "Mid", color: "#62a8f0", help: "Raise it to your normal, enjoyable level." },
  { key: "highDb", name: "High", color: "#e0a458", help: "Raise it to a loud level that is still enjoyable." },
  { key: "maxDb", name: "Dangerously high", color: "#f26d6d", help: "Raise it slowly to the loudest you still enjoy and will ever allow, not the loudest possible. The player never goes past this." },
] as const;

/** The markers the user has set. */
export function marksOf(r: HearingRange) {
  return MARKS.flatMap((m) => {
    const db = r[m.key];
    return typeof db === "number" ? [{ key: m.key, name: m.name, color: m.color, db }] : [];
  });
}

/** A level at the ear as the user wants it shown: a percentage of their range, or dB. */
export function fmtLevel(db: number): string {
  const r = app.settings.hearingRange;
  const min = r?.minDb ?? null; // a percentage needs both ends
  return r && min !== null && app.settings.levelUnit === "percent" ? `${Math.round(levelPercent(db, { minDb: min, maxDb: r.maxDb }))}%` : `${fmt(db, 1)} dB`;
}

/**
 * The same computeLevel() the audio uses, but for another level at the ear.
 * The level is moved by shifting the Windows volume input, so no formula is repeated here.
 * Pure: nothing is written and no sound changes.
 */
export function atLevel(
  levelDb: number,
  opts: { settings?: Settings; override?: Record<string, number> | null } = {},
): MathResult {
  // a what-if at a chosen level: the volume cap would move the base and give the wrong level
  const settings = { ...(opts.settings ?? app.settings), hearingRange: null };
  const base = computeLevel({ settings, windowsVolumeDb: 0, track: player.current, sampleRate: SR }).levelDb;
  return computeLevel(
    { settings, windowsVolumeDb: levelDb - base, track: player.current, sampleRate: SR },
    opts.override ?? null,
  );
}

/** Range shown by the level slider and the boost chart. */
export function levelRange(): [number, number] {
  const f = Number.isFinite(app.settings.gear.flatAtDb) ? app.settings.gear.flatAtDb : 80;
  return [f - 40, f + 6];
}

const cache = new Map<string, Promise<CurveData>>();
export function loadCurve(id: string): Promise<CurveData> {
  let p = cache.get(id);
  if (!p) {
    p = api.getCurve(id);
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
}

export function logX(f: number, x0: number, w: number) {
  return x0 + (Math.log(f / 20) / Math.log(1000)) * w;
}

export function path(xs: number[], ys: number[]): string {
  let d = "";
  for (let i = 0; i < xs.length; i++) {
    if (!Number.isFinite(ys[i])) continue;
    d += (d ? "L" : "M") + xs[i].toFixed(1) + " " + ys[i].toFixed(1);
  }
  return d;
}

export function niceStep(span: number, target = 5): number {
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
}
