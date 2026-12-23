// Direct to DAC, the page's side: the finished sound of the engine (every effect and the volume) goes live to the helper, which
// plays it on the device in exclusive mode (shared/output.ts has the protocol, shared/direct.ts the order of things). The browser's
// own output is set to "none" and the graph is never connected to the speakers while this is in use.
import { TAP_FRAMES } from "../../shared/direct-tap";
import { DIRECT_OFF, directStep, readTakeover, takeOver, volumeOnLeaving, type DirectEffect, type DirectEvent, type DirectState, type Phase, type Takeover } from "../../shared/direct";
import { HELPER_PORT } from "../../shared/helper";
import type { OutputInfo, OutputStatus } from "../../shared/output";
import type { WindowsVolume } from "../../shared/types";
import type { DirectWorkerIn, DirectWorkerOut } from "../pwa/direct-worker";
import type { Engine } from "./engine";
import { outputInfo } from "./output.svelte";

export const direct = $state({
  phase: "off" as Phase,
  /** Dreepy's volume has taken the system volume over: it is not counted any more, anywhere. */
  shifted: false,
  /** From the engine to the device, seconds. */
  delaySec: 0,
  status: null as OutputStatus | null,
  /** Why it is not playing: shown in the card too, until the next try. */
  error: null as string | null,
});

export interface DirectHost {
  engine: Engine;
  /** Pauses the player; resolves once it is silent. */
  pause(): Promise<void>;
  say(message: string): void;
  /** What the helper reads as the system volume; null when it cannot. */
  systemVolume(): Promise<WindowsVolume | null>;
  volume(): number;
  /** Sets the player volume while nothing sounds. */
  setVolume(db: number): void;
}

type Sink = AudioContext & { setSinkId?: (id: string | { type: "none" }) => Promise<void> };

/** Why this browser cannot, or null. It must be able to run the sound with no output device of its own. */
export const directUnsupported = (): string | null =>
  typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype && typeof AudioWorkletNode !== "undefined" ? null : "Direct to DAC needs Chrome or Edge.";

/** Why the helper cannot, or null. */
export function directProblem(info: OutputInfo | "none" | "old"): string | null {
  if (info === "none") return "The helper is not running. Start it, or download it.";
  if (info === "old") return "Direct to DAC needs a newer helper.";
  if (!info.supported) return info.problem;
  return info.live ? null : "Direct to DAC needs a newer helper.";
}

/** The takeover's record, from the shift until Direct to DAC is left (shared/direct.ts): a reload goes on from it. */
const RECORD = "dreepy.takeover";
let record: Takeover | null = (() => { try { return readTakeover(localStorage.getItem(RECORD)); } catch { return null; } })();
function keep(next: Takeover | null) {
  record = next;
  try { if (next) localStorage.setItem(RECORD, JSON.stringify(next)); else localStorage.removeItem(RECORD); } catch {}
}
let leaving: Promise<void> | null = null;
let host: DirectHost;
let state: DirectState = DIRECT_OFF;
let system: WindowsVolume | null = null;
let worker: Worker | null = null;
let node: AudioWorkletNode | null = null;
let id = "";
let count = 0;
let known = false; // the helper has said something about our sound
let attempt: Promise<boolean> | null = null;
let answered: ((error: string | null) => void) | null = null;
const loaded = new WeakSet<AudioContext>();
const client = Math.random().toString(36).slice(2, 12);

export function directHost(h: DirectHost): void { host = h; }

const post = (m: DirectWorkerIn, transfer: Transferable[] = []) => worker?.postMessage(m, transfer);

function perform(f: DirectEffect): void {
  if (f.do === "block") host.engine.setOutput("silent");
  else if (f.do === "pause") void host.pause();
  else if (f.do === "say") { if (f.message) host.say((direct.error = f.message)); }
  else if (f.do === "shift-volume") {
    keep(takeOver(host.volume(), system));
    host.setVolume(record!.set);
  } else if (f.do === "give-back") {
    if (!record) return;
    const db = volumeOnLeaving(record, host.volume(), system);
    keep(null);
    host.setVolume(db);
  }
  else if (f.do === "disconnect") {
    host.engine.setOutput("silent");
    node?.disconnect();
    node = null;
    post({ type: "close" });
    worker = null;
    direct.status = null;
    direct.delaySec = 0;
    host.engine.setViewDelay(0);
    answered?.("");
  } else if (f.do === "send") {
    if (f.cmd === "open") post({ type: "send", command: { type: "live", cmd: "open", id, rate: host.engine.sampleRate } });
    else if (f.cmd === "idle") post({ type: "send", command: { type: "live", cmd: "idle", drain: f.drain } });
    else post({ type: "send", command: { type: "live", cmd: f.cmd } });
  }
  // "connect" is connect(); "unblock" is done by leave(), which has to wait for the browser
}

function apply(e: DirectEvent): void {
  const [next, effects] = directStep(state, e);
  state = next;
  direct.phase = next.phase;
  direct.shifted = next.shifted;
  for (const f of effects) perform(f);
}

function heard(s: OutputStatus): void {
  if (s.load !== id) {
    // another window took the helper, or the helper let go
    if (known) apply({ type: "failed", message: s.load ? "Another window uses the output device now." : "The helper let the output device go." });
    return;
  }
  known = true;
  direct.status = s;
  if (s.state === "failed") {
    const message = s.error?.message ?? "The output device failed";
    answered?.(message);
    apply({ type: "failed", message });
    return;
  }
  answered?.(null);
  if (s.delayMs != null && s.state === "playing") { // (paused or stopped, the buffer is empty: not the delay of music)
    const delay = s.delayMs / 1000 + TAP_FRAMES / host.engine.sampleRate;
    // small changes are the buffer breathing: the picture and the seek bar must not follow them
    if (Math.abs(delay - direct.delaySec) > 0.025) { direct.delaySec = delay; host.engine.setViewDelay(delay); }
  }
}

const within = <T>(ms: number, message: string, f: (done: (v: T) => void, fail: (e: Error) => void) => void): Promise<T> =>
  new Promise((done, fail) => {
    const t = setTimeout(() => fail(new Error(message)), ms);
    f((v) => { clearTimeout(t); done(v); }, (e) => { clearTimeout(t); fail(e); });
  });

/** After a reload, with Direct to DAC still chosen: the volume is as the person left it, and counts as taken over. */
export function restoreDirect(): void {
  if (!record || state.shifted) return;
  state = { ...state, shifted: true };
  direct.shifted = true;
  host.setVolume(record.now);
}
/** A record that no choice belongs to is dropped; nothing is raised for it. */
export const forgetDirect = () => keep(null);
/** The person's volume while it is taken over, for the record. */
export function directVolume(db: number): void {
  if (state.shifted && record && db !== record.now) keep({ ...record, now: db });
}

/** Blocks the speakers at once; the helper is asked when something is to sound. */
export function chooseDirect(): void { apply({ type: "choose" }); }

async function connect(): Promise<boolean> {
  apply({ type: "engage" });
  direct.error = null;
  const still = () => state.phase === "opening";
  try {
    const why = directUnsupported();
    if (why) throw new Error(why);
    const ctx = host.engine.ctx as Sink | null;
    if (!ctx) throw new Error("The sound could not be started");
    const info = await outputInfo();
    const problem = directProblem(info);
    if (problem) throw new Error(problem);
    system = state.shifted ? null : await host.systemVolume();
    if (!still()) return false;
    await ctx.setSinkId!({ type: "none" });
    if (!loaded.has(ctx)) { await ctx.audioWorklet.addModule("/direct-worklet.js"); loaded.add(ctx); }
    await host.engine.hold();
    if (!still()) return false;
    void ctx.resume();
    const tap = new AudioWorkletNode(ctx, "direct-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
    const channel = new MessageChannel();
    tap.port.postMessage({ port: channel.port1 }, [channel.port1]);
    const w = new Worker("/direct-worker.js", { type: "module" });
    node = tap;
    worker = w;
    id = `${client}-${++count}`;
    known = false;
    await within<void>(5000, "The helper is not running", (done, fail) => {
      w.onerror = () => fail(new Error("Direct to DAC could not start"));
      let open = false;
      w.onmessage = (e: MessageEvent<DirectWorkerOut>) => {
        if (worker !== w) return;
        if (e.data.type === "open") { open = true; done(); }
        else if (e.data.type === "status") heard(e.data.status as OutputStatus);
        else if (open) apply({ type: "failed", message: "The helper stopped. Playback is paused." });
        else fail(new Error("The helper is not running"));
      };
      post({ type: "open", url: `ws://127.0.0.1:${HELPER_PORT}/ws/output?client=${client}`, port: channel.port2 }, [channel.port2]);
    });
    if (!still()) return false;
    tap.connect(ctx.destination); // there is no device behind it: this only keeps the node running
    host.engine.setOutput(tap);
    const opened = within<string | null>(8000, "The helper does not answer", (done) => { answered = done; });
    apply({ type: "opened" });
    const error = await opened;
    answered = null;
    return error === null && direct.phase === "open";
  } catch (e) {
    answered = null;
    apply({ type: "failed", message: (e as Error).message });
    return false;
  }
}

/** The sound goes to the helper from here on; false when it cannot (why has been said, and nothing sounds). */
export function engageDirect(): Promise<boolean> {
  if (leaving) return leaving.then(engageDirect);
  chooseDirect();
  if (state.phase === "open") return Promise.resolve(true);
  attempt ??= connect().finally(() => (attempt = null));
  return attempt;
}

export const directPlay = () => apply({ type: "play" });
export const directIdle = (drain = false) => apply({ type: "idle", drain });
export const directFlush = () => apply({ type: "flush" });
/** Lets the device go and keeps the choice: the next play takes it again. */
export const directDrop = (message = "") => { if (state.phase !== "off" && state.phase !== "cold") apply({ type: "failed", message }); };

/** The browser plays again (another choice, or the player went away): paused and silent first, the volume given back, and it stays paused. */
export function leaveDirect(): Promise<void> {
  if (state.phase === "off" && !state.shifted) return Promise.resolve();
  leaving ??= (async () => {
    await host.pause();
    await host.engine.hold();
    const ctx = host.engine.ctx as Sink | null;
    system = state.shifted ? await host.systemVolume() : null;
    apply({ type: "leave" });
    direct.error = null;
    try { await ctx?.setSinkId?.(""); } catch {} // should it refuse, the browser stays silent
    host.engine.setOutput("speakers");
  })().finally(() => (leaving = null));
  return leaving;
}
