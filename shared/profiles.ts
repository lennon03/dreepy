// EQ profiles. The active one is edited in settings.groups / fixedFilters / setByEar (what the audio uses);
// its saved entry is brought up to date before anything switches away from it.
import type { EqProfile, Settings } from "./types";

export const MAX_PROFILES = 20;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const contentOf = (s: Settings) => copy({ groups: s.groups, fixedFilters: s.fixedFilters, setByEar: s.setByEar });

function store(s: Settings) {
  const p = s.profiles.find((x) => x.id === s.profileId);
  if (p) Object.assign(p, contentOf(s));
}
function load(s: Settings, p: EqProfile) {
  const c = copy(p);
  s.profileId = c.id; s.groups = c.groups; s.fixedFilters = c.fixedFilters; s.setByEar = c.setByEar;
}

/** A copy of the settings with the active profile's saved entry up to date. */
export function synced(s: Settings): Settings {
  const c = copy(s);
  store(c);
  return c;
}
export function switchProfile(s: Settings, id: string) {
  const p = s.profiles.find((x) => x.id === id);
  if (!p || id === s.profileId) return;
  store(s);
  load(s, p);
}
/** A new profile starts as a copy of the active one, and becomes active. */
export function addProfile(s: Settings, id: string) {
  if (s.profiles.length >= MAX_PROFILES) return;
  store(s);
  let n = 2;
  while (s.profiles.some((p) => p.name === `Custom ${n}`)) n++;
  s.profiles.push({ id, name: `Custom ${n}`, ...contentOf(s) });
  s.profileId = id;
}
/** Removes the active profile; the last one stays. */
export function removeProfile(s: Settings) {
  if (s.profiles.length <= 1) return;
  s.profiles.splice(s.profiles.findIndex((p) => p.id === s.profileId), 1);
  load(s, s.profiles[0]!);
}
