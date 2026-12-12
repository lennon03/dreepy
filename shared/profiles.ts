// EQ profiles and gear profiles. The active one is edited in settings (groups / fixedFilters / setByEar, or gear / markers / volumeWarnPercent),
// which is what the audio uses; its saved entry is brought up to date before anything switches away from it.
import type { EqProfile, GearProfile, Settings } from "./types";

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
}

const eq: Kind<EqProfile> = {
  list: (s) => s.profiles,
  active: (s) => s.profileId,
  content: (s) => copy({ groups: s.groups, fixedFilters: s.fixedFilters, setByEar: s.setByEar }),
  load: (s, p) => { s.profileId = p.id; s.groups = p.groups; s.fixedFilters = p.fixedFilters; s.setByEar = p.setByEar; },
  prefix: "Custom", first: 2,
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
  if (p) Object.assign(p, k.content(s));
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
  if (list.length >= MAX_PROFILES) return;
  store(k, s);
  let n = k.first;
  while (list.some((p) => p.name === `${k.prefix} ${n}`)) n++;
  list.push({ id, name: `${k.prefix} ${n}`, ...k.content(s) } as unknown as P);
  k.load(s, copy(list.at(-1)!));
}
/** Removes the active profile; the last one stays. */
function remove<P extends Named>(k: Kind<P>, s: Settings) {
  const list = k.list(s);
  if (list.length <= 1) return;
  list.splice(list.findIndex((p) => p.id === k.active(s)), 1);
  k.load(s, copy(list[0]!));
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
