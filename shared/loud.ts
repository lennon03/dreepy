// "Loud" is the level where the boost ends (flatAt); levels against it are shown in %. Older versions let the user say it, which
// moved the preamp, the markers and flat at together (gear.loud): profiles keep that. Pure functions on settings.
import { PLAYER_MIN_DB, REFERENCE_LUFS } from "./defaults";
import { shiftLevels } from "./gear";
import { computeLevel, flatAt, unreadSystemDb } from "./math";
import { dbToPos } from "./taper";
import type { MathResult, ProfileContent, Settings } from "./types";

/** The preamp's range on screen. */
export const PREAMP_MIN_DB = -30;
export const PREAMP_MAX_DB = 6;

const r2 = (x: number) => Math.round(x * 100) / 100 + 0;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** What reaches the ear against loud, dB (0 = loud), with every cut in it. */
export const heardDb = (s: Settings, r: MathResult): number => r.finalLevelDb - flatAt(s);
/** A level against loud in %, on the volume slider's scale: half as loud is about 50 %. */
export const percentOfLoud = (db: number): number =>
  Math.max(1, Math.round(100 * (db <= 0 ? dbToPos(db, PLAYER_MIN_DB, 0) : 2 ** (db / 10))));

/**
 * For Browser and Whole computer, which have no player volume to lower: call after the profile in use changed from `from`. One
 * without its own loud uses the one that was in use (with what the volume limit cut from it). With no loud on either side it is
 * only taken when the new profile would be louder. It is borrowed: `dropBorrowed` takes it out before the profile is saved.
 */
export function borrowLoud(from: Settings, s: Settings, systemDb = unreadSystemDb(from)) {
  if (s.gear.loud) return;
  const typical = { trackGainDb: 0, loudnessLufs: REFERENCE_LUFS };
  const { capCutDb } = computeLevel({ settings: { ...from, playerVolumeDb: 0 }, windowsVolumeDb: systemDb, track: typical, sampleRate: 48000, peakDb: -60 });
  const level = r2(from.preampDb + capCutDb);
  if (s.preampDb === level || (!from.gear.loud && s.preampDb < level)) return;
  const delta = r2(level - s.preampDb);
  shiftLevels(s, delta);
  s.gear.loud = { systemDb: from.gear.loud?.systemDb ?? null, gainDb: s.preampDb, shiftDb: delta, borrowed: true };
  s.preampDb = level;
}

/** A borrowed loud comes out again, so the profile is as before. A preamp changed since is the profile's own loud from now on. */
export function dropBorrowed(c: ProfileContent) {
  const l = c.gear.loud;
  if (!l?.borrowed) return;
  if (Math.abs(c.preampDb - l.gainDb - l.shiftDb) > 0.005) { delete l.borrowed; return; }
  shiftLevels(c as Settings, -l.shiftDb);
  c.preampDb = l.gainDb;
  delete c.gear.loud;
}

export type PathId = "song" | "even" | "loud" | "system" | "volume" | "limit" | "ceiling";
/** One step from the song to the ear: `db` moves the sound from `from` to `to`, against loud. */
export interface PathStep { id: PathId; from: number; to: number; db: number }

/**
 * The way from the song to the ear, from a result of computeLevel. The steps add up to `heard`, also as shown with one decimal.
 * `systemDb`: the system volume while it is followed (else null, and it has no step).
 */
export function loudPath(s: Settings, r: MathResult, systemDb: number | null): { steps: PathStep[]; heard: number } {
  const row = (id: string) => r.rows.find((x) => x.id === id)?.db ?? 0;
  const gearAndSystem = (r.rows[0]?.db ?? 0) + row("windows");
  // the system volume at which loud was set, else at the volume limit
  const system = systemDb === null ? 0 : systemDb - (s.gear.loud?.systemDb ?? 20 * Math.log10(Math.max(1, s.volumeWarnPercent) / 100));
  // what the gear and the system volume add beyond that belongs to how loud the song is here
  const song = row("song") - REFERENCE_LUFS + gearAndSystem + REFERENCE_LUFS - flatAt(s) - system;
  const parts: [PathId, number, boolean][] = [
    ["song", song, true],
    ["even", row("replayGain") - s.preampDb, true],
    ["loud", s.preampDb, Math.abs(s.preampDb) >= 0.05],
    ["system", system, systemDb !== null],
    ["volume", r.playerVolumeDb, true],
    ["limit", r.capCutDb, r.capCutDb <= -0.05],
    ["ceiling", r.clipCutDb, r.clipCutDb <= -0.05],
  ];
  const round = (x: number) => Math.round(x * 10) / 10 + 0;
  let sum = 0;
  const steps = parts.filter((p) => p[2]).map(([id, db]) => {
    const from = round(sum);
    sum += db;
    return { id, from, to: round(sum), db: round(round(sum) - from) };
  });
  return { steps, heard: round(sum) };
}
