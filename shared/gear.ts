// Unknown gear: the level scale is anchored by the user's loudest comfortable volume instead of the specs.
// Pure functions on settings; the active gear's values live in settings.gear / markers.
import { capDb, gearBaseDb } from "./math";
import type { Settings } from "./types";

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Moves every marker, the custom flat at and the custom full-at levels by delta dB. */
export function shiftLevels(s: Settings, delta: number) {
  for (const m of s.markers) m.db = r2(m.db + delta);
  s.gear.flatAtDb = r2(s.gear.flatAtDb + delta);
  // the active groups can be the same objects as the active profile's: shift each once
  for (const g of new Set([s.groups, ...s.profiles.map((p) => p.groups)].flat())) {
    if (g.fullAtLevelDb !== undefined) g.fullAtLevelDb = r2(g.fullAtLevelDb + delta);
  }
}

/** The most a gear reaches, dB SPL: the sensitivity (dB/Vrms) plus the amp output at full volume. */
export const maxFromSpecs = (sensitivityDb: number, vrms: number) => Math.round((sensitivityDb + 20 * Math.log10(vrms)) * 10) / 10;

/** Exact specs unknown (on) or known (off): the markers keep the same real loudness when the scale changes. */
export function setEstimated(s: Settings, on: boolean) {
  const before = gearBaseDb(s.gear, s.volumeWarnPercent);
  s.gear.estimated = on;
  shiftLevels(s, gearBaseDb(s.gear, s.volumeWarnPercent) - before);
}

/** Switches the mode; the markers and the volume cap keep the same real loudness when the scale changes. */
export function setUnknown(s: Settings, on: boolean) {
  const before = gearBaseDb(s.gear, s.volumeWarnPercent);
  s.gear.unknown = on;
  shiftLevels(s, gearBaseDb(s.gear, s.volumeWarnPercent) - before);
}

/** `levelDb`: the uncapped level now, at the user's loudest comfortable volume. That volume becomes comfortDb, and the loudest marker (the cap) moves there. */
export function calibrate(s: Settings, levelDb: number) {
  const g = s.gear;
  g.referenceDb = gearBaseDb(g, s.volumeWarnPercent) + (g.comfortDb - levelDb);
  g.unknown = true;
  const cap = capDb(s.markers);
  if (cap === null) s.markers.push({ id: "max", name: "Dangerously high", db: g.comfortDb });
  else shiftLevels(s, g.comfortDb - cap);
}

/** Changes the assumed level of the loudest comfortable volume; the scale follows. */
export function setComfort(s: Settings, db: number) {
  const g = s.gear, delta = db - g.comfortDb;
  g.comfortDb = db;
  if (g.referenceDb == null) return;
  g.referenceDb += delta;
  if (g.unknown) shiftLevels(s, delta);
}
