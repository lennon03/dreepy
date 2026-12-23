// Helpers for the EQ page. All math comes from shared/math.ts; nothing here is a second copy.
import { boostAmountOf, curveShape, volumeCapDb, computeLevel, earFit, flatAt, fullAtDbOf, interpolateCurve, levelPercent, percentRange, sortedMarkers } from "../../shared/math";
import type { CurveData, CurveKind, EarResult, Filter, Marker, MathResult, Settings, VolumeGroup } from "../../shared/types";
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { dbToPos } from "../../shared/taper";
import { api, app, player } from "../core";
import { bit } from "../core/output.svelte";
import { preview } from "./previewState.svelte";
import { features } from "../core/platform";

export const SR = 48000;
/** Volume groups, in order. Fixed filters are blue. */
export const SERIES = ["#d9a066", "#7fb8c4", "#b795c9", "#cf8080", "#93b58a", "#c9bd78", "#8f97cf", "#a8a29a"];
export const FIXED = "#507fc4";
export const groupColor = (i: number) => SERIES[i % SERIES.length];

/** Filter types and their 18x14 line drawings. */
export const KINDS = [["pk", "Peaking"], ["lsq", "Low shelf"], ["hsq", "High shelf"]] as const;
export const KIND_ICON = { pk: "M1 12C6 12 6 2 9 2s3 10 8 10", lsq: "M1 3H5C9 3 9 11 13 11H17", hsq: "M1 11H5C9 11 9 3 13 3H17" };

/** What the server accepts. */
export const MAX_GAIN = 20, MIN_Q = 0.1, MAX_Q = 20, MIN_FREQ = 20, MAX_FREQ = 20000, MAX_FILTERS = 32;

/** "fixed" or the id of a volume group. */
export type SetId = string;
export const filtersOf = (set: SetId): Filter[] => (set === "fixed" ? app.settings.fixedFilters : (app.settings.groups.find((g) => g.id === set)?.filters ?? []));
export function change(set: SetId, fn: (f: Filter[]) => void) {
  fn(filtersOf(set));
}
const trim = (x: number, d: number) => String(+x.toFixed(d));
export const formatHz = (f: number) => (f >= 1000 ? `${trim(f / 1000, 2)} kHz` : `${Math.round(f)} Hz`);
export const formatDb = (g: number) => `${g > 0 ? "+" : ""}${trim(Math.abs(g) < 0.05 ? 0 : g, 1)} dB`;
export const formatQ = (q: number) => trim(q, 2);

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const fmt = (x: number, d = 2) => (Number.isFinite(x) ? (Math.abs(x) < 0.005 ? 0 : x).toFixed(d) : "-");
export const sgn = (x: number, d = 1) => (x > 0 ? "+" : "") + fmt(x, d);

/** The loudest marker is always this colour; the others, quietest first, cycle through OTHER. */
export const CAP_COLOR = "#b9777a";
const OTHER = ["#6f93a8", "#7fa58c", "#bfa26f", "#8a8fb5", "#b08fa8"];
/** The markers quietest first, with their colours. */
export function marksOf(markers: Marker[]) {
  const sorted = sortedMarkers(markers);
  return sorted.map((m, i) => ({ id: m.id, name: m.name, db: m.db, color: i === sorted.length - 1 ? CAP_COLOR : OTHER[i % OTHER.length]! }));
}

/** The range a percentage runs over: the quietest marker to flat (the loudest marker), whatever the gain is. A lower gain makes full volume a lower
 *  percentage; it does not move the scale, so markers, "Full at" and the playing level always mean the same number. */
export function levelRange(s: Settings): { minDb: number; maxDb: number } {
  const r = percentRange(s.markers), flat = flatAt(s);
  if (!r) return { minDb: flat - 40, maxDb: flat }; // fewer than two markers: a span to show something sane
  return flat > r.minDb ? { minDb: r.minDb, maxDb: flat } : r;
}

/** A level at the ear as shown: a percentage over levelRange. Nothing below 0 or over 100 is a volume, so those are said in words. */
export const fmtLevel = (db: number): string => { const p = Math.round(toPercent(db)); return p < 0 ? "Below 0%" : p > 100 ? "Over 100%" : `${p + 0}%`; };
/** A level in dB -> percent over levelRange, and back. */
export const toPercent = (db: number): number => levelPercent(db, levelRange(app.settings));
export function fromPercent(pct: number): number {
  const r = levelRange(app.settings);
  return r.minDb + (pct / 100) * (r.maxDb - r.minDb);
}
/** A difference between two levels, in percent points of the range (rounded up when it is a minimum to reach). */
export function fmtGap(db: number, up = false): string {
  const r = levelRange(app.settings), p = (Math.abs(db) / (r.maxDb - r.minDb)) * 100;
  return `${up ? Math.ceil(p - 1e-9) : Math.round(p)}%`;
}
/** The player volume as its slider shows it: its position, at least 1% when not muted. */
export const fmtPlayerVolume = (db: number): string => (db <= PLAYER_MIN_DB ? "Muted" : `${Math.max(1, Math.round(dbToPos(db, PLAYER_MIN_DB, 0) * 100))}%`);

/** Lowers the player volume by what the volume cap cuts now, so sound cannot jump louder when the cap lets go (another gear profile, another scale). */
export function foldCap() {
  const s = app.settings;
  s.playerVolumeDb = Math.max(PLAYER_MIN_DB, s.playerVolumeDb + Math.min(0, app.live.capCutDb));
}

/**
 * Replaces the markers without changing the sound: what refers to a marker that is gone keeps the value it had.
 * Everything is worked out before anything is changed.
 */
export function setMarkers(next: Marker[]) {
  const s = app.settings, ids = new Set(next.map((m) => m.id));
  const flat = flatAt(s);
  const gone = (id?: string) => !!id && !ids.has(id);
  const groups = [s.groups, ...s.profiles.map((p) => p.groups)].flat().filter((g) => gone(g.fullAtMarker)).map((g) => ({ g, db: clamp(fullAtDbOf(g, s), 0.01, 200) }));
  s.markers = next;
  if (gone(s.gear.flatAtMarker)) { s.gear.flatAtDb = clamp(flat, -100, 300); delete s.gear.flatAtMarker; }
  for (const { g, db } of groups) { g.fullAtDb = db; g.fullAtLevelDb = flat - db; delete g.fullAtMarker; }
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
  const settings = opts.settings ?? app.settings;
  // a what-if at a chosen level: the volume cap would move the base and give the wrong level
  const base = computeLevel({ settings, windowsVolumeDb: 0, track: player.current, sampleRate: SR, noCap: true }).levelDb;
  return computeLevel(
    { settings, windowsVolumeDb: levelDb - base, track: player.current, sampleRate: SR, noCap: true, peakDb: app.peakDb },
    opts.override ?? null,
  );
}

/** Where the graphs start: the set margin under the quietest marker (flat - 40 with no markers). */
function lowDb(): number {
  const s = app.settings, at = s.markers.map((m) => m.db);
  return at.length ? Math.min(...at) - s.lowMarginDb : flatAt(s) - 40;
}

/** Range of the preview's level slider: up to flat, or the volume cap when that is lower. Louder than flat nothing is boosted. */
export function previewRange(): [number, number] {
  const s = app.settings, hi = Math.min(volumeCapDb(s), Math.max(flatAt(s), lowDb() + 5));
  return [Math.min(lowDb(), hi - 5), hi];
}

/** Why nothing is boosted now, as the graphs say it; "" while something is. */
export const offText = () => !app.settings.eqEnabled ? "All effects are off" : !app.settings.volumeEqEnabled || boostAmountOf(app.settings) < 0.025 ? "Volume boost is off" : "";

/** Levels shown by the volume change preview: up to flat. */
export function chartRange(): [number, number] {
  const f = flatAt(app.settings);
  return [Math.min(lowDb(), f - 5), f];
}

/** The level the preview shows: the slider's, or the live one when it follows the playing volume. */
export function previewLevel(): number {
  if (preview.follow || preview.slider === null) return app.live.levelDb;
  const [lo, hi] = previewRange();
  return clamp(preview.slider, lo, hi);
}

let osTimer: ReturnType<typeof setTimeout> | null = null, osLast = 0, osPending: number | null = null;
function sendSystemVolume(db: number) {
  osPending = db;
  const run = () => {
    osTimer = null;
    if (osPending === null) return;
    const v = osPending; osPending = null; osLast = Date.now();
    api.setSystemVolume(v).catch(() => {}); // fail soft: the readout just stays where it is
  };
  if (osTimer) return; // the newest value goes out when the timer fires, which is also the final call after a drag
  osTimer = setTimeout(run, Math.max(0, 50 - (Date.now() - osLast)));
}

/** Makes the level at the ear `db` by moving the real volume: the player volume, or the system volume through the helper (at most every ~50 ms). */
export function setListeningLevel(db: number) {
  if (bit.using) return; // bit-perfect: nothing here sets the level
  const delta = db - (app.live.levelDb - app.live.capCutDb); // 1 dB of volume is 1 dB of level
  if (features.systemVolume) {
    const w = app.windowsVolume;
    if (!w.available) return;
    const next = clamp(w.db + delta, w.minDb, w.maxDb);
    app.windowsVolume = { ...w, db: next }; // at once, so a fast drag does not use a stale level; the server's reading confirms it
    sendSystemVolume(next);
  } else {
    app.settings.playerVolumeDb = clamp(app.settings.playerVolumeDb + delta, PLAYER_MIN_DB, 0);
  }
}

/** The frequency graphs draw the curves level with this: 60 dB at 500 Hz. */
export const NORM_DB = 60, NORM_HZ = 500;
export const normOffset = (iem: CurveData | null): number => (iem ? NORM_DB - interpolateCurve(iem.points, [NORM_HZ])[0]! : 0);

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

/** A marker's level stays within these: between the lowest and highest a level can be. */
export const LOW = -20, HIGH = 120;
/** Where a marker may be set: the loudest stays above the others, and the others below it. */
export function bounds(markers: Marker[], id: string): [number, number] {
  const list = sortedMarkers(markers), top = list.at(-1), second = list.at(-2);
  return top?.id === id ? [second ? second.db + 1 : LOW, HIGH] : [LOW, top ? top.db - 1 : HIGH];
}

// ----- Set by ear results -----
/** The result the volume change preview draws as dots: the one picked. null until somebody picks one, and after "None". */
export function previewEar(): EarResult | null {
  return app.settings.earResults.find((r) => r.id === preview.earId) ?? null;
}
/** The group's gain at full boost: its largest enabled filter (by size, with its sign), as computeLevel takes it. 0 when the group is off. */
export const largestGain = (g: VolumeGroup) => g.enabled === false ? 0 : g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
/** One row per group of a result (or of the dots so far): its boost at every point, the fit, and the group in the active profile (sendable: it can be put in it).
 *  The fit goes on below the quietest point, down to where the graphs start. */
export function earRows(r: Pick<EarResult, "points"> & { names?: Record<string, string> }, kind: CurveKind = preview.fitKind) {
  const s = app.settings, flat = flatAt(s), [floor] = chartRange();
  return Object.keys(r.points[0]?.boosts ?? {}).filter((id) => r.points.every((p) => id in p.boosts)).map((id) => {
    const group = s.groups.find((g) => g.id === id);
    const boosts = r.points.map((p) => p.boosts[id]!);
    const fit = earFit(r.points.map((p, i) => ({ levelDb: p.levelDb, boost: boosts[i]! })), flat, kind, floor);
    return { id, name: group?.name ?? r.names?.[id] ?? id, group, boosts, fit, sendable: !!group && !!fit && largestGain(group) !== 0 };
  });
}
export type EarRow = ReturnType<typeof earRows>[number];
/** The boost of a row's fit at `levelDb`; the group's own curve values when the fit keeps them. */
export function earFitAt(row: EarRow, levelDb: number): number {
  const fit = row.fit;
  if (!fit) return NaN;
  const g = row.group, own = { ...g?.params, exponent: g?.power ?? 1 };
  return fit.gainDb * curveShape(fit.kind, fit.power ?? own.exponent, (flatAt(app.settings) - levelDb) / fit.spanDb, fit.params ?? own);
}
/** Puts the fitted gain, curve and full at of a result into `groups`. Returns how many groups it set. */
export function applyEar(groups: VolumeGroup[], r: EarResult): number {
  const s = app.settings, flat = flatAt(s);
  let n = 0;
  for (const row of earRows(r)) {
    const g = groups.find((x) => x.id === row.id);
    if (!row.sendable || !g) continue;
    const fit = row.fit!, big = largestGain(g), level = flat - fit.spanDb;
    // "no boost" leaves a trace (0.1 dB): a group whose filters are all 0 could not be tuned again
    const gain = Math.abs(fit.gainDb) < 0.1 ? 0.1 * Math.sign(big) : fit.gainDb, step = Math.abs(fit.gainDb) < 0.1 ? 1000 : 10;
    for (const f of g.filters) f.gainDb = clamp(Math.round(((f.gainDb * gain) / big) * step) / step, -MAX_GAIN, MAX_GAIN) + 0;
    g.curve = fit.kind;
    if (fit.power !== null) g.power = fit.power;
    if (fit.params) { const { exponent: _, ...rest } = fit.params; g.params = rest; }
    const at = s.markers.find((m) => Math.abs(m.db - level) <= 0.05);
    if (at) { g.fullAtMarker = at.id; delete g.fullAtLevelDb; } else { g.fullAtLevelDb = level; delete g.fullAtMarker; }
    g.fullAtDb = fit.spanDb;
    n++;
  }
  return n;
}
/** True when this profile's groups are what the result would make them. */
export function earInUse(r: EarResult): boolean {
  const s = app.settings, next = JSON.parse(JSON.stringify(s.groups)) as VolumeGroup[];
  const canon = (gs: VolumeGroup[]) => JSON.stringify(gs.map((g) => [g.id, g.curve, g.power, Object.entries(g.params ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)), Math.round(fullAtDbOf(g, s) * 100), g.filters.map((f) => f.gainDb)]));
  return applyEar(next, r) > 0 && canon(next) === canon(s.groups) && (s.boostAmount ?? 1) === 1;
}

/** What a Set by ear result is called: its name, else the date and the song. */
export const earLabel = (r: { name?: string; at: number; song: string }) => r.name || `${(dates ??= new Intl.DateTimeFormat([], { dateStyle: "medium", timeStyle: "short" })).format(r.at)}${r.song ? ` · ${r.song}` : ""}`;
let dates: Intl.DateTimeFormat | undefined; // making one is slow

/** The boost amount in words, with the share: the slider's text. */
export const amountWord = (a: number) => (a < 0.025 ? "Off" : `${Math.round(a * 100)}%`);

/** Level at the ear that the player volume alone can reach now: from almost muted to full, at most the volume cap. */
export function reachDb(): [number, number] {
  const at0 = app.live.levelDb - app.live.capCutDb - app.settings.playerVolumeDb;
  return [at0 + PLAYER_MIN_DB + 1, Math.min(at0, volumeCapDb(app.settings))];
}
/** Moves the player volume (never the system volume) so the level at the ear is `db`, as far as it goes. */
export function setPlayerLevel(db: number) {
  const s = app.settings, at0 = app.live.levelDb - app.live.capCutDb - s.playerVolumeDb;
  s.playerVolumeDb = clamp(clamp(db, ...reachDb()) - at0, PLAYER_MIN_DB, 0);
}
