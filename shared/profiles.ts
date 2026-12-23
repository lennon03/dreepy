// Profiles: one holds the equalizer, the volume boost and the headphones with their curves, markers, limit and "your loud". The active
// one is edited in the settings themselves, which is what the audio uses; its saved entry is brought up to date before anything switches
// away from it, and when the settings are saved.
import { BUILTIN_ID, DEFAULT_FIXED, DEFAULT_GEAR, DEFAULT_GROUPS, DEFAULT_MARKERS, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "./defaults";
import { dropBorrowed } from "./loud";
import { boostAmountOf } from "./math";
import type { Profile, ProfileContent, Settings } from "./types";

/** Limits adding only: the built-in profile does not count, and a fork or a migration ignores it. */
export const MAX_PROFILES = 40;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export const CONTENT = ["groups", "fixedFilters", "gear", "markers", "volumeWarnPercent", "preampDb", "boostAmount", "volumeEqEnabled", "fixedEnabled"] as const satisfies readonly (keyof ProfileContent)[];
/** What a profile's content is in these settings (the same objects, not copies). */
export const contentOf = (s: ProfileContent): ProfileContent => Object.fromEntries(CONTENT.map((k) => [k, s[k]])) as unknown as ProfileContent;

/** The active entry takes what is in use. The built-in one keeps its own sound; the headphones and levels on it are the user's. */
function store(s: Settings) {
  const p = s.profiles.find((x) => x.id === s.profileId);
  if (!p) return;
  const content = copy(contentOf(s));
  dropBorrowed(content);
  const c: Partial<ProfileContent> = content;
  if (p.id === BUILTIN_ID) { delete c.groups; delete c.fixedFilters; }
  Object.assign(p, c);
}
function load(s: Settings, p: Profile) {
  s.profileId = p.id;
  const c = contentOf(copy(p));
  c.boostAmount ??= 1;
  Object.assign(s, c);
}

export function switchProfile(s: Settings, id: string) {
  const p = s.profiles.find((x) => x.id === id);
  if (!p || id === s.profileId) return;
  store(s);
  load(s, p);
}

/** `base`, or with a number when it is taken. */
export function freeName(list: { name: string }[], base: string): string {
  let name = base.slice(0, 100), n = 2;
  while (list.some((p) => p.name === name)) { const end = ` (${n++})`; name = base.slice(0, 100 - end.length) + end; }
  return name;
}
export const canAdd = (s: Settings) => s.profiles.filter((p) => p.id !== BUILTIN_ID).length < MAX_PROFILES;

/** What a new profile holds: the built-in sound and unknown headphones. No "your loud": the preamp is the one from before it was said. */
export function freshContent(s: Settings): ProfileContent {
  return copy({ ...contentOf(DEFAULT_SETTINGS), gear: DEFAULT_GEAR, markers: DEFAULT_MARKERS, preampDb: s.gear.loud?.gainDb ?? s.preampDb, groups: DEFAULT_GROUPS, fixedFilters: DEFAULT_FIXED });
}
function push(s: Settings, id: string, name: string, c: ProfileContent) {
  store(s);
  s.profiles.push({ id, name, ...copy(c) });
  load(s, s.profiles.at(-1)!);
}
/** A new profile, active. */
export function addProfile(s: Settings, id: string) {
  if (!canAdd(s)) return;
  let n = 2;
  while (s.profiles.some((p) => p.name === `Profile ${n}`)) n++;
  push(s, id, `Profile ${n}`, freshContent(s));
}
/** A copy of the active profile, active. */
export function duplicateProfile(s: Settings, id: string) {
  const p = s.profiles.find((x) => x.id === s.profileId);
  if (p && canAdd(s)) push(s, id, freeName(s.profiles, `${p.name} copy`), contentOf(s));
}
/** Removes the active profile and goes to the built-in one, which stays. */
export function removeProfile(s: Settings) {
  const i = s.profiles.findIndex((p) => p.id === s.profileId);
  if (i < 0 || s.profileId === BUILTIN_ID) return;
  s.profiles.splice(i, 1);
  load(s, s.profiles.find((p) => p.id === BUILTIN_ID) ?? s.profiles[0]!);
}

/**
 * The "Amount" of older versions goes into the gains of the groups, and the sound stays. An amount of about 0 switches the boost off
 * and keeps the gains. A gain that would pass what a filter can hold leaves the amount in effect (false), unless `cut`.
 */
export function foldAmount(c: Pick<ProfileContent, "groups" | "boostAmount" | "volumeEqEnabled">, cut = false): boolean {
  const a = boostAmountOf(c);
  if (a < 0.025) c.volumeEqEnabled = false;
  else if (a !== 1) {
    const filters = c.groups.flatMap((g) => g.filters);
    if (!cut && filters.some((f) => Math.abs(f.gainDb * a) > MAX_FILTER_DB)) return false;
    for (const f of filters) f.gainDb = Math.min(MAX_FILTER_DB, Math.max(-MAX_FILTER_DB, f.gainDb * a));
  }
  c.boostAmount = 1;
  return true;
}
/** The most a filter of a volume group can add or take, dB. */
export const MAX_FILTER_DB = 20;

/** A copy of the settings with the active profile's saved entry up to date. */
export function synced(s: Settings): Settings {
  const c = copy(s);
  store(c);
  return c;
}
/**
 * The form that is saved and exported. `gearProfiles` and `gearProfileId` are what older versions read: each profile's headphones and
 * levels, by the same id and name. `savedProfileId` marks the form; when an older version switched, one of the two ids no longer is it.
 */
export function stored(s: Settings) {
  const c = synced(s);
  return {
    ...c, savedProfileId: c.profileId, gearProfileId: c.profileId,
    gearProfiles: c.profiles.map(({ groups: _, fixedFilters: __, ...rest }) => rest),
  };
}

/** The profiles whose gear gets its exact specs back when the system volume is read; older versions keep this list beside the settings. */
export const exactIds = (s: Settings): string[] => synced(s).profiles.filter((p) => p.gear.exactLater).map((p) => p.id);

/** Same value whatever the order of the keys. */
export const canon = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
interface EqContent { groups: unknown; fixedFilters: unknown }
/** True when the groups and fixed filters are the same. */
export const sameContent = (a: EqContent, b: EqContent) => canon([a.groups, a.fixedFilters]) === canon([b.groups, b.fixedFilters]);
/** True when the groups and fixed filters are the built-in profile's. */
export const isBuiltinContent = (c: EqContent) => sameContent(c, { groups: DEFAULT_GROUPS, fixedFilters: DEFAULT_FIXED });

/**
 * The built-in profile's sound is never edited: when it is active and the groups or fixed filters are not its own, they are saved in
 * a new profile ("Custom Roughly AirPods Pro 3") with the same headphones, which becomes active. Only profileId is set, so the objects
 * being edited stay the same. Returns true when it forked.
 */
export function forkBuiltin(s: Settings, id: string): boolean {
  if (s.profileId !== BUILTIN_ID || isBuiltinContent(s)) return false;
  store(s); // the built-in profile keeps the headphones and levels
  const b = s.profiles.find((p) => p.id === BUILTIN_ID);
  if (b) { b.groups = structuredClone(DEFAULT_GROUPS); b.fixedFilters = structuredClone(DEFAULT_FIXED); }
  s.profiles.push({ id, name: freeName(s.profiles, "Custom " + DEFAULT_PROFILE_NAME), ...copy(contentOf(s)) });
  s.profileId = id;
  return true;
}

/**
 * What the player volume has to give up, dB (0 or less), so that going from `from` to `to` is never a blast: what the volume limit cuts
 * now (it may let go), and the gain that "your loud" had taken over from the volume when the new profile has no loud of its own.
 * `anyRaise` (Direct to DAC: no system volume is in between): every rise of the preamp.
 */
export const switchCutDb = (from: Settings, to: Settings, capCutDb: number, anyRaise = false): number =>
  Math.min(0, capCutDb) - (anyRaise || (from.gear.loud && !to.gear.loud) ? Math.max(0, to.preampDb - from.preampDb) : 0);
