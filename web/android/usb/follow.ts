// "Follow DAC volume": which dB the loudness boost's level takes, and when sound already on its way must be thrown away.
import type { Status } from "./usb.svelte";

/** The DAC's read-back level, or undefined where it is not followed. Only our own driver knows it. */
export const followedDb = (follow: boolean, active: boolean, s: Status | null): number | undefined =>
  follow && active && s?.route === "usb" ? s.volume?.db : undefined;

/** A rise this large drops what waits (a short gap), instead of playing the old boost on the louder DAC. */
export const DROP_DB = 6;
/** While playing, what waits has turned over after this: a buffer holds under a second. */
const TURNOVER_MS = 1500;

/** `db`: the lowest level anything still waiting may have been boosted for. */
export interface Heard { db: number; at: number }

export function heard(was: Heard | null, before: number | undefined, now: number | undefined, playing: boolean, at: number): { heard: Heard | null; drop: boolean } {
  if (now === undefined) return { heard: null, drop: false }; // not followed: the level taken is the loudest, so no boost is too big
  if (before === undefined) return { heard: { db: now, at }, drop: false };
  if (now === before) return { heard: was, drop: false };
  const low = !was || (playing && at - was.at > TURNOVER_MS) ? before : Math.min(was.db, before);
  const drop = now - low >= DROP_DB;
  return { heard: { db: drop ? now : Math.min(low, now), at }, drop };
}
