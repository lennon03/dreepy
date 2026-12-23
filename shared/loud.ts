// "Loud" is the user's own reference: the level where the boost ends (flatAt), shown as 100 %. "This is loud" moves the whole level
// scale there (markers, flat at, full-at levels), so what they are to each other stays. It only writes fields every version knows
// (preamp, markers, flat at), so the extension and the helper, older ones too, compute the same sound. Pure functions on settings.
import { PLAYER_MIN_DB, REFERENCE_LUFS } from "./defaults";
import { shiftLevels } from "./gear";
import { computeLevel, flatAt, unreadSystemDb } from "./math";
import { dbToPos } from "./taper";
import type { MathResult, ProfileContent, Settings } from "./types";

/** The range offered while setting loud. */
export const LOUD_GAIN_MIN_DB = -30;
export const LOUD_GAIN_MAX_DB = 6;
/** The widest gain (the preamp) every version keeps. */
const PREAMP_LIMIT_DB = 30;

const r2 = (x: number) => Math.round(x * 100) / 100 + 0;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** What reaches the ear against loud, dB (0 = loud), with every cut in it. */
export const heardDb = (s: Settings, r: MathResult): number => r.finalLevelDb - flatAt(s);
/** The same without the volume limit and the song holding it back: what the volume asks for. */
export const askedDb = (s: Settings, r: MathResult): number => r.levelDb - r.capCutDb - flatAt(s);

/** A level against loud in %, on the volume slider's scale: half as loud is about 50 %. */
export const percentOfLoud = (db: number): number =>
  Math.max(1, Math.round(100 * (db <= 0 ? dbToPos(db, PLAYER_MIN_DB, 0) : 2 ** (db / 10))));

/** Remembers everything "This is loud" writes; the returned function puts it back. */
export function keepLoud(s: Settings): () => void {
  const groups = [...s.groups];
  const was = {
    preamp: s.preampDb, player: s.playerVolumeDb, loud: s.gear.loud && { ...s.gear.loud }, flat: s.gear.flatAtDb,
    markers: new Map(s.markers.map((m) => [m.id, m.db])), full: groups.map((g) => g.fullAtLevelDb),
  };
  return () => {
    s.preampDb = was.preamp;
    s.playerVolumeDb = was.player;
    s.gear.flatAtDb = was.flat;
    if (was.loud) s.gear.loud = { ...was.loud };
    else delete s.gear.loud;
    for (const m of s.markers) m.db = was.markers.get(m.id) ?? m.db;
    groups.forEach((g, i) => { if (was.full[i] !== undefined) g.fullAtLevelDb = was.full[i]; });
  };
}

function moveLoud(s: Settings, delta: number, was: number, systemDb: number | null) {
  const old = s.gear.loud;
  shiftLevels(s, delta);
  s.gear.loud = { systemDb, gainDb: old?.gainDb ?? was, shiftDb: r2((old?.shiftDb ?? 0) + delta) };
}

/**
 * What plays now (`r`, computed from `s`) becomes 100 % at the same loudness, so its boost is 0. The gain takes over what the volume
 * limit and the song's ceiling (the room its boost needed) took off, and with `ownVolume` (the music player) the player volume too,
 * which goes back to full. `systemDb`: the system volume while it is followed, else null. Returns the undo, which never ends louder
 * than a volume turned down since.
 */
export function thisIsLoud(s: Settings, r: MathResult, { ownVolume = false, systemDb = null as number | null } = {}): () => void {
  const undo = keepLoud(s), was = s.preampDb, delta = r.finalLevelDb - flatAt(s);
  const moved = ownVolume ? s.playerVolumeDb : 0;
  const total = s.preampDb + moved + r.capCutDb + r.clipCutDb;
  s.preampDb = r2(clamp(total, -PREAMP_LIMIT_DB, PREAMP_LIMIT_DB));
  if (ownVolume) s.playerVolumeDb = clamp(r2(total - s.preampDb), PLAYER_MIN_DB, 0); // only what is past the gain's range stays on the volume
  moveLoud(s, delta, was, systemDb);
  const after = s.playerVolumeDb;
  return () => {
    const down = Math.min(0, s.playerVolumeDb - after);
    undo();
    s.playerVolumeDb = clamp(r2(s.playerVolumeDb + down), PLAYER_MIN_DB, 0);
  };
}

/** Another gain as loud: loud moves with it, so the boost at this volume stays. Used while loud is being set. */
export function setLoudGain(s: Settings, db: number, systemDb: number | null = null) {
  const to = r2(clamp(db, -PREAMP_LIMIT_DB, PREAMP_LIMIT_DB)), was = s.preampDb;
  s.preampDb = to;
  moveLoud(s, to - was, was, systemDb);
}

/** Back to the scale from before loud was set, at the same loudness as far as the volume has room (never louder). */
export function resetLoud(s: Settings, ownVolume = true) {
  const l = s.gear.loud;
  if (!l) return;
  shiftLevels(s, -l.shiftDb);
  if (ownVolume) s.playerVolumeDb = clamp(r2(s.playerVolumeDb + s.preampDb - l.gainDb), PLAYER_MIN_DB, 0);
  s.preampDb = ownVolume ? l.gainDb : Math.min(s.preampDb, l.gainDb); // elsewhere there is no volume to take it up
  delete s.gear.loud;
}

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

/** The one line that says what holds the sound back, or "". */
export function loudReason(s: Settings, r: MathResult, systemDb: number | null): string {
  if (r.silent) return "System volume is over your limit";
  if (!s.eqEnabled) return "All effects are off";
  if (r.clipCutDb < -1) return "This song cannot go louder";
  if (r.capCutDb < -0.5) return "Held at your volume limit";
  if (systemDb !== null && loudPath(s, r, systemDb).steps.some((p) => p.id === "system" && p.db < -1)) return "System volume is turned down";
  return "";
}
