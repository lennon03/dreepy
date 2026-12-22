// EQ profiles and gear profiles. The active one is edited in settings (groups / fixedFilters, or gear / markers / volumeWarnPercent),
// which is what the audio uses; its saved entry is brought up to date before anything switches away from it.
import { BUILTIN_ID, DEFAULT_FIXED, DEFAULT_GROUPS, DEFAULT_PROFILE_NAME } from "./defaults";
import type { EqProfile, GearProfile, Settings } from "./types";

/** Limits the New button only: the built-in profile does not count, and a fork ignores it. */
export const MAX_PROFILES = 20;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

interface Named { id: string; name: string }
/** One kind of profile: where its list and active id live, what its content is, and how new ones are named. */
interface Kind<P extends Named> {
  list: (s: Settings) => P[];
  active: (s: Settings) => string;
  content: (s: Settings) => Omit<P, "id" | "name">;
  load: (s: Settings, p: P) => void;
  prefix: string;
  first: number; // the number of the first added profile
  locked?: (id: string) => boolean; // never changed or removed: the built-in profile
}

const eq: Kind<EqProfile> = {
  list: (s) => s.profiles,
  active: (s) => s.profileId,
  content: (s) => copy({ groups: s.groups, fixedFilters: s.fixedFilters }),
  load: (s, p) => { s.profileId = p.id; s.groups = p.groups; s.fixedFilters = p.fixedFilters; },
  prefix: "Custom", first: 2, locked: (id) => id === BUILTIN_ID,
};
const gear: Kind<GearProfile> = {
  list: (s) => s.gearProfiles,
  active: (s) => s.gearProfileId,
  content: (s) => copy({ gear: s.gear, markers: s.markers, volumeWarnPercent: s.volumeWarnPercent }),
  load: (s, p) => { s.gearProfileId = p.id; s.gear = p.gear; s.markers = p.markers; s.volumeWarnPercent = p.volumeWarnPercent; },
  prefix: "Gear", first: 2,
};

function store<P extends Named>(k: Kind<P>, s: Settings) {
  const p = k.list(s).find((x) => x.id === k.active(s));
  if (p && !k.locked?.(p.id)) Object.assign(p, k.content(s));
}
function switchTo<P extends Named>(k: Kind<P>, s: Settings, id: string) {
  const p = k.list(s).find((x) => x.id === id);
  if (!p || id === k.active(s)) return;
  store(k, s);
  k.load(s, copy(p));
}
/** A new profile starts as a copy of the active one, and becomes active. */
function add<P extends Named>(k: Kind<P>, s: Settings, id: string) {
  const list = k.list(s);
  if (list.filter((p) => !k.locked?.(p.id)).length >= MAX_PROFILES) return;
  store(k, s);
  let n = k.first;
  while (list.some((p) => p.name === `${k.prefix} ${n}`)) n++;
  list.push({ id, name: `${k.prefix} ${n}`, ...k.content(s) } as unknown as P);
  k.load(s, copy(list.at(-1)!));
}
/** Removes the active profile, and goes to the built-in one if there is one; the last one and the built-in stay. */
function remove<P extends Named>(k: Kind<P>, s: Settings) {
  const list = k.list(s);
  if (list.length <= 1 || k.locked?.(k.active(s))) return;
  list.splice(list.findIndex((p) => p.id === k.active(s)), 1);
  k.load(s, copy(list.find((p) => k.locked?.(p.id)) ?? list[0]!));
}

/** A copy of the settings with both active profiles' saved entries up to date. */
export function synced(s: Settings): Settings {
  const c = copy(s);
  store(eq, c);
  store(gear, c);
  return c;
}
export const switchProfile = (s: Settings, id: string) => switchTo(eq, s, id);
export const addProfile = (s: Settings, id: string) => add(eq, s, id);
export const removeProfile = (s: Settings) => remove(eq, s);
export const switchGear = (s: Settings, id: string) => switchTo(gear, s, id);
export const addGear = (s: Settings, id: string) => add(gear, s, id);
export const removeGear = (s: Settings) => remove(gear, s);

/** Same value whatever the order of the keys. */
const canon = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
interface EqContent { groups: unknown; fixedFilters: unknown }
/** True when the groups and fixed filters are the same. */
export const sameContent = (a: EqContent, b: EqContent) => canon([a.groups, a.fixedFilters]) === canon([b.groups, b.fixedFilters]);
/** True when the groups and fixed filters are the built-in profile's. */
export const isBuiltinContent = (c: EqContent) => sameContent(c, { groups: DEFAULT_GROUPS, fixedFilters: DEFAULT_FIXED });

/**
 * The built-in profile is never edited: when it is active and the groups or fixed filters are not its own,
 * they are saved in a new profile ("Custom Roughly AirPods Pro 3"), which becomes active. Only profileId is set,
 * so the objects being edited stay the same. Returns true when it forked.
 */
export function forkBuiltin(s: Settings, id: string): boolean {
  if (s.profileId !== BUILTIN_ID || isBuiltinContent(s)) return false;
  const base = "Custom " + DEFAULT_PROFILE_NAME;
  let name = base, n = 2;
  while (s.profiles.some((p) => p.name === name)) name = `${base} (${n++})`;
  s.profiles.push({ id, name, ...copy({ groups: s.groups, fixedFilters: s.fixedFilters }) });
  const b = s.profiles.find((p) => p.id === BUILTIN_ID);
  if (b) { b.groups = structuredClone(DEFAULT_GROUPS); b.fixedFilters = structuredClone(DEFAULT_FIXED); }
  s.profileId = id;
  return true;
}
