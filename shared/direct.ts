// Direct to DAC and the guard of bit-perfect, pure: what happens when (start, pause, seek, drop, unplug, leave), who applies the
// system volume (server/output.ts; helper/Output.cs holds the same table), the warning before a full-level song, and the position heard.
import { PLAYER_MIN_DB } from "./defaults";
import type { WindowsVolume } from "./types";

/** What the user chose. "exact" is bit-perfect. */
export type OutputMode = "off" | "direct" | "exact";
export const isOutputMode = (x: unknown): x is OutputMode => x === "off" || x === "direct" || x === "exact";

// ---------- the state ----------
/**
 * off: the browser plays. cold: chosen, nothing has played yet. opening: the helper is asked. open: the sound goes to the helper.
 * lost: the helper or the device failed; the speakers stay blocked and the next play tries again.
 */
export type Phase = "off" | "cold" | "opening" | "open" | "lost";
export interface DirectState { phase: Phase }
export type DirectEvent =
  | { type: "choose" } | { type: "engage" } | { type: "opened" } | { type: "play" } | { type: "idle"; drain: boolean } | { type: "flush" }
  | { type: "failed"; message: string } | { type: "leave" };
export type DirectEffect =
  | { do: "block" } // the page's own output is silent
  | { do: "connect" }
  | { do: "send"; cmd: "open" | "play" | "flush" | "close" } | { do: "send"; cmd: "idle"; drain: boolean }
  | { do: "pause" } // the player
  | { do: "disconnect" }
  | { do: "unblock" } // the page's own output again
  | { do: "say"; message: string };

export const DIRECT_OFF: DirectState = { phase: "off" };

export function directStep(s: DirectState, e: DirectEvent): [DirectState, DirectEffect[]] {
  const to = (phase: Phase, effects: DirectEffect[] = []): [DirectState, DirectEffect[]] => [{ phase }, effects];
  if (e.type === "choose") return s.phase === "off" ? to("cold", [{ do: "block" }]) : [s, []];
  if (s.phase === "off") return [s, []];
  switch (e.type) {
    case "leave": // paused and silent first: nothing may move to the speakers while it sounds
      return to("off", [{ do: "pause" }, { do: "send", cmd: "close" }, { do: "disconnect" }, { do: "unblock" }]);
    case "engage": return s.phase === "cold" || s.phase === "lost" ? to("opening", [{ do: "block" }, { do: "connect" }]) : [s, []];
    case "opened": return s.phase === "opening" ? to("open", [{ do: "send", cmd: "open" }]) : [s, []];
    case "failed": return s.phase === "lost" ? [s, []] : to("lost", [{ do: "pause" }, { do: "disconnect" }, { do: "say", message: e.message }]);
    case "play": return s.phase === "open" ? [s, [{ do: "send", cmd: "play" }]] : [s, []];
    case "idle": return s.phase === "open" ? [s, [{ do: "send", cmd: "idle", drain: e.drain }]] : [s, []];
    case "flush": return s.phase === "open" ? [s, [{ do: "send", cmd: "flush" }]] : [s, []];
  }
}

// ---------- who applies the system volume ----------
// What is heard is Dreepy's volume plus the system volume, as in normal playback. A device with a volume control of its own applies
// the system volume itself; else the helper does, as a gain on the live sound.

/** The gain when the system volume or the device's own control cannot be asked: quiet, since nothing says how loud it would be. */
export const UNKNOWN_SYSTEM_DB = -40;

/** Whether the device applies the system volume and mute itself; null: it cannot be asked. */
export interface Hardware { volume: boolean | null; mute: boolean | null }
/** What the helper does to the live sound: 0 dB or less. */
export interface LiveGain { db: number; mute: boolean }
/** One opening of the device. `system` is the last reading of its volume, null: never read. */
export interface GainState { hardware: Hardware; quiet: boolean; gain: LiveGain; system: WindowsVolume | null }
/** What the page is told, in the status of its live sound. */
export interface LiveVolume { by: "dac" | "dreepy"; /** Quiet, as the volume could not be checked. */ quiet: boolean; system: WindowsVolume | null }

const readable = (v: WindowsVolume | null): v is WindowsVolume => !!v?.available && Number.isFinite(v.db - v.maxDb);

function gainFor(hardware: Hardware, quiet: boolean, v: WindowsVolume | null): LiveGain {
  const below = v ? Math.min(0, v.db - v.maxDb) : 0;
  return {
    db: quiet ? Math.min(UNKNOWN_SYSTEM_DB, below) : hardware.volume ? 0 : below,
    mute: !!v && ((v.muted && hardware.mute !== true) || (v.scalar <= 0 && hardware.volume !== true)),
  };
}

/** The device was opened (again): everything is decided anew. */
export function openGain(hardware: Hardware, system: WindowsVolume | null): GainState {
  const v = readable(system) ? system : null, quiet = !v || hardware.volume === null;
  return { hardware, quiet, gain: gainFor(hardware, quiet, v), system: v };
}
/** A later reading. One that fails changes nothing; a quiet opening stays quiet. */
export const nextGain = (s: GainState, system: WindowsVolume | null): GainState =>
  readable(system) ? { ...s, gain: gainFor(s.hardware, s.quiet, system), system } : s;
export const liveVolume = (s: GainState): LiveVolume => ({ by: s.hardware.volume ? "dac" : "dreepy", quiet: s.quiet, system: s.system });

/**
 * Linux: the device's own sink goes away while the device is held, and the system's controls then move another one. What that one
 * changes by since it was first seen is followed downwards and back, never above the last reading of the device's own sink.
 */
export const standIn = (own: WindowsVolume, first: WindowsVolume, now: WindowsVolume): WindowsVolume => ({
  ...own,
  db: own.db + Math.min(0, now.db - first.db),
  muted: own.muted || (now.muted && !first.muted),
});

// ---------- a takeover left by a test build ----------
// Test builds lowered Dreepy's volume by the system volume on entering and kept a record until leaving. Once, on load: give it back.
/**
 * The player volume to give back for a stored record, or null without a usable one. Never louder than before the takeover, never
 * below what the person had, and muted or unreadable is never raised.
 */
export function takeoverGiveBack(json: string | null, system: WindowsVolume | null): number | null {
  const db = (x: unknown): x is number => typeof x === "number" && x <= 0 && x >= PLAYER_MIN_DB;
  let t: { before?: unknown; set?: unknown; now?: unknown; system?: unknown; muted?: unknown } | null = null;
  try { t = JSON.parse(json ?? "null"); } catch {}
  if (!t || !db(t.before) || !db(t.set) || !db(t.now) || !(t.system === null || (typeof t.system === "number" && t.system <= 0))) return null;
  const { before, set, now } = t as { before: number; set: number; now: number }, then = t.system as number | null;
  if (now <= PLAYER_MIN_DB && (set > PLAYER_MIN_DB || before <= PLAYER_MIN_DB)) return now;
  if (t.muted === true || system?.muted) return now;
  if (then === null || !readable(system)) return Math.min(before, now);
  const is = Math.min(0, system.db - system.maxDb);
  return Math.min(0, Math.max(PLAYER_MIN_DB, Math.round(Math.max(now, Math.min(before + then, now) - is) * 1e6) / 1e6));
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
