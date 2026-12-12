import { join } from "node:path";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Filter, Settings, VolumeGroup, EarPoint, SetByEar, Marker, EqProfile } from "../shared/types";
import { DEFAULT_MARKERS, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS, PLAYER_MIN_DB, START_MAX_PLAYER_DB } from "../shared/defaults";
import { MAX_PROFILES } from "../shared/profiles";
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
function group(x: unknown, n: string): VolumeGroup {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    id: str(x.id, `${n}.id`, 64),
    name: str(x.name, `${n}.name`, 100),
    curve: oneOf(x.curve, `${n}.curve`, ["power", "steady", "fast"] as const),
    power: num(x.power, `${n}.power`, 0, 20, true),
    fullAtDb: num(x.fullAtDb, `${n}.fullAtDb`, 0, 200, true),
    ...(typeof x.fullAtMarker === "string" && x.fullAtMarker.length <= 64 ? { fullAtMarker: x.fullAtMarker } : {}),
    filters: filters(x.filters, `${n}.filters`),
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
    boosts: record(x.boosts, `${n}.boosts`, (v, m) => num(v, m, -40, 40)),
  };
}
function setByEar(x: unknown): SetByEar | null {
  if (x === null) return null;
  if (!isObj(x)) throw new Bad("setByEar must be an object or null");
  return {
    enabled: bool(x.enabled, "setByEar.enabled"),
    quiet: earPoint(x.quiet, "setByEar.quiet"),
    loud: earPoint(x.loud, "setByEar.loud"),
    powers: record(x.powers, "setByEar.powers", (v, m) => num(v, m, 0, 20, true)),
  };
}

function profile(x: unknown, n: string): EqProfile {
  if (!isObj(x)) throw new Bad(`${n} must be an object`);
  return {
    id: str(x.id, `${n}.id`, 64),
    name: str(x.name, `${n}.name`, 100),
    groups: arr(x.groups, `${n}.groups`, 20).map((v, i) => group(v, `${n}.groups[${i}]`)),
    fixedFilters: filters(x.fixedFilters, `${n}.fixedFilters`),
    setByEar: setByEar(x.setByEar),
  };
}

function markers(x: unknown): Marker[] {
  const ids = new Set<string>();
  return arr(x, "markers", 20).map((v, i) => {
    const n = `markers[${i}]`;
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

/** gear.flatAtMarker; settings from before it have flatAtMode "high" or "max", the ids the old range's markers now have. */
function flatMarker(g: Record<string, unknown>, list: Marker[], migrating: boolean): { flatAtMarker?: string } {
  if (typeof g.flatAtMarker === "string" && g.flatAtMarker.length <= 64) return { flatAtMarker: g.flatAtMarker };
  const old = g.flatAtMode;
  return migrating && (old === "high" || old === "max") && list.some((m) => m.id === old) ? { flatAtMarker: old } : {};
}

/** Returns a clean Settings or throws Error with a message. Unknown keys are dropped. */
export function validateSettings(x: unknown): Settings {
  if (!isObj(x)) throw new Bad("body must be an object");
  if (x.version !== 1) throw new Bad("version must be 1");
  const g = x.gear;
  if (!isObj(g)) throw new Bad("gear must be an object");
  const groups = arr(x.groups, "groups", 20).map((v, i) => group(v, `groups[${i}]`));
  const fixedFilters = filters(x.fixedFilters, "fixedFilters");
  const ear = setByEar(x.setByEar);
  let profiles = arr(x.profiles ?? [], "profiles", MAX_PROFILES).map((v, i) => profile(v, `profiles[${i}]`));
  // settings saved before profiles: what they held becomes the default profile
  if (!profiles.length) profiles = [{ id: "custom", name: DEFAULT_PROFILE_NAME, groups, fixedFilters, setByEar: ear }];
  // the default profile used to be called Custom
  for (const p of profiles) if (p.id === "custom" && p.name === "Custom") p.name = DEFAULT_PROFILE_NAME;
  let migrated: { markers: Marker[]; hadMin: boolean } | null = null;
  if (x.markers === undefined) migrated = migrateMarkers(x.hearingRange);
  const list = migrated ? migrated.markers : markers(x.markers);
  const profileId = profiles.find((p) => p.id === x.profileId)?.id ?? profiles[0]!.id;
  return {
    version: 1,
    eqEnabled: bool(x.eqEnabled, "eqEnabled"),
    fixedEnabled: bool(x.fixedEnabled, "fixedEnabled"),
    volumeEqEnabled: bool(x.volumeEqEnabled, "volumeEqEnabled"),
    profiles,
    profileId,
    groups,
    fixedFilters,
    setByEar: ear,
    markers: list,
    levelUnit: migrated && !migrated.hadMin ? "db" : oneOf(x.levelUnit ?? "db", "levelUnit", ["percent", "db"] as const),
    volumeWarnPercent: num(x.volumeWarnPercent ?? 60, "volumeWarnPercent", 1, 100),
    gear: {
      iemCurveId: str(g.iemCurveId, "gear.iemCurveId", 100),
      targetCurveId: str(g.targetCurveId, "gear.targetCurveId", 100),
      sensitivityDb: num(g.sensitivityDb, "gear.sensitivityDb", 0, 200),
      dacVrms: num(g.dacVrms, "gear.dacVrms", 0, 100, true),
      dacVolumeDb: num(g.dacVolumeDb, "gear.dacVolumeDb", -120, 20),
      flatAtDb: num(g.flatAtDb, "gear.flatAtDb", -100, 300),
      trimDb: num(g.trimDb, "gear.trimDb", -100, 100),
      ...flatMarker(g, list, migrated !== null),
    },
    replayGainMode: oneOf(x.replayGainMode, "replayGainMode", ["off", "track", "album"] as const),
    preampDb: num(x.preampDb, "preampDb", -30, 30),
    untaggedLoudnessDb: num(x.untaggedLoudnessDb, "untaggedLoudnessDb", -100, 0),
    untaggedGainDb: num(x.untaggedGainDb, "untaggedGainDb", -40, 40),
    playerVolumeDb: num(x.playerVolumeDb, "playerVolumeDb", PLAYER_MIN_DB, 0),
  };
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
  if (current.playerVolumeDb > START_MAX_PLAYER_DB) current.playerVolumeDb = START_MAX_PLAYER_DB;
}

export function getSettings(): Settings { return current; }

export function putSettings(s: Settings): void {
  current = s;
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, file);
}
