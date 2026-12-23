// Settings from storage, a file or another window, made safe. Pure; never throws.
import { CURVE_KINDS, PARAMS, type ParamKey } from "./boostcurves";
import { BUILTIN_ID, DEFAULT_GEAR, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS, PLAYER_MIN_DB } from "./defaults";
import { cleanLab } from "./loudness/config";
import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "./magic";
import { boostAmountOf, MAX_BOOST_AMOUNT } from "./math";
import { canon, CONTENT, contentOf, freeName, sameContent, foldAmount, forkBuiltin } from "./profiles";
import { cleanSpatialMode } from "./spatial/config";
import type { CurveData, CurveParams, EarPoint, EarResult, Filter, Gear, Marker, Profile, ProfileContent, Settings, VolumeGroup } from "./types";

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
  if (!g.estimated || g.exactLater !== true) delete g.exactLater;
  const l = x.loud;
  if (isObj(l) && fin(l.gainDb) && fin(l.shiftDb)) g.loud = { systemDb: fin(l.systemDb) ? l.systemDb : null, gainDb: num(l.gainDb, -30, 30, 0), shiftDb: num(l.shiftDb, -600, 600, 0), ...(l.borrowed === true ? { borrowed: true } : {}) };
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

const groupsOr = (x: unknown, other: VolumeGroup[]) => (Array.isArray(x) ? groups(x) : other);

/** The values of a profile that `x` holds in a usable form; what it lacks is left out. */
function content(x: Obj): Partial<ProfileContent> {
  const c: Partial<ProfileContent> = {};
  if (Array.isArray(x.groups)) c.groups = groups(x.groups);
  if (Array.isArray(x.fixedFilters)) c.fixedFilters = filters(x.fixedFilters);
  if (isObj(x.gear)) c.gear = gear(x.gear);
  if (Array.isArray(x.markers)) c.markers = markers(x.markers);
  if (fin(x.volumeWarnPercent)) c.volumeWarnPercent = num(x.volumeWarnPercent, 1, 100, 60);
  if (fin(x.preampDb)) c.preampDb = num(x.preampDb, -30, 30, 0);
  if (fin(x.boostAmount)) c.boostAmount = num(x.boostAmount, 0, MAX_BOOST_AMOUNT, 1);
  if (typeof x.volumeEqEnabled === "boolean") c.volumeEqEnabled = x.volumeEqEnabled;
  if (typeof x.fixedEnabled === "boolean") c.fixedEnabled = x.fixedEnabled;
  return c;
}
type Entry = Partial<ProfileContent> & { id: string; name: string };

/** The name an untouched gear profile of an older version had: it says nothing about the headphones. */
const PLAIN_GEAR = "My gear";

/**
 * Settings with every usable part of `raw` kept: a bad value takes the default, a bad entry of a list is left out. The built-in profile's
 * sound is as this version ships it; whoever has it active and unchanged moves along, an own edit in it stays and is forked by the store.
 *
 * Older versions kept two lists, EQ profiles and gear profiles. The two active ones become one profile; every other EQ profile gets the
 * active headphones, every other gear profile the active sound. The same reading takes back what an older version changed in the form
 * saved here (see `stored` in profiles.ts). `exactIds`: the gear that older versions remembered as "exact again later".
 */
export function cleanSettings(raw: unknown, exactIds: string[] = []): Settings {
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!isObj(raw)) return d;
  const x = raw;
  const returning = typeof x.savedProfileId === "string"; // this version saved it before

  const entries: Entry[] = named(x.profiles, 500, (p) => {
    const { groups: _, fixedFilters: __, gear: ___, markers: ____, volumeWarnPercent: _5, preampDb: _6, boostAmount: _7, volumeEqEnabled: _8, fixedEnabled: _9, ...rest } = p;
    return { ...rest, name: str(p.name, "Custom"), groups: groups(p.groups), fixedFilters: filters(p.fixedFilters), ...content(p) };
  });
  const lists = named(x.gearProfiles, 500, (p) => ({ ...content(p), name: str(p.name, "Gear") })) as Entry[];

  const shipped = d.profiles[0]!;
  let builtin = entries.find((p) => p.id === BUILTIN_ID);
  const oldSound = { groups: builtin?.groups ?? shipped.groups, fixedFilters: builtin?.fixedFilters ?? shipped.fixedFilters };
  if (builtin) entries.splice(entries.indexOf(builtin), 1);
  else builtin = { id: BUILTIN_ID, name: DEFAULT_PROFILE_NAME };
  Object.assign(builtin, { name: DEFAULT_PROFILE_NAME, groups: shipped.groups, fixedFilters: shipped.fixedFilters });
  entries.unshift(builtin);

  // an active profile that is not in the list: what is active counts as an edit of the built-in one, so it gets a profile again
  const own = entries.find((p) => p.id === x.profileId && p !== builtin);
  const was = { groups: groupsOr(x.groups, own?.groups ?? oldSound.groups), fixedFilters: Array.isArray(x.fixedFilters) ? filters(x.fixedFilters) : (own?.fixedFilters ?? oldSound.fixedFilters) };
  const sound = !own && sameContent(was, oldSound) ? { groups: shipped.groups, fixedFilters: shipped.fixedFilters } : was;

  const oldGear = lists.find((p) => p.id === x.gearProfileId) ?? (isObj(x.gear) ? undefined : lists[0]);
  const top = content(x), from: Partial<ProfileContent> = own ?? builtin;
  const now: ProfileContent = {
    ...sound,
    gear: top.gear ?? oldGear?.gear ?? from.gear ?? d.gear,
    markers: top.markers ?? oldGear?.markers ?? from.markers ?? d.markers,
    volumeWarnPercent: top.volumeWarnPercent ?? oldGear?.volumeWarnPercent ?? from.volumeWarnPercent ?? d.volumeWarnPercent,
    preampDb: top.preampDb ?? from.preampDb ?? 0,
    boostAmount: top.boostAmount ?? from.boostAmount ?? 1,
    // on when missing, not DEFAULT_SETTINGS' off: saved settings without a switch were heard with it on
    volumeEqEnabled: top.volumeEqEnabled ?? from.volumeEqEnabled ?? true,
    fixedEnabled: top.fixedEnabled ?? from.fixedEnabled ?? true,
  };
  const exact = (g: Gear | undefined, id: unknown) => { if (g?.estimated && typeof id === "string" && exactIds.includes(id)) g.exactLater = true; };
  exact(now.gear, x.gearProfileId ?? x.profileId);
  for (const g of lists) exact(g.gear, g.id);

  // the gear list: what an older version has as headphones
  const gearId = str(x.gearProfileId, "") || "gear1";
  let inUse = oldGear;
  if (lists.length && !inUse) lists.push(inUse = { id: lists.some((p) => p.id === gearId) ? gearId + "x" : gearId, name: PLAIN_GEAR });
  if (inUse) Object.assign(inUse, { gear: now.gear, markers: now.markers, volumeWarnPercent: now.volumeWarnPercent });

  const freeId = (id: string) => { while (entries.some((p) => p.id === id)) id += "x"; return id; };
  const add = (id: string, name: string, c: Partial<ProfileContent>) => {
    const p = { id: freeId(id), name: freeName(entries, name), ...structuredClone(now), ...structuredClone(c) };
    entries.push(p);
    return p;
  };
  let active: Entry = own ?? builtin;

  if (!returning) {
    // the first start with one kind of profile: the two that were active are one, so nothing sounds different
    if (inUse) {
      const gearName = inUse.name === PLAIN_GEAR ? "" : inUse.name;
      if (active === builtin) { if (gearName) active = add(inUse.id, gearName, {}); }
      else if (gearName && gearName !== active.name) active.name = freeName(entries, `${gearName} · ${active.name}`);
    }
    for (const g of lists) if (g !== inUse) { const { id, name, ...c } = g; add(id, name, c); }
  } else {
    for (const g of lists) {
      const { id, name, ...c } = g;
      const p = entries.find((e) => e.id === id);
      if (!p) add(id, name, c);
      else if (g === inUse || g.name === p.name) Object.assign(p, structuredClone(c));
      else if (p === builtin) { Object.assign(p, structuredClone(c)); add(id, name, c); } // its name is fixed
      else { Object.assign(p, structuredClone(c)); p.name = freeName(entries, `${name} · ${p.name}`); }
    }
  }
  for (const p of entries) Object.assign(p, { ...structuredClone(now), ...p });

  // An older version switched one of its two lists: what is in use may be no profile any more, so it gets one, and none is changed
  const switched = returning && lists.length > 0 && (x.profileId !== x.savedProfileId || x.gearProfileId !== x.savedProfileId);
  if (switched) {
    const want = canon(contentOf(now));
    const is = (p: Entry | undefined) => !!p && canon(contentOf(p as Profile)) === want;
    const found = [entries.find((p) => p.id === inUse?.id), active].find(is);
    active = found ?? add("p" + gearId, inUse && inUse.name !== active.name ? `${inUse.name} · ${active.name}` : active.name, {});
  }
  const mine: Partial<ProfileContent> = structuredClone(now);
  if (active === builtin) { delete mine.groups; delete mine.fixedFilters; }
  Object.assign(active, mine);

  const { gearProfiles: _, gearProfileId: __, savedProfileId: ___, ...rest } = x;
  const s: Settings = {
    ...d, ...rest, version: 1,
    eqEnabled: true, ...now,
    profiles: entries as Profile[], profileId: active.id, earResults: earResults(x.earResults),
    levelUnit: oneOf(x.levelUnit, ["percent", "db"], "db"), lowMarginDb: num(x.lowMarginDb, 0, 40, 0),
    abIds: [...new Set((Array.isArray(x.abIds) ? x.abIds : []).filter(fin))].slice(0, 12),
    playerVolumeDb: num(x.playerVolumeDb, PLAYER_MIN_DB, 0, d.playerVolumeDb), spatialMode: cleanSpatialMode(x.spatialMode), loudnessLab: cleanLab(x.loudnessLab), magicRefDb: num(x.magicRefDb, MAGIC_MIN_DB, MAGIC_MAX_DB, NaN),
  };
  if (!s.loudnessLab) delete s.loudnessLab;
  if (x.eqEnabled === false) effectsOff(s);
  if (s.roomOff !== true) delete s.roomOff;
  delete s.boostEase;
  if (!fin(s.magicRefDb)) delete s.magicRefDb;
  const out: Settings = JSON.parse(JSON.stringify(s)); // nothing shared between the active values and the lists
  foldAmounts(out);
  return out;
}

/** Each profile's "Amount" into its gains, once. The built-in profile's sound is not edited: in use, what it held moves to a profile of
 *  its own; not in use, its amount stays until it is. */
function foldAmounts(s: Settings) {
  for (const p of s.profiles) if (p.id !== BUILTIN_ID || boostAmountOf(p) < 0.025) foldAmount(p);
  if (s.profileId !== BUILTIN_ID) return void foldAmount(s);
  if (boostAmountOf(s) === 1 || !foldAmount(s)) return; // untouched, or it cannot
  let id = "p-amount";
  while (s.profiles.some((p) => p.id === id)) id += "x";
  forkBuiltin(s, id);
}

/** There is no switch for all effects any more: whoever had it off keeps the silence through each effect's own switch, in every profile. */
function effectsOff(s: Settings) {
  for (const c of [s, ...s.profiles]) c.fixedEnabled = c.volumeEqEnabled = false;
  if (s.loudnessLab) s.loudnessLab.mode = "off";
  s.roomOff = true; // the room file is stored elsewhere (web/core/brir.svelte.ts)
}

export interface Exported { settings: Settings; curves: CurveData[] }
/** What an exported file holds, or null when it is not one or not a whole one. */
export function readExport(text: string): Exported | null {
  let x: unknown;
  try { x = JSON.parse(text); } catch { return null; }
  if (!isObj(x) || x.app !== "Dreepy" || x.exportVersion !== 1) return null;
  const s = x.settings;
  if (!isObj(s) || s.version !== 1 || !isObj(s.gear) || !["profiles", "groups", "fixedFilters", "markers"].every((k) => Array.isArray(s[k]))) return null;
  const curves = list(x.curves, 200, (c): CurveData | null => {
    const points = (Array.isArray(c.points) ? c.points : []).filter((p): p is [number, number] => Array.isArray(p) && fin(p[0]) && fin(p[1]) && p[0] > 0).map((p): [number, number] => [p[0], p[1]]).sort((a, b) => a[0] - b[0]);
    return points.length < 2 || typeof c.id !== "string" ? null : { id: c.id, name: str(c.name, "Curve"), kind: oneOf(c.kind, ["iem", "target"], "iem"), builtIn: false, points };
  });
  // exactGear: the gear that gets its exact specs back when the system volume is read
  const exact = Array.isArray(x.exactGear) ? x.exactGear.filter((v): v is string => typeof v === "string") : [];
  return { settings: cleanSettings(s, exact), curves };
}

/** Parts that only make sense together. */
const PARTS: (keyof Settings)[][] = [["profiles", "profileId", ...CONTENT]];
/** Another window's settings, with the parts this window changed since both had `base`. */
export function mergeSettings(base: Partial<Settings>, mine: Settings, theirs: Settings): Settings {
  const out: Record<string, unknown> = { ...theirs };
  const alone = [...new Set([...Object.keys(mine), ...Object.keys(theirs)] as (keyof Settings)[])].filter((k) => !PARTS.flat().includes(k));
  for (const part of [...PARTS, ...alone.map((k) => [k])])
    if (part.some((k) => JSON.stringify(mine[k]) !== JSON.stringify(base[k]))) for (const k of part) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; }
  return out as unknown as Settings;
}
