// The app's sound on a USB DAC without Android resampling, mixing or turning it down: Android 14's bit-perfect mixer, else Dreepy's own
// USB driver (UsbOutputPlugin.java). Dreepy's own processing stays: the chain the website uses runs at the song's sample rate and ends in a
// worklet (tap.ts) instead of the speakers, whose samples go to native over the "dreepyPcm" message object. The DAC's clock sets the
// pace: when native has enough, the audio context is held until native says it has run down.
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Track } from "../../../shared/types";
import { host } from "../../core/host";
import { engine, player } from "../../core/store.svelte";
import { volumeUnused } from "../shims/volume";
import { followedDb, heard, type Heard } from "./follow";
import { formatOf, khz, type SongFormat } from "./format";
import { TAP } from "./tap";

export interface Dac { name: string; formats: { rate: number; bits: number }[] }
/** `problem`: why neither route can run here; `driver`: why our own cannot. `formats` are the mixer's. */
export interface Devices { sdk: number; problem?: string; driver?: string; devices: Dac[] }
export interface Status {
  open: boolean; sdk: number; bitPerfect?: boolean; accepted?: string; device?: string; routed?: string;
  rate?: number; bits?: number; sourceBits?: number; trackRate?: number; trackEncoding?: number;
  underruns?: number; starved?: number; dropped?: number; written?: number; queued?: number;
  route?: "mixer" | "usb";
  /** Our driver only: the DAC said the rate back and transfers go out; the DAC's volume, absent when it has none. */
  confirmed?: boolean; rateRead?: boolean; transfers?: number; errors?: number; feedback?: number; report?: string;
  volume?: { db: number; min: number; max: number };
}
interface Native {
  devices(): Promise<Devices>;
  open(o: { device?: string; rate: number; sourceBits: number; route: Route }): Promise<Status & { ok: boolean; reason?: string; needsPermission?: boolean }>;
  close(o?: { forget: boolean }): Promise<void>;
  permit(o: { device?: string }): Promise<void>;
  volume(o: { db: number }): Promise<Status>;
  status(): Promise<Status>;
  addListener(event: "devices" | "volume", listener: () => void): Promise<PluginListenerHandle>;
  addListener(event: "lost", listener: (e: { reason: string }) => void): Promise<PluginListenerHandle>;
}
/** Native's message object: ArrayBuffers of samples and command strings go in order, its answers come back. */
interface Pipe { postMessage(data: ArrayBuffer | string): void; onmessage: ((e: { data: string }) => void) | null }

const KEY = "dreepy.usb";
export type Route = "auto" | "mixer" | "usb";
const saved = (): { on: boolean; device: string | null; follow: boolean; route: Route; pure: boolean } => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return { on: v?.on === true, device: typeof v?.device === "string" ? v.device : null, follow: v?.follow === true, route: v?.route === "mixer" || v?.route === "usb" ? v.route : "auto", pure: v?.pure === true };
  } catch { return { on: false, device: null, follow: false, route: "auto", pure: false }; }
};

export const usb = $state({
  ...saved(),
  /** The song of the player goes to the DAC. */
  active: false,
  /** Why it does not, while the setting is on. */
  note: null as string | null,
  /** Our driver could play it, once Android's USB permission is given. */
  needsPermission: false,
  /** What Android reported for the song that is open. */
  status: null as Status | null,
  list: null as Devices | null,
  /** The context's rate, and whether the WebView runs it without any output of its own. */
  contextRate: 0,
  silentSink: false,
});
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ on: usb.on, device: usb.device, follow: usb.follow, route: usb.route, pure: usb.pure })); } catch {} };

let native: Native;
const pipe = () => (window as unknown as { dreepyPcm?: Pipe }).dreepyPcm;
const send = (data: ArrayBuffer | string) => pipe()?.postMessage(data);

const dacDb = () => followedDb(usb.follow, usb.active, usb.status);
export function setFollow(on: boolean): void {
  usb.follow = on;
  keep();
}

// What the DAC's volume just did. Sound on its way carries the boost for the level before: a large rise drops it.
let waiting: Heard | null = null;
function newStatus(s: Status): void {
  const before = dacDb();
  usb.status = s;
  const r = heard(waiting, before, dacDb(), player.playing, performance.now());
  waiting = r.heard;
  if (!r.drop) return;
  link?.node.port.postMessage("flush");
  send("flush");
}

// ---------- the running context ----------
interface Link { ctx: AudioContext; el: HTMLAudioElement; node: AudioWorkletNode }
let link: Link | null = null;
let format = ""; // rate and bits that are open
let ended = false; // the song ran to its end: what is queued still plays
let full = false; // the context is held until native runs low
let emptied: (() => void) | null = null;

function answered(data: string) {
  const [what, n] = data.split(":");
  const frames = Number(n);
  if (!link) return;
  const { ctx } = link, rate = ctx.sampleRate;
  // again while held: a press of play resumes the context by itself
  if (what === "q" && frames > rate * 0.7) {
    full = true;
    void ctx.suspend();
    send(`wake:${Math.round(rate * 0.45)}`);
  } else if (what === "low") {
    if (frames === 0) emptied?.();
    goOn();
  }
}

/** The context was held for a full buffer: not any more. */
function goOn() {
  if (!full) return;
  full = false;
  void link?.ctx.resume();
}

function attach(ctx: AudioContext, node: AudioWorkletNode) {
  const l: Link = (link = { ctx, el: engine.el, node });
  const { el } = l;
  let tested = false;
  full = false;
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (link !== l) return;
    const testing = player.testing; // Set by ear's test song plays without the element
    // paused, the chain puts out zeros, which are not sent; a fade's tail is
    if (el.paused && !testing) {
      if (tested) { tested = false; send("pause"); }
      if (e.data.every((v) => v === 0)) return;
    } else if (testing) { tested = true; send("play"); }
    send(e.data.buffer as ArrayBuffer);
  };
  const on = (type: string, f: () => void) => el.addEventListener(type, () => { if (link === l) f(); });
  on("play", () => { ended = false; send("play"); });
  on("pause", () => send(el.ended ? "drain" : "pause"));
  on("ended", () => { ended = true; send("drain"); });
  on("seeking", () => {
    const loop = player.loop; // the passage loop goes back by itself: its end is still to be heard
    if (ended || (loop && Math.abs(el.currentTime - loop.startSec) < 0.05)) return;
    node.port.postMessage("flush");
    send("flush");
  });
}

async function sink(ctx: AudioContext): Promise<AudioNode> {
  const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  // no output of the WebView's own at all, where it can do that (else its output only ever gets the tap's silence)
  try {
    const c = ctx as AudioContext & { setSinkId?: (id: { type: "none" }) => Promise<void> };
    await c.setSinkId?.({ type: "none" });
    usb.silentSink = !!c.setSinkId;
  } catch { usb.silentSink = false; }
  const node = new AudioWorkletNode(ctx, "usb-tap", { outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
  node.connect(ctx.destination);
  usb.contextRate = ctx.sampleRate;
  attach(ctx, node);
  return node;
}

// ---------- each song ----------
async function songFormat(t: Track, src: string): Promise<SongFormat | null> {
  if (t.spatial) return { rate: 48000, bits: 0, channels: 2 }; // the Atmos render
  const { parseBlob } = await import("music-metadata");
  return formatOf((await parseBlob(await (await fetch(src)).blob(), { skipCovers: true })).format);
}

// `link` stays: the same context and tap serve the next output, and native drops what comes while none is open
async function close(forget = false): Promise<void> {
  format = "";
  goOn();
  usb.status = null;
  usb.needsPermission = false;
  setActive(false);
  await native.close({ forget }).catch(() => {});
}

function setActive(on: boolean) {
  usb.active = on;
  volumeUnused(on); // the phone's volume does nothing to this output, so the boost must not follow it
}

/**
 * The song plays the normal way, and why. Coming off our own driver it waits for a press of play: Android has to take the DAC back (till
 * then the sound would come out of the speaker), and the phone's volume, which did nothing until now, counts again.
 */
async function normal(reason: string | null): Promise<{ paused?: boolean }> {
  const paused = usb.status?.route === "usb";
  await close();
  usb.note = reason;
  return { paused };
}

let used = false; // once used, a song must be able to take it away again
let opening = false; // a song is being set up: what arrives meanwhile is not a new DAC

async function prepare(t: Track, src: string) {
  if (!usb.on) { used = false; return normal(null); }
  if (!pipe()) return normal(usb.list?.problem ?? "This phone cannot send the sound to the app");
  let song: SongFormat | null = null;
  try { song = await songFormat(t, src); } catch {}
  if (!song) return normal("The file's sample rate cannot be read");
  if (song.channels > 2) return normal(`A ${song.channels}-channel file: the DAC gets stereo only`);
  const next = `${song.rate}:${song.bits}`;
  if (link && !ended) {
    link.node.port.postMessage("flush"); // also what the tap still holds of the last song
    send("flush");
  }
  else if (usb.active && next !== format) await drain(); // the end of the last song, before the DAC changes rate
  ended = false;
  const r = await native.open({ device: usb.device ?? undefined, rate: song.rate, sourceBits: song.bits, route: usb.route });
  if (!r.ok) {
    const out = await normal(r.reason ?? "The DAC could not be opened");
    usb.needsPermission = !!r.needsPermission;
    return out;
  }
  usb.needsPermission = false;
  format = next;
  goOn(); // a new output knows nothing of a buffer that was full
  usb.note = null;
  usb.status = r;
  setActive(true);
  return { rate: song.rate, sink };
}

async function drain() {
  await new Promise<void>((done) => {
    const timer = setTimeout(done, 3000);
    emptied = () => { emptied = null; clearTimeout(timer); setTimeout(done, 300); }; // (and what the track itself holds)
    send("drain");
    send("wake:0");
  });
}

// ---------- the switch, the device ----------
const pauseAndReload = () => {
  if (player.playing) player.toggle();
  player.reloadOutput(); // loads paused: nothing gets louder by itself
};

export function setUsb(on: boolean): void {
  usb.on = on;
  if (on) used = true;
  else usb.note = null;
  keep();
  pauseAndReload();
  if (!on) void close(true);
  else askIfNeeded();
}

// the tap that switched it on (or chose the DAC or route) is one Android's question can come from; not asked where the mixer is
// meant to take it
function askIfNeeded() {
  if (usb.route === "mixer") return;
  if (usb.route === "usb" || !usb.list?.devices.some((d) => (usb.device === null || d.name === usb.device) && d.formats.length)) allowUsb();
}

/** Another way to the DAC: stop, give the DAC back, load again paused. */
export async function setRoute(route: Route): Promise<void> {
  usb.route = route;
  keep();
  if (!usb.on) return;
  const driven = usb.status?.route === "usb";
  await player.halt();
  await close(true);
  // Android needs a moment to have the DAC back before its mixer can take it
  if (driven) await new Promise((r) => setTimeout(r, 1500));
  player.reloadOutput();
  askIfNeeded();
}

/** Both ways stop first: the chain and the bare file must not follow each other while playing. */
export async function setPure(on: boolean): Promise<void> {
  if (usb.on) await player.halt();
  usb.pure = on;
  keep();
  if (usb.on) player.reloadOutput(); // what waits was made the other way
}

/** Android's USB permission, for our own driver. */
export function allowUsb(): void {
  void native.permit({ device: usb.device ?? undefined }).catch(() => {});
}

export async function setDacVolume(db: number): Promise<void> {
  try { newStatus(await native.volume({ db })); } catch {}
}

export function setDac(name: string | null): void {
  usb.device = name;
  keep();
  if (!usb.on) return;
  void close(true).then(() => { pauseAndReload(); askIfNeeded(); });
}

export async function refreshDevices(): Promise<void> {
  try { usb.list = await native.devices(); } catch { usb.list = null; }
}

export async function refreshStatus(): Promise<void> {
  if (usb.active) try { newStatus(await native.status()); } catch {}
}

export function startUsb(): void {
  native = registerPlugin<Native>("UsbOutput");
  host.dacDb = dacDb;
  host.pure = () => usb.pure && usb.active;
  const p = pipe();
  if (p) p.onmessage = (e) => answered(e.data);
  used = usb.on;
  host.output = (t, src) => {
    if (!usb.on && !used) return null;
    opening = true;
    return prepare(t, src).finally(() => (opening = false));
  };
  void native.addListener("volume", () => void refreshStatus());
  void native.addListener("lost", ({ reason }) => {
    if (player.playing) player.toggle(); // never on to the speaker
    void normal(reason).then(() => player.reloadOutput());
  });
  void native.addListener("devices", () => void refreshDevices().then(() => {
    // a DAC arrived: the song moves to it, paused
    const there = usb.list?.devices.some((d) => usb.device === null || d.name === usb.device);
    if (usb.on && !usb.active && !opening && there && !usb.list?.problem) pauseAndReload();
  }));
}
