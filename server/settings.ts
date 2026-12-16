import { join } from "node:path";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { CurveParams, EarPoint, EarResult, EqProfile, Filter, Gear, GearProfile, Marker, Settings, VolumeGroup } from "../shared/types";
import { BUILTIN_ID, DEFAULT_FIXED, DEFAULT_GROUPS, DEFAULT_MARKERS, DEFAULT_GEAR, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS, PLAYER_MIN_DB, START_MAX_PLAYER_DB, ZERO_MARKER } from "../shared/defaults";
import { CURVE_KINDS, PARAMS, type ParamKey } from "../shared/boostcurves";
import { forkBuiltin, isBuiltinContent, MAX_PROFILES } from "../shared/profiles";
import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "../shared/magic";
import { cleanLab } from "../shared/loudness/config";
import { DATA_DIR } from "./config";

class Bad extends Error {}
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
function bool(x: unknown, n: string): boolean {
  if (typeof x !== "boolean") throw new Bad(`${n} must be a boolean`);
  return x;
}
function num(x: unknown, n: string, min: number, max: number, exclusiveMin = false): number {
  if (typeof x !== "number" || !Number.isFinite(x)) throw new Bad(`${n} must be a finite number`);
  if (x > max || x < min || (exclusiveMin && x === min)) throw new Bad(`${n} out of range`);
  return x;
}
function str(x: unknown, n: string, max = 200): string {
  if (typeof x !== "string" || x.length > max) throw new Bad(`${n} must be a string`);
  return x;
}
function oneOf<T extends string>(x: unknown, n: string, allowed: readonly T[]): T {
  if (typeof x !== "string" || !(allowed as readonly string[]).includes(x)) throw new Bad(`${n} invalid`);
  return x as T;
}
function arr(x: unknown, n: string, max: number): unknown[] {
  if (!Array.isArray(x) || x.length > max) throw new Bad(`${n} must be an array (max ${max})`);
  return x;
}
function filter(x: unknown, n: string): Filter {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    freq: num(x.freq, `${n}.freq`, 10, 30000),
    q: num(x.q, `${n}.q`, 0.01, 100),
    gainDb: num(x.gainDb, `${n}.gainDb`, -20, 20),
    ...(x.type === "lsq" || x.type === "hsq" ? { type: x.type } : {}),
    ...(x.enabled === false ? { enabled: false } : {}),
  };
}
function filters(x: unknown, n: string): Filter[] {
  return arr(x, n, 32).map((f, i) => filter(f, `${n}[${i}]`));
}
/** The curve's values: each within its bounds (boostcurves.ts), and a look up table of at most 32 [u, factor] points. */
function curveParams(x: unknown, n: string): CurveParams {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  const out: CurveParams = {};
  for (const [k, spec] of Object.entries(PARAMS) as [ParamKey, (typeof PARAMS)[ParamKey]][]) if (x[k] !== undefined) out[k] = num(x[k], `${n}.${k}`, spec.min, spec.max);
  if (x.lut !== undefined) out.lut = arr(x.lut, `${n}.lut`, 32).map((p, i) => {
    const a = arr(p, `${n}.lut[${i}]`, 2);
    return [num(a[0], `${n}.lut[${i}][0]`, 0, 1), num(a[1], `${n}.lut[${i}][1]`, -1, 1)] as [number, number];
  });
  return out;
}
function group(x: unknown, n: string): VolumeGroup {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    id: str(x.id, `${n}.id`, 64),
    name: str(x.name, `${n}.name`, 100),
    curve: oneOf(x.curve, `${n}.curve`, CURVE_KINDS),
    power: num(x.power, `${n}.power`, 0, 20, true),
    ...(x.params === undefined ? {} : { params: curveParams(x.params, `${n}.params`) }),
    fullAtDb: num(x.fullAtDb, `${n}.fullAtDb`, 0, 200, true),
    ...(x.fullAtLevelDb === undefined ? {} : { fullAtLevelDb: num(x.fullAtLevelDb, `${n}.fullAtLevelDb`, -200, 400, true) }),
    ...(typeof x.fullAtMarker === "string" && x.fullAtMarker.length <= 64 ? { fullAtMarker: x.fullAtMarker } : {}),
    filters: filters(x.filters, `${n}.filters`),
    ...(x.enabled === false ? { enabled: false } : {}),
  };
}
function record(x: unknown, n: string, check: (v: unknown, n: string) => number): Record<string, number> {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  const keys = Object.keys(x);
  if (keys.length > 64) throw new Bad(`${n} too large`);
  const out: Record<string, number> = {};
  for (const k of keys) {
    if (k === "__proto__") throw new Bad(`${n} bad key`);
    out[k] = check(x[k], `${n}.${k}`);
  }
  return out;
}
function earPoint(x: unknown, n: string): EarPoint {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    levelDb: num(x.levelDb, `${n}.levelDb`, -300, 300),
    ...(typeof x.marker === "string" && x.marker.length <= 64 ? { marker: x.marker } : {}),
    name: str(x.name, `${n}.name`, 100),
    boosts: record(x.boosts, `${n}.boosts`, (v, m) => num(v, m, -40, 40)),
  };
}
function earResult(x: unknown, n: string): EarResult {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  if (!isObj(x.names)) throw new Bad(`${n}.names must be an object`);
  const names = x.names, keys = Object.keys(names);
  if (keys.length > 64 || keys.includes("__proto__")) throw new Bad(`${n}.names invalid`);
  // results from before markers as steps have quiet and loud
  const raw = x.points === undefined && x.quiet !== undefined ? [x.quiet, x.loud] : arr(x.points, `${n}.points`, 20);
  const points = raw.map((v, i) => earPoint(v, `${n}.points[${i}]`)).sort((a, b) => a.levelDb - b.levelDb);
  if (points.length < 2) throw new Bad(`${n}.points needs at least 2 points`);
  return {
    id: str(x.id, `${n}.id`, 64),
    ...(x.name === undefined ? {} : { name: str(x.name, `${n}.name`, 100) }),
    at: num(x.at, `${n}.at`, 0, 1e15),
    song: str(x.song, `${n}.song`, 300),
    names: Object.fromEntries(keys.map((k) => [k, str(names[k], `${n}.names.${k}`, 100)])),
    points,
  };
}

function profile(x: unknown, n: string): EqProfile {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    id: str(x.id, `${n}.id`, 64),
    name: str(x.name, `${n}.name`, 100),
    groups: arr(x.groups, `${n}.groups`, 20).map((v, i) => group(v, `${n}.groups[${i}]`)),
    fixedFilters: filters(x.fixedFilters, `${n}.fixedFilters`),
  };
}

function markers(x: unknown, name = "markers"): Marker[] {
  const ids = new Set<string>();
  return arr(x, name, 20).map((v, i) => {
    const n = `${name}[${i}]`;
    if (!isObj(v)) throw new Bad(`${n} must be an object`);
    const id = str(v.id, `${n}.id`, 64);
    if (ids.has(id)) throw new Bad(`${n}.id is not unique`);
    ids.add(id);
    return { id, name: str(v.name, `${n}.name`, 100), db: num(v.db, `${n}.db`, -300, 300) };
  });
}

/** Settings from before free markers: the old range's levels become markers. Never throws, so an old file always loads. */
function migrateMarkers(range: unknown): { markers: Marker[]; hadMin: boolean } {
  if (!isObj(range)) return { markers: structuredClone(DEFAULT_MARKERS), hadMin: false };
  const fields: [string, string, string][] = [["min", "Barely audible", "minDb"], ["low", "Low", "lowDb"], ["mid", "Mid", "midDb"], ["high", "High", "highDb"], ["max", "Dangerously high", "maxDb"]];
  const out: Marker[] = [];
  for (const [id, name, key] of fields) {
    const v = range[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= -300 && v <= 300) out.push({ id, name, db: Math.round(v) });
  }
  return { markers: out.length ? out : structuredClone(DEFAULT_MARKERS), hadMin: out.some((m) => m.id === "min") };
}

/** Settings from before "Absolute zero" get it once, under the quietest marker. */
function addZeroMarker(list: Marker[]) {
  if (!list.length || list.length >= 20 || list.some((m) => m.id === ZERO_MARKER.id)) return;
  const quietest = Math.min(...list.map((m) => m.db));
  list.push({ ...ZERO_MARKER, db: Math.max(-300, Math.min(ZERO_MARKER.db, quietest - 6)) });
}

/** gear.flatAtMarker; settings from before it have flatAtMode "high" or "max", the ids the old range's markers now have. */
function flatMarker(g: Record<string, unknown>, list: Marker[], migrating: boolean): { flatAtMarker?: string } {
  if (typeof g.flatAtMarker === "string" && g.flatAtMarker.length <= 64) return { flatAtMarker: g.flatAtMarker };
  const old = g.flatAtMode;
  return migrating && (old === "high" || old === "max") && list.some((m) => m.id === old) ? { flatAtMarker: old } : {};
}

/** gear.startingGainDb; settings from before it have the sensitivity and DAC fields, which add up to it. */
function startingGain(g: Record<string, unknown>, n: string): number {
  if (g.startingGainDb !== undefined) return num(g.startingGainDb, `${n}.startingGainDb`, 0, 300);
  if (typeof g.sensitivityDb === "number" && g.sensitivityDb >= 0 && g.sensitivityDb <= 200) {
    const vrms = typeof g.dacVrms === "number" && g.dacVrms > 0 ? g.dacVrms : 1;
    const vol = typeof g.dacVolumeDb === "number" && Math.abs(g.dacVolumeDb) <= 120 ? g.dacVolumeDb : 0;
    const db = g.sensitivityDb + 20 * Math.log10(vrms) + vol;
    if (Number.isFinite(db)) return Math.min(300, Math.max(0, Math.round(db * 10) / 10));
  }
  return DEFAULT_GEAR.startingGainDb;
}

/** A Gear; the fields added later have defaults, so older files load. */
function gear(g: Record<string, unknown>, n: string, list: Marker[], migrating: boolean): Gear {
  return {
    kind: oneOf(g.kind ?? DEFAULT_GEAR.kind, `${n}.kind`, ["iem", "headphones", "speakers"] as const),
    iemCurveId: str(g.iemCurveId, `${n}.iemCurveId`, 100),
    targetCurveId: str(g.targetCurveId, `${n}.targetCurveId`, 100),
    startingGainDb: startingGain(g, n),
    estimated: g.estimated === undefined ? false : bool(g.estimated, `${n}.estimated`),
    maxFrom: oneOf(g.maxFrom ?? "specs", `${n}.maxFrom`, ["specs", "db"] as const),
    sensitivityDb: g.sensitivityDb === undefined ? DEFAULT_GEAR.sensitivityDb! : num(g.sensitivityDb, `${n}.sensitivityDb`, 0, 200),
    ampVrms: g.ampVrms === undefined ? DEFAULT_GEAR.ampVrms! : num(g.ampVrms, `${n}.ampVrms`, 0.01, 100),
    flatAtDb: num(g.flatAtDb, `${n}.flatAtDb`, -100, 300),
    unknown: g.unknown === undefined ? false : bool(g.unknown, `${n}.unknown`),
    referenceDb: g.referenceDb === undefined || g.referenceDb === null ? null : num(g.referenceDb, `${n}.referenceDb`, -300, 300),
    comfortDb: num(g.comfortDb ?? DEFAULT_GEAR.comfortDb, `${n}.comfortDb`, 50, 110),
    ...flatMarker(g, list, migrating),
  };
}

function gearProfile(x: unknown, n: string): GearProfile {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  if (!isObj(x.gear)) throw new Bad(`${n}.gear must be an object`);
  const list = markers(x.markers, `${n}.markers`);
  return {
    id: str(x.id, `${n}.id`, 64),
    name: str(x.name, `${n}.name`, 100),
    gear: gear(x.gear, `${n}.gear`, list, false),
    markers: list,
    volumeWarnPercent: num(x.volumeWarnPercent ?? 60, `${n}.volumeWarnPercent`, 1, 100),
  };
}

/** Returns a clean Settings or throws Error with a message. Unknown keys are dropped. */
export function validateSettings(x: unknown): Settings {
  if (!isObj(x)) throw new Bad("body must be an object");
  if (x.version !== 1) throw new Bad("version must be 1");
  const g = x.gear;
  if (!isObj(g)) throw new Bad("gear must be an object");
  const groups = arr(x.groups, "groups", 20).map((v, i) => group(v, `groups[${i}]`));
  const fixedFilters = filters(x.fixedFilters, "fixedFilters");
  let profiles = arr(x.profiles ?? [], "profiles", 100).map((v, i) => profile(v, `profiles[${i}]`));
  // settings saved before profiles: what they held becomes one profile (id "custom"), like the first profile of old
  if (!profiles.length) profiles = [{ id: "custom", name: DEFAULT_PROFILE_NAME, groups, fixedFilters }];
  let active = profiles.find((p) => p.id === x.profileId)?.id ?? profiles[0]!.id;
  // the old default profile (id "custom") is gone when it still holds the defaults, else it is kept under a new name
  const oldNames = new Set(["Custom", DEFAULT_PROFILE_NAME]);
  profiles = profiles.filter((p) => {
    if (p.id !== "custom") return true;
    const own = p.id === active ? { groups, fixedFilters } : p;
    if (isBuiltinContent(own)) { if (p.id === active) active = BUILTIN_ID; return false; }
    if (p.id === active) { p.groups = groups; p.fixedFilters = fixedFilters; }
    if (oldNames.has(p.name)) p.name = "Custom " + DEFAULT_PROFILE_NAME;
    return true;
  });
  // the built-in profile is always first and as it ships
  profiles = [{ id: BUILTIN_ID, name: DEFAULT_PROFILE_NAME, groups: structuredClone(DEFAULT_GROUPS), fixedFilters: structuredClone(DEFAULT_FIXED) }, ...profiles.filter((p) => p.id !== BUILTIN_ID)];
  const profileId = profiles.some((p) => p.id === active) ? active : BUILTIN_ID;
  const earResults = arr(x.earResults ?? [], "earResults", 30).map((v, i) => earResult(v, `earResults[${i}]`));
  let migrated: { markers: Marker[]; hadMin: boolean } | null = null;
  if (x.markers === undefined) migrated = migrateMarkers(x.hearingRange);
  const list = migrated ? migrated.markers : markers(x.markers);
  const volumeWarnPercent = num(x.volumeWarnPercent ?? 60, "volumeWarnPercent", 1, 100);
  const main = gear(g, "gear", list, migrated !== null);
  let gearProfiles = arr(x.gearProfiles ?? [], "gearProfiles", MAX_PROFILES).map((v, i) => gearProfile(v, `gearProfiles[${i}]`));
  // settings saved before gear profiles: what they held becomes the first one
  if (!gearProfiles.length) gearProfiles = [{ id: "gear1", name: "My gear", gear: structuredClone(main), markers: structuredClone(list), volumeWarnPercent }];
  if (x.lowMarginDb === undefined && !migrated) for (const m of [list, ...gearProfiles.map((p) => p.markers)]) addZeroMarker(m);
  const gearProfileId = gearProfiles.find((p) => p.id === x.gearProfileId)?.id ?? gearProfiles[0]!.id;
  const out: Settings = {
    version: 1,
    eqEnabled: bool(x.eqEnabled, "eqEnabled"),
    fixedEnabled: bool(x.fixedEnabled, "fixedEnabled"),
    volumeEqEnabled: true, // older settings may have it off, and there is no switch any more
    profiles,
    profileId,
    groups,
    fixedFilters,
    earResults,
    markers: list,
    levelUnit: migrated && !migrated.hadMin ? "db" : oneOf(x.levelUnit ?? "db", "levelUnit", ["percent", "db"] as const),
    volumeWarnPercent,
    lowMarginDb: num(x.lowMarginDb ?? 0, "lowMarginDb", 0, 40),
    gearProfiles,
    gearProfileId,
    gear: main,
    abIds: arr(x.abIds ?? [], "abIds", 12).map((v, i) => num(v, `abIds[${i}]`, 0, 1e12)).filter((v, i, a) => a.indexOf(v) === i),
    preampDb: num(x.preampDb, "preampDb", -30, 30),
    playerVolumeDb: num(x.playerVolumeDb, "playerVolumeDb", PLAYER_MIN_DB, 0),
    ...(cleanLab(x.loudnessLab) ? { loudnessLab: cleanLab(x.loudnessLab) } : {}), // experimental; absent or invalid = off
    ...(x.magicRefDb === undefined ? {} : { magicRefDb: num(x.magicRefDb, "magicRefDb", MAGIC_MIN_DB, MAGIC_MAX_DB) }),
  };
  // the built-in profile is active but its groups or filters were changed: they move to a new profile
  if (profileId === BUILTIN_ID) {
    let id = "p" + Date.now().toString(36);
    while (profiles.some((p) => p.id === id)) id += "x";
    forkBuiltin(out, id);
  }
  return out;
}

export function errorMessage(e: unknown): string {
  return e instanceof Bad ? e.message : e instanceof Error ? e.message : String(e);
}

const file = join(DATA_DIR, "settings.json");
let current: Settings = structuredClone(DEFAULT_SETTINGS);

/** Load at launch; corrupt or invalid files fall back to defaults. The launch cap on player volume is applied here, once. */
export function loadSettings(): void {
  try {
    if (existsSync(file)) current = validateSettings(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    current = structuredClone(DEFAULT_SETTINGS);
  }
  current.playerVolumeDb = START_MAX_PLAYER_DB;
}

export function getSettings(): Settings { return current; }

export function putSettings(s: Settings): void {
  current = s;
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, file);
}
