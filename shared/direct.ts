// Direct to DAC and the guard of bit-perfect, the page's part, pure: what happens when (start, pause, seek, drop, unplug, leave),
// the volume on entering, the warning before a full-level song, and the position heard.
import { PLAYER_MIN_DB } from "./defaults";

/** What the user chose. "exact" is bit-perfect. */
export type OutputMode = "off" | "direct" | "exact";
export const isOutputMode = (x: unknown): x is OutputMode => x === "off" || x === "direct" || x === "exact";

// ---------- the state ----------
/**
 * off: the browser plays. cold: chosen, nothing has played yet. opening: the helper is asked. open: the sound goes to the helper.
 * lost: the helper or the device failed; the speakers stay blocked and the next play tries again.
 */
export type Phase = "off" | "cold" | "opening" | "open" | "lost";
export interface DirectState { phase: Phase; /** The player volume has taken over the system volume: once, until it is given back (kept over a reload, see Takeover). */ shifted: boolean }
export type DirectEvent =
  | { type: "choose" } | { type: "engage" } | { type: "opened" } | { type: "play" } | { type: "idle"; drain: boolean } | { type: "flush" }
  | { type: "failed"; message: string } | { type: "leave" };
export type DirectEffect =
  | { do: "block" } // the page's own output is silent
  | { do: "connect" }
  | { do: "shift-volume" }
  | { do: "give-back" } // the volume, while nothing sounds
  | { do: "send"; cmd: "open" | "play" | "flush" | "close" } | { do: "send"; cmd: "idle"; drain: boolean }
  | { do: "pause" } // the player
  | { do: "disconnect" }
  | { do: "unblock" } // the page's own output again
  | { do: "say"; message: string };

export const DIRECT_OFF: DirectState = { phase: "off", shifted: false };

export function directStep(s: DirectState, e: DirectEvent): [DirectState, DirectEffect[]] {
  const to = (phase: Phase, effects: DirectEffect[] = [], shifted = s.shifted): [DirectState, DirectEffect[]] => [{ phase, shifted }, effects];
  if (e.type === "choose") return s.phase === "off" ? to("cold", [{ do: "block" }]) : [s, []];
  // (off and shifted: after a reload, before anything played)
  if (s.phase === "off") return e.type === "leave" && s.shifted ? to("off", [{ do: "give-back" }], false) : [s, []];
  switch (e.type) {
    case "leave": // paused and silent first: nothing may move to the speakers while it sounds
      return to("off", [{ do: "pause" }, { do: "send", cmd: "close" }, { do: "disconnect" }, ...(s.shifted ? [{ do: "give-back" } as const] : []), { do: "unblock" }], false);
    case "engage": return s.phase === "cold" || s.phase === "lost" ? to("opening", [{ do: "block" }, { do: "connect" }]) : [s, []];
    case "opened": return s.phase === "opening" ? to("open", [...(s.shifted ? [] : [{ do: "shift-volume" } as const]), { do: "send", cmd: "open" }], true) : [s, []];
    case "failed": return s.phase === "lost" ? [s, []] : to("lost", [{ do: "pause" }, { do: "disconnect" }, { do: "say", message: e.message }]);
    case "play": return s.phase === "open" ? [s, [{ do: "send", cmd: "play" }]] : [s, []];
    case "idle": return s.phase === "open" ? [s, [{ do: "send", cmd: "idle", drain: e.drain }]] : [s, []];
    case "flush": return s.phase === "open" ? [s, [{ do: "send", cmd: "flush" }]] : [s, []];
  }
}

// ---------- the volume on entering ----------
/** The player volume when the system volume cannot be read: quiet, since nothing says how loud it was. */
export const UNKNOWN_SYSTEM_DB = -40;

/**
 * The system volume no longer applies on a device taken for itself, so Dreepy's volume takes it over: the sound is never louder than
 * it was. `system` is what the helper reads (null: it cannot). Muted stays muted.
 */
export function volumeOnEntering(playerDb: number, system: { available: boolean; db: number; maxDb: number; muted: boolean } | null): number {
  const now = Number.isFinite(playerDb) ? Math.min(0, Math.max(PLAYER_MIN_DB, playerDb)) : PLAYER_MIN_DB;
  if (!system?.available || !Number.isFinite(system.db - system.maxDb)) return Math.min(now, UNKNOWN_SYSTEM_DB);
  if (system.muted) return PLAYER_MIN_DB;
  return Math.max(PLAYER_MIN_DB, now + Math.min(0, system.db - system.maxDb));
}

// ---------- the volume on leaving ----------
/**
 * The record of a takeover, kept from the shift until Direct to DAC is left: the player volume before, set on entering and now (as the
 * person has it), and the system volume then, as dB below full (null: it could not be read), with whether it was muted.
 */
export interface Takeover { before: number; set: number; now: number; system: number | null; muted: boolean }
type System = Parameters<typeof volumeOnEntering>[1];

const inRange = (db: number) => (Number.isFinite(db) ? Math.min(0, Math.max(PLAYER_MIN_DB, Math.round(db * 1e6) / 1e6)) : PLAYER_MIN_DB);
const belowFull = (s: System): number | null => (s?.available && Number.isFinite(s.db - s.maxDb) ? Math.min(0, s.db - s.maxDb) : null);

export function takeOver(playerDb: number, system: System): Takeover {
  const set = volumeOnEntering(playerDb, system), then = belowFull(system);
  return { before: inRange(playerDb), set, now: set, system: then, muted: then !== null && !!system!.muted };
}

/**
 * The player volume on leaving, for the volume `nowDb` the person has. Giving back never makes it louder than it was before entering:
 * untouched, it is what it was (the system volume counted again, also one changed since). Turned down in Direct to DAC, that stays.
 * It is never turned down below what the person has, and muted (the system then or now, or Dreepy by the person) is never raised.
 * A system volume that cannot be read, then or now: never above what the person has.
 */
export function volumeOnLeaving(t: Takeover, nowDb: number, system: System): number {
  const now = inRange(nowDb), then = t.system, is = belowFull(system);
  if (now <= PLAYER_MIN_DB && (t.set > PLAYER_MIN_DB || t.before <= PLAYER_MIN_DB)) return now;
  if (t.muted || system?.muted) return now;
  if (then === null || is === null) return Math.min(t.before, now);
  return inRange(Math.max(now, Math.min(t.before + then, now) - is));
}

/** The record as it was stored, or null. */
export function readTakeover(json: string | null): Takeover | null {
  try {
    const t = JSON.parse(json ?? "null") as Partial<Takeover> | null;
    const db = (x: unknown): x is number => typeof x === "number" && x <= 0 && x >= PLAYER_MIN_DB;
    if (!t || !db(t.before) || !db(t.set) || !db(t.now) || !(t.system === null || (typeof t.system === "number" && t.system <= 0))) return null;
    return { before: t.before, set: t.set, now: t.now, system: t.system, muted: t.muted === true };
  } catch { return null; }
}

// ---------- the guard of bit-perfect ----------
/** Whether what the browser plays with these gains is quieter than the file at full level. */
export const quieterThanFull = (g: { playerDb: number; replayGainDb: number; cutDb: number; systemDb: number; silent?: boolean }): boolean =>
  !!g.silent || Math.min(0, g.playerDb) + g.replayGainDb + g.cutDb + Math.min(0, g.systemDb) < -0.5;

// ---------- the position heard ----------
/** The place in the song that is heard now: the element is `delaySec` ahead while it plays. Never before where it started or jumped to. */
export function heardTime(elementSec: number, delaySec: number, playing: boolean, fromSec: number): number {
  if (!playing || !(delaySec > 0)) return elementSec;
  return Math.max(Math.min(fromSec, elementSec), elementSec - delaySec);
}
