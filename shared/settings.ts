// Settings from storage, a file or another window, made safe. Pure; never throws.
import { CURVE_KINDS, PARAMS, type ParamKey } from "./boostcurves";
import { BUILTIN_ID, DEFAULT_GEAR, DEFAULT_SETTINGS, PLAYER_MIN_DB } from "./defaults";
import { cleanLab } from "./loudness/config";
import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "./magic";
import { MAX_BOOST_AMOUNT } from "./math";
import { sameContent } from "./profiles";
import { cleanSpatialMode } from "./spatial/config";
import type { CurveData, CurveParams, EarPoint, EarResult, EqProfile, Filter, Gear, GearProfile, Marker, Settings, VolumeGroup } from "./types";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const num = (x: unknown, lo: number, hi: number, other: number) => (fin(x) ? Math.min(hi, Math.max(lo, x)) : other);
const str = (x: unknown, other: string, max = 100) => (typeof x === "string" ? x.slice(0, max) : other);
const bool = (x: unknown, other: boolean) => (typeof x === "boolean" ? x : other);
const oneOf = <T extends string>(x: unknown, all: readonly T[], other: T): T => ((all as readonly unknown[]).includes(x) ? (x as T) : other);

/** The usable entries of a list. */
const list = <T>(x: unknown, max: number, clean: (x: Obj) => T | null): T[] =>
  (Array.isArray(x) ? x : []).filter(isObj).map(clean).filter((v) => v !== null).slice(0, max);
/** The same, each with an id of its own: a second one with an id gets another, so nothing is dropped for it. */
function named<T>(x: unknown, max: number, clean: (x: Obj) => T | null): (T & { id: string })[] {
  const ids = new Set<string>();
  return list(x, max, (v) => {
    const c = clean(v);
    if (!c) return null;
    let id = str(v.id, "") || "x";
    while (ids.has(id)) id += "x";
    ids.add(id);
    return { ...c, id };
  });
}

// The ranges are the widest any version wrote. What is optional and unusable goes; keys that are not known stay (a newer version's).
function filter(x: Obj): Filter | null {
  if (!fin(x.freq) || !fin(x.q) || !fin(x.gainDb)) return null;
  const f = { ...x, freq: num(x.freq, 10, 30000, 1000), q: num(x.q, 0.01, 100, 1), gainDb: num(x.gainDb, -20, 20, 0) } as Filter;
  if (f.type !== "lsq" && f.type !== "hsq") delete f.type;
  if (f.enabled !== false) delete f.enabled;
  return f;
}
const filters = (x: unknown) => list(x, 32, filter);
function params(x: Obj): CurveParams {
  const p = { ...x } as CurveParams;
  for (const k of Object.keys(PARAMS) as ParamKey[]) if (!fin(p[k])) delete p[k];
  if (Array.isArray(p.lut)) p.lut = p.lut.filter((v) => Array.isArray(v) && fin(v[0]) && fin(v[1])).map((v) => [num(v[0], 0, 1, 0), num(v[1], -1, 1, 0)]);
  else delete p.lut;
  return p;
}
const groups = (x: unknown): VolumeGroup[] => named(x, 20, (v) => {
  const g = { ...v, name: str(v.name, "Group"), curve: oneOf(v.curve, CURVE_KINDS, "power"), power: num(v.power, 0.01, 20, 1), fullAtDb: num(v.fullAtDb, 0.01, 200, 18), filters: filters(v.filters) } as Omit<VolumeGroup, "id">;
  if (isObj(v.params)) g.params = params(v.params); else delete g.params;
  if (fin(v.fullAtLevelDb)) g.fullAtLevelDb = num(v.fullAtLevelDb, -200, 400, 0); else delete g.fullAtLevelDb;
  if (typeof v.fullAtMarker !== "string") delete g.fullAtMarker;
  if (v.enabled !== false) delete g.enabled;
  return g;
});
const markers = (x: unknown): Marker[] => named(x, 20, (v) => (fin(v.db) ? { ...v, name: str(v.name, "Marker"), db: num(v.db, -300, 300, 0) } : null));
function gear(x: Obj): Gear {
  const d = DEFAULT_GEAR;
  const g = {
    ...d, ...x,
    kind: oneOf(x.kind, ["iem", "headphones", "speakers"], d.kind), iemCurveId: str(x.iemCurveId, "") || d.iemCurveId, targetCurveId: str(x.targetCurveId, "") || d.targetCurveId,
    startingGainDb: num(x.startingGainDb, 0, 300, d.startingGainDb), estimated: x.estimated === true, // absent: saved before the default gear was estimated
    maxFrom: oneOf(x.maxFrom, ["specs", "db"], "specs"), sensitivityDb: num(x.sensitivityDb, 0, 200, d.sensitivityDb!), ampVrms: num(x.ampVrms, 0.01, 100, d.ampVrms!),
    flatAtDb: num(x.flatAtDb, -100, 300, d.flatAtDb), unknown: x.unknown === true, referenceDb: fin(x.referenceDb) ? num(x.referenceDb, -300, 300, 0) : null, comfortDb: num(x.comfortDb, 50, 110, d.comfortDb),
  } as Gear;
  if (typeof g.flatAtMarker !== "string") delete g.flatAtMarker;
  const l = x.loud;
  if (isObj(l) && fin(l.gainDb) && fin(l.shiftDb)) g.loud = { systemDb: fin(l.systemDb) ? l.systemDb : null, gainDb: num(l.gainDb, -30, 30, 0), shiftDb: num(l.shiftDb, -600, 600, 0) };
  else delete g.loud;
  return g;
}
const entries = <T>(x: unknown, ok: (v: unknown) => v is T): Record<string, T> => Object.fromEntries(Object.entries(isObj(x) ? x : {}).filter((e): e is [string, T] => ok(e[1])));
const earResults = (x: unknown): EarResult[] => named(x, 30, (v) => {
  const points = list(v.points, 20, (p): EarPoint | null => (fin(p.levelDb) ? { ...p, levelDb: p.levelDb, name: str(p.name, ""), boosts: entries(p.boosts, fin) } : null)).sort((a, b) => a.levelDb - b.levelDb);
  if (points.length < 2) return null;
  const r = { ...v, at: num(v.at, 0, 8e15, 0), song: str(v.song, "", 300), names: entries(v.names, (n) => typeof n === "string"), points } as Omit<EarResult, "id">;
  if (typeof v.name !== "string") delete r.name;
  return r;
});

/**
 * Settings with every usable part of `raw` kept: a bad value takes the default, a bad entry of a list is left out. The built-in profile
 * is as this version ships it; whoever has it active and unchanged moves along, an own edit in it stays and is forked by the store.
 */
export function cleanSettings(raw: unknown): Settings {
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!isObj(raw)) return d;
  const x = raw;

  const profiles: EqProfile[] = named(x.profiles, 200, (p) => ({ ...p, name: str(p.name, "Custom"), groups: groups(p.groups), fixedFilters: filters(p.fixedFilters) }));
  const builtin = d.profiles[0]!, at = profiles.findIndex((p) => p.id === BUILTIN_ID), old = profiles[at] ?? builtin;
  if (at < 0) profiles.unshift(builtin); else profiles[at] = builtin;
  // an active profile that is not in the list: what is active counts as an edit of the built-in one, so it gets a profile again
  const own = profiles.find((p) => p.id === x.profileId && p !== builtin);
  const was = { groups: Array.isArray(x.groups) ? groups(x.groups) : (own ?? old).groups, fixedFilters: Array.isArray(x.fixedFilters) ? filters(x.fixedFilters) : (own ?? old).fixedFilters };
  const { groups: g1, fixedFilters } = !own && sameContent(was, old) ? builtin : was;

  const gearProfiles: GearProfile[] = named(x.gearProfiles, 200, (p) => ({
    ...p, name: str(p.name, "Gear"), gear: isObj(p.gear) ? gear(p.gear) : d.gear, markers: Array.isArray(p.markers) ? markers(p.markers) : d.markers, volumeWarnPercent: num(p.volumeWarnPercent, 1, 100, 60),
  }));
  let g = gearProfiles.find((p) => p.id === x.gearProfileId) ?? (isObj(x.gear) ? undefined : gearProfiles[0]);
  const now = {
    gear: isObj(x.gear) ? gear(x.gear) : (g?.gear ?? d.gear), markers: Array.isArray(x.markers) ? markers(x.markers) : (g?.markers ?? d.markers),
    volumeWarnPercent: num(x.volumeWarnPercent, 1, 100, g?.volumeWarnPercent ?? 60),
  };
  if (!g) {
    let id = str(x.gearProfileId, "") || "gear1";
    while (gearProfiles.some((p) => p.id === id)) id += "x";
    gearProfiles.push(g = { id, name: "My gear", ...now });
  }

  const s: Settings = {
    ...d, ...x, version: 1,
    // on when missing, not DEFAULT_SETTINGS' off: saved settings without a switch were heard with it on
    eqEnabled: bool(x.eqEnabled, true), fixedEnabled: bool(x.fixedEnabled, true), volumeEqEnabled: bool(x.volumeEqEnabled, true), boostAmount: num(x.boostAmount, 0, MAX_BOOST_AMOUNT, 1),
    profiles, profileId: own?.id ?? BUILTIN_ID, groups: g1, fixedFilters, earResults: earResults(x.earResults),
    gearProfiles, gearProfileId: g.id, ...now, levelUnit: oneOf(x.levelUnit, ["percent", "db"], "db"), lowMarginDb: num(x.lowMarginDb, 0, 40, 0),
    preampDb: num(x.preampDb, -30, 30, 0), abIds: [...new Set((Array.isArray(x.abIds) ? x.abIds : []).filter(fin))].slice(0, 12),
    playerVolumeDb: num(x.playerVolumeDb, PLAYER_MIN_DB, 0, d.playerVolumeDb), spatialMode: cleanSpatialMode(x.spatialMode), loudnessLab: cleanLab(x.loudnessLab), magicRefDb: num(x.magicRefDb, MAGIC_MIN_DB, MAGIC_MAX_DB, NaN),
  };
  if (!s.loudnessLab) delete s.loudnessLab;
  if (!fin(s.magicRefDb)) delete s.magicRefDb;
  return JSON.parse(JSON.stringify(s)); // nothing shared between the active values and the lists
}

/** `exactGear`: the gear profiles that get their exact specs back when the system volume is read (shared/mode.ts syncGear). */
export interface Exported { settings: Settings; curves: CurveData[]; exactGear: string[] | null }
/** What an exported file holds, or null when it is not one or not a whole one. */
export function readExport(text: string): Exported | null {
  let x: unknown;
  try { x = JSON.parse(text); } catch { return null; }
  if (!isObj(x) || x.app !== "Dreepy" || x.exportVersion !== 1) return null;
  const s = x.settings;
  if (!isObj(s) || s.version !== 1 || !isObj(s.gear) || !["profiles", "groups", "fixedFilters", "gearProfiles", "markers"].every((k) => Array.isArray(s[k]))) return null;
  const curves = list(x.curves, 200, (c): CurveData | null => {
    const points = (Array.isArray(c.points) ? c.points : []).filter((p): p is [number, number] => Array.isArray(p) && fin(p[0]) && fin(p[1]) && p[0] > 0).map((p): [number, number] => [p[0], p[1]]).sort((a, b) => a[0] - b[0]);
    return points.length < 2 || typeof c.id !== "string" ? null : { id: c.id, name: str(c.name, "Curve"), kind: oneOf(c.kind, ["iem", "target"], "iem"), builtIn: false, points };
  });
  return { settings: cleanSettings(s), curves, exactGear: Array.isArray(x.exactGear) ? x.exactGear.filter((v) => typeof v === "string") : null };
}

/** Parts that only make sense together. */
const PARTS: (keyof Settings)[][] = [["profiles", "profileId", "groups", "fixedFilters"], ["gearProfiles", "gearProfileId", "gear", "markers", "volumeWarnPercent"]];
/** Another window's settings, with the parts this window changed since both had `base`. */
export function mergeSettings(base: Partial<Settings>, mine: Settings, theirs: Settings): Settings {
  const out: Record<string, unknown> = { ...theirs };
  const alone = [...new Set([...Object.keys(mine), ...Object.keys(theirs)] as (keyof Settings)[])].filter((k) => !PARTS.flat().includes(k));
  for (const part of [...PARTS, ...alone.map((k) => [k])])
    if (part.some((k) => JSON.stringify(mine[k]) !== JSON.stringify(base[k]))) for (const k of part) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; }
  return out as unknown as Settings;
}
