// Direct to DAC and the guard of bit-perfect, the page's part, pure: what happens when (start, pause, seek, drop, unplug, leave),
// the volume on entering, the warning before a full-level song, the position heard, and the chunks the worklet sends.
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
export interface DirectState { phase: Phase; /** The player volume has taken over the system volume (once per time in use). */ shifted: boolean }
export type DirectEvent =
  | { type: "choose" } | { type: "engage" } | { type: "opened" } | { type: "play" } | { type: "idle"; drain: boolean } | { type: "flush" }
  | { type: "failed"; message: string } | { type: "leave" };
export type DirectEffect =
  | { do: "block" } // the page's own output is silent
  | { do: "connect" }
  | { do: "shift-volume" }
  | { do: "send"; cmd: "open" | "play" | "flush" | "close" } | { do: "send"; cmd: "idle"; drain: boolean }
  | { do: "pause" } // the player
  | { do: "disconnect" }
  | { do: "unblock" } // the page's own output again
  | { do: "say"; message: string };

export const DIRECT_OFF: DirectState = { phase: "off", shifted: false };

export function directStep(s: DirectState, e: DirectEvent): [DirectState, DirectEffect[]] {
  const to = (phase: Phase, effects: DirectEffect[] = [], shifted = s.shifted): [DirectState, DirectEffect[]] => [{ phase, shifted }, effects];
  if (e.type === "choose") return s.phase === "off" ? to("cold", [{ do: "block" }]) : [s, []];
  if (s.phase === "off") return [s, []];
  switch (e.type) {
    case "leave": // paused and silent first: nothing may move to the speakers while it sounds
      return to("off", [{ do: "pause" }, { do: "send", cmd: "close" }, { do: "disconnect" }, { do: "unblock" }], false);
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

// ---------- the worklet's chunks ----------
/** Frames a chunk holds: 10 ms at 48 kHz, few enough messages and little delay. */
export const TAP_FRAMES = 480;

/** Left and right in, interleaved chunks of `frames` frames out. */
export class Tap {
  private buf: Float32Array<ArrayBuffer>;
  private n = 0;
  constructor(private frames = TAP_FRAMES) { this.buf = new Float32Array(frames * 2); }
  push(left: Float32Array, right: Float32Array, out: (chunk: Float32Array<ArrayBuffer>) => void): void {
    for (let i = 0; i < left.length; i++) {
      this.buf[2 * this.n] = left[i]!;
      this.buf[2 * this.n + 1] = right[i]!;
      if (++this.n === this.frames) {
        out(this.buf);
        this.buf = new Float32Array(this.frames * 2);
        this.n = 0;
      }
    }
  }
}
