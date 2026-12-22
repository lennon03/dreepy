// EasyEffects 8 (Linux), the output side of global mode (docs/next/GLOBAL.md): Dreepy sets the gain and the filters of ONE extra
// Equalizer effect through EasyEffects' local socket. The audio never passes through Dreepy.
// Checked against src/local_server.cpp, src/equalizer.cpp and the two kcfg files of EasyEffects master (2026):
//  - socket: $XDG_RUNTIME_DIR/EasyEffectsServer (in a Flatpak EasyEffects puts it in the temp folder instead, which we cannot see: untested).
//  - `set_property:output:equalizer:<id>:[left|right:]<prop>:<value>\n` answers nothing and is live (it sets the KConfigSkeleton
//    property, which the plugin is bound to). `get_property:...\n` answers one line: the value, or error_plugin_not_found,
//    error_property_not_found. Ids count from 0 in the order of the effects' names (`equalizer#0`, `equalizer#1`); how a new id is
//    chosen after one was removed is not in the sources we read, so we probe 0..MAX_ID.
//  - Equalizer: inputGain, outputGain (-36..36 dB), numBands (1..32), mode (0 = IIR), splitChannels, bypass. Per channel and band n:
//    band<n>Gain (-36..36), Frequency (10..24000), Q (0..100), Type, Mode, Slope, Solo, Mute.
//    Type: 0 Off, 1 Bell, 2 Hi-pass, 3 Hi-shelf, 4 Lo-pass, 5 Lo-shelf, 6 Notch, 7 Resonance, 8 Allpass, ...
//    Mode: 0 RLC(BT), 1 RLC(MT), 2 BWC(BT), 3 BWC(MT), 4 LRX(BT), 5 LRX(MT), 6 APO(DR).
//    We use Mode 6: "APO (DR)" is the textbook RBJ biquad as Equalizer APO computes it, which is what shared/math.ts filterResponseDb
//    draws, with the same Q for bells and shelves (EasyEffects itself imports APO's PK, LSC and HSC lines as Bell/Lo-shelf/Hi-shelf
//    in this mode). The other modes (RLC...) are other filters.
//  - With splitChannels off, a change of a left band is copied to the right channel by EasyEffects itself, so we send "left:" only.
//    That copy was read in the sources, not heard: untested.
import { connect } from "node:net";
import { join } from "node:path";
import type { GlobalFilter } from "../shared/global";

export const EE_MIN_VERSION = "8.2.8";
export const EE_MAX_BANDS = 32;
const MAX_ID = 15; // instances probed: equalizer#0 .. equalizer#15
export const EE_GAIN_MIN = -36, EE_GAIN_MAX = 36;

const TYPE_OFF = 0, TYPE_BELL = 1, TYPE_HI_SHELF = 3, TYPE_LO_SHELF = 5, MODE_APO = 6;

export const socketPath = (env: Record<string, string | undefined>): string | null =>
  env.XDG_RUNTIME_DIR ? join(env.XDG_RUNTIME_DIR, "EasyEffectsServer") : null;

// ---------- pure: replies ----------
export type Reply = { kind: "error"; code: string } | { kind: "number"; value: number } | { kind: "text"; value: string };

export function parseReply(line: string): Reply {
  const s = line.replace(/\r?\n$/, "").trim();
  if (s.startsWith("error_")) return { kind: "error", code: s };
  if (s !== "" && Number.isFinite(Number(s))) return { kind: "number", value: Number(s) };
  return { kind: "text", value: s };
}

/** The `get_property` line that asks whether equalizer instance `id` exists. */
export const probeLine = (id: number): string => `get_property:output:equalizer:${id}:numBands\n`;

/** The instance ids that answered a probe of 0..MAX_ID (replies in order). */
export function foundInstances(replies: string[]): number[] {
  return replies.flatMap((r, id) => (parseReply(r).kind === "error" ? [] : [id]));
}
export const probeAll = (): string[] => Array.from({ length: MAX_ID + 1 }, (_, id) => probeLine(id));

export const NEED_SECOND = "Add a second Equalizer effect at the end of the output effects in EasyEffects: Dreepy only controls the last Equalizer and overwrites its settings.";
export const EQ_IN_USE = "The last Equalizer in EasyEffects has your own settings: add a new, empty one after it for Dreepy.";
export const NOT_RUNNING = `EasyEffects is not running. Start EasyEffects ${EE_MIN_VERSION} or newer and Dreepy will connect by itself.`;
export const TOO_OLD = `EasyEffects does not answer Dreepy. It needs version ${EE_MIN_VERSION} or newer.`;

/**
 * Dreepy's instance: the last (highest id) Equalizer, and only when there are two or more: the user's only Equalizer is never touched.
 * The ids are those of the user's output chain; the newest effect has the highest id (not read from the sources: untested).
 */
export function pickInstance(found: number[]): { id: number } | { problem: string } {
  return found.length >= 2 ? { id: Math.max(...found) } : { problem: NEED_SECOND };
}

// ---------- pure: may it be overwritten ----------
const SIDES = ["left", "right"] as const;
const stateKeys = [
  "numBands", "mode", "splitChannels", "inputGain", "outputGain",
  ...SIDES.flatMap((s) => Array.from({ length: EE_MAX_BANDS }, (_, n) => ["Type", "Gain", "Mode"].map((p) => `${s}:band${n}${p}`)).flat()),
];
export const stateLines = (id: number): string[] => stateKeys.map((k) => `get_property:output:equalizer:${id}:${k}\n`);

/**
 * Whether the instance (replies to stateLines) holds nothing of the user's: it still changes nothing (a new one, or Dreepy's after it
 * went flat), or it has the shape Dreepy writes (its own, left with values by a crash). Read again after every restart, nothing is stored.
 */
export function mayOverwrite(replies: string[]): boolean {
  if (replies.length !== stateKeys.length || replies.some((r) => parseReply(r).kind === "error")) return false;
  const at = new Map(stateKeys.map((k, i) => [k, replies[i]!.trim()]));
  const n = (k: string) => Number(at.get(k));
  const split = at.get("splitChannels") === "true" || at.get("splitChannels") === "1";
  const bands = (split ? SIDES : SIDES.slice(0, 1)).flatMap((s) => Array.from({ length: EE_MAX_BANDS }, (_, i) => `${s}:band${i}`));
  const shelfOrBell = (b: string) => [TYPE_BELL, TYPE_HI_SHELF, TYPE_LO_SHELF].includes(n(`${b}Type`));
  const off = (b: string) => n(`${b}Type`) === TYPE_OFF;
  if (n("inputGain") !== 0) return false;
  if (n("outputGain") === 0 && bands.every((b) => off(b) || (shelfOrBell(b) && n(`${b}Gain`) === 0))) return true;
  return !split && n("numBands") === EE_MAX_BANDS && n("mode") === 0 && bands.every((b) => off(b) || (shelfOrBell(b) && n(`${b}Mode`) === MODE_APO));
}

// ---------- pure: what to send ----------
export interface Wanted { gainDb: number; filters: { type: GlobalFilter["type"]; freq: number; q: number; gainDb: number }[] }

const num = (v: number) => String(Math.round(v * 1000) / 1000);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const typeOf = (t: GlobalFilter["type"]) => (t === "lsq" ? TYPE_LO_SHELF : t === "hsq" ? TYPE_HI_SHELF : TYPE_BELL);

export const setLine = (id: number, key: string, value: string): string => `set_property:output:equalizer:${id}:${key}:${value}\n`;

/** The properties (key -> value) the instance should have: the setup of the instance, the gain, then every band. "flat": nothing filters, no gain. */
export function wantedProps(want: Wanted | "flat"): Map<string, string> {
  const p = new Map<string, string>();
  const bands = want === "flat" ? [] : want.filters.slice(0, EE_MAX_BANDS);
  p.set("bypass", "0"); // this instance is Dreepy's
  p.set("mode", "0"); // IIR: no delay
  p.set("splitChannels", "0");
  p.set("numBands", String(EE_MAX_BANDS));
  p.set("outputGain", num(want === "flat" ? 0 : clamp(want.gainDb, EE_GAIN_MIN, EE_GAIN_MAX)));
  for (let n = 0; n < EE_MAX_BANDS; n++) {
    const b = bands[n];
    if (!b) { p.set(`left:band${n}Type`, String(TYPE_OFF)); continue; }
    p.set(`left:band${n}Type`, String(typeOf(b.type)));
    p.set(`left:band${n}Mode`, String(MODE_APO));
    p.set(`left:band${n}Frequency`, num(clamp(b.freq, 20, 20000)));
    p.set(`left:band${n}Q`, num(clamp(b.q, 0.1, 20)));
    p.set(`left:band${n}Gain`, num(clamp(b.gainDb, EE_GAIN_MIN, EE_GAIN_MAX)));
  }
  return p;
}

/** The lines for what differs from `sent` (what EasyEffects was last given, or is known to have). Bands are set before the gain moves. */
export function planCommands(id: number, want: Wanted | "flat", sent: ReadonlyMap<string, string>): { lines: string[]; sent: Map<string, string> } {
  const next = new Map(sent);
  const lines: string[] = [];
  for (const [k, v] of wantedProps(want)) {
    if (sent.get(k) === v) continue;
    lines.push(setLine(id, k, v));
    next.set(k, v);
  }
  return { lines, sent: next };
}

/** A flat instance regardless of what we think it has: the gain and every band off. Always sent, never compared (quit, disable, start). */
export function flatLines(id: number): string[] {
  return [...wantedProps("flat")].filter(([k]) => k === "outputGain" || k.endsWith("Type")).map(([k, v]) => setLine(id, k, v));
}

// ---------- the Convolver ----------
// Checked in the same sources: `set_property:output:convolver:<id>:<key>:<value>`. The response is chosen by name (`kernelName`) from
// <data folder>/easyeffects/irs/<name>.irs, a WAV with 1, 2 or 4 channels (L>L, L>R, R>L, R>R). EasyEffects resamples it.
export const NEED_CONVOLVER = "Add a Convolver effect to the output effects in EasyEffects and leave it empty: Dreepy loads your file into it.";
export const IR_PREFIX = "dreepy-";
const convLine = (id: number, key: string, value: string) => `set_property:output:convolver:${id}:${key}:${value}\n`;
export const probeKernels = (): string[] => Array.from({ length: MAX_ID + 1 }, (_, id) => `get_property:output:convolver:${id}:kernelName\n`);
/** Dreepy's Convolver: the last one that is empty or already holds Dreepy's file; one with the user's own file is never touched. */
export function pickConvolver(replies: string[]): number | null {
  const free = replies.flatMap((r, id) => (/^error_/.test(r.trim()) || (r.trim() !== "" && !r.trim().startsWith(IR_PREFIX)) ? [] : [id]));
  return free.length ? Math.max(...free) : null;
}
export const convolverOn = (id: number, ir: string): string[] =>
  Object.entries({ kernelName: IR_PREFIX + ir, irWidth: "100", autogain: "0", inputGain: "0", outputGain: "0", dry: "-100", wet: "0", bypass: "0" }).map(([k, v]) => convLine(id, k, v));
export const convolverOff = (id: number): string[] => [convLine(id, "bypass", "1")];

// ---------- the socket ----------
/** Sends lines and returns `replies` answer lines. Rejects with an EeError. */
export type Transport = (lines: string[], replies: number) => Promise<string[]>;
export class EeError extends Error { constructor(public kind: "down" | "timeout", msg: string) { super(msg); } }

/** One short connection per batch: nothing to keep alive when EasyEffects restarts. */
export function unixTransport(path: string, timeoutMs = 2000): Transport {
  return (lines, replies) => new Promise((resolve, reject) => {
    let buf = "", settled = false;
    const sock = connect(path);
    const done = (err: EeError | null, out: string[] = []) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      if (err) reject(err); else resolve(out);
    };
    const timer = setTimeout(() => done(new EeError("timeout", "EasyEffects did not answer")), timeoutMs);
    sock.on("connect", () => sock.write(lines.join("")));
    sock.on("data", (d) => {
      buf += d.toString("utf8");
      const got = buf.split("\n");
      if (got.length - 1 >= replies) done(null, got.slice(0, replies));
    });
    sock.on("error", (e) => done(new EeError("down", e.message)));
    sock.on("close", () => done(new EeError("down", "EasyEffects closed the connection")));
  });
}
