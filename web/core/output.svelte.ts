// Bit-perfect playback: the setting (with Direct to DAC, whose page side is direct.svelte.ts), what the helper says about it, and HelperAudio, which the player uses in place of its
// <audio> element while the helper plays the song (shared/output.ts has the protocol). It talks to the helper on localhost
// directly, not through the extension: song files are too big for its messages.
import { untrack } from "svelte";
import { isOutputMode, type OutputMode } from "../../shared/direct";
import { HELPER_PORT } from "../../shared/helper";
import type { OutputCommand, OutputInfo, OutputStatus } from "../../shared/output";
import { useHelper } from "./helper.svelte";

const BASE = `127.0.0.1:${HELPER_PORT}`;
const KEY = "dreepy.output", OLD = "dreepy.bitperfect"; // the old one is still written: bit-perfect stays bit-perfect
const saved = (): OutputMode => {
  try {
    const mode = localStorage.getItem(KEY);
    return isOutputMode(mode) ? mode : localStorage.getItem(OLD) === "1" ? "exact" : "off";
  } catch { return "off"; }
};
const first = saved();

export const bit = $state({
  /** Bit-perfect is chosen. */
  on: first === "exact",
  /** Direct to DAC is chosen. */
  direct: first === "direct",
  /** Tools that work on the browser's sound (Set by ear, Compare, the markers) take it back while they run. */
  borrowed: 0,
  /** Counts the changes of the output device: the song has to be loaded again. */
  device: 0,
  /** The guard: a song would start at full level after quieter sound. Set by the player; the dialog takes it. */
  warn: false,
  /** The song of the player is in the helper. */
  using: false,
  /** Why the song of the player is not in the helper, while bit-perfect is on. */
  note: null as string | null,
  status: null as OutputStatus | null,
});

export const outputMode = (): OutputMode => (bit.on ? "exact" : bit.direct ? "direct" : "off");

export function setOutputMode(mode: OutputMode): void {
  if (mode !== "off") useHelper();
  try { localStorage.setItem(KEY, mode); localStorage.setItem(OLD, mode === "exact" ? "1" : "0"); } catch {}
  bit.on = mode === "exact";
  bit.direct = mode === "direct";
}

/** Until the returned function is called, songs play through the browser. Safe to call in an effect. */
export function borrowSound(): () => void {
  untrack(() => bit.borrowed++);
  return () => untrack(() => bit.borrowed--);
}

/** What the player bar and the settings say about the song now; null when there is nothing to say. */
export function bitLabel(): { short: string; long: string; good: boolean } | null {
  if (!bit.on) return null;
  if (!bit.using) return bit.note ? { short: "Not bit-perfect", long: bit.note, good: false } : null;
  const s = bit.status, out = s?.output;
  if (!s || !out) return { short: "Direct", long: "Songs go to your DAC through the helper. Set the volume there or on your amplifier.", good: false };
  const format = `${out.rate / 1000} kHz, ${out.bits}-bit${out.float ? " float" : ""}${s.device ? `, ${s.device}` : ""}`;
  if (s.bitPerfect) return { short: "Bit-perfect", long: format, good: true };
  if (s.bitPerfect === false) return { short: "Not bit-perfect", long: `${s.reason}. ${format}`, good: false };
  return { short: "Direct", long: format, good: false };
}

const put = async (command: OutputCommand): Promise<void> => {
  const r = await fetch(`http://${BASE}/api/output`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(command) });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "The helper refused");
};

/** "none": no helper answers. "old": a helper from before bit-perfect. */
export async function outputInfo(): Promise<OutputInfo | "none" | "old"> {
  try {
    const r = await fetch(`http://${BASE}/api/output`);
    if (r.status === 404) return "old";
    return r.ok ? ((await r.json()) as OutputInfo) : "none";
  } catch { return "none"; }
}

export async function setOutputDevice(id: string | null): Promise<void> {
  await put({ cmd: "device", value: id });
  bit.device++;
}

const abort = () => new DOMException("Superseded", "AbortError");

/**
 * The part of HTMLAudioElement the player uses, played by the helper. Events: "loadedmetadata", "playing", "ended", "error"
 * (see `error`) and "taken" (another window started a song, or the helper let the device go).
 */
export class HelperAudio extends EventTarget {
  error: { code: string; message: string } | null = null;
  duration = NaN;
  private readonly client = Math.random().toString(36).slice(2, 12);
  private source = "";
  private id = ""; // the id of the song given to the helper; "" none
  private count = 0;
  private wanted = false; // playing was asked for
  private running = false;
  private known = false; // the helper has said what the song is
  private over = false;
  private position = 0;
  private at = 0; // performance.now() when `position` was true
  private seeking = 0; // seeks on their way: positions said meanwhile are old
  private sock: WebSocket | null = null;
  private chain: Promise<unknown> = Promise.resolve(); // requests keep their order
  private waiting: ((playing: boolean) => void) | null = null;

  get src() { return this.source; }
  set src(url: string) { this.source = url; }
  getAttribute(_name: "src"): string | null { return this.source || null; }
  removeAttribute(_name: "src"): void { this.source = ""; }

  get currentTime(): number {
    const t = this.running ? this.position + (performance.now() - this.at) / 1000 : this.position;
    return this.duration > 0 ? Math.min(t, this.duration) : t;
  }
  set currentTime(t: number) {
    this.position = t;
    this.at = performance.now();
    this.over = false;
    const id = this.id;
    if (!id) return; // no song yet: load() starts there
    this.seeking++;
    void this.queue(async () => { if (id === this.id) await put({ cmd: "seek", value: t }); })
      .catch(() => {})
      .finally(() => setTimeout(() => this.seeking--, 200));
  }

  /** Takes the song at `src`, or with none lets the helper stop and give the device back. */
  load(): void {
    const had = this.id;
    this.id = "";
    this.wanted = this.running = this.known = this.over = false;
    this.position = 0;
    this.duration = NaN;
    this.error = null;
    this.waiting?.(false);
    bit.status = null;
    if (!this.source) {
      if (had) void this.queue(() => put({ cmd: "stop" })).catch(() => {});
      return;
    }
    const id = (this.id = `${this.client}-${++this.count}`), url = this.source;
    void this.queue(async () => {
      if (id !== this.id) return;
      await this.connect();
      const song = await (await fetch(url)).blob();
      if (id !== this.id) return;
      const r = await fetch(`http://${BASE}/api/output/song?load=${id}&client=${this.client}&start=${this.position}&play=0`,
        { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: song });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "The helper refused the song");
    }).catch((e: Error) => { if (id === this.id) this.fail("helper", e instanceof TypeError ? "The helper is not running" : e.message); });
  }

  /** Rejects with an AbortError when it does not come to play; why is told by the "error" event. */
  play(): Promise<void> {
    const id = this.id;
    this.wanted = true;
    this.over = false;
    return this.queue(async () => {
      if (!id || id !== this.id || !this.wanted || this.error) throw abort();
      const playing = new Promise<boolean>((done) => {
        const timer = setTimeout(() => { if (id === this.id) this.fail("helper", "The helper does not answer"); }, 15_000);
        this.waiting = (ok) => { clearTimeout(timer); this.waiting = null; done(ok); };
      });
      await put({ cmd: "play" }).catch(() => this.fail("helper", "The helper is not running"));
      if (!(await playing)) throw abort();
    });
  }

  pause(): void {
    this.position = this.currentTime;
    this.wanted = this.running = false;
    this.waiting?.(false);
    const id = this.id;
    if (id) void this.queue(async () => { if (id === this.id) await put({ cmd: "pause" }); }).catch(() => {});
  }

  /** Resolves once what was asked so far has reached the helper. */
  settled(): Promise<void> { return this.queue(async () => {}); }

  private queue<T>(f: () => Promise<T>): Promise<T> {
    const done = this.chain.then(f);
    this.chain = done.catch(() => {});
    return done;
  }

  private connect(): Promise<void> {
    if (this.sock?.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((ok, no) => {
      const s = new WebSocket(`ws://${BASE}/ws/output?client=${this.client}`);
      s.onopen = () => { this.sock = s; ok(); };
      s.onerror = () => no(new Error("The helper is not running"));
      s.onmessage = (ev) => {
        let m: { type?: string; status?: OutputStatus };
        try { m = JSON.parse(ev.data as string) as typeof m; } catch { return; }
        if (m.type === "output" && m.status) this.heard(m.status);
      };
      s.onclose = () => {
        if (this.sock !== s) return;
        this.sock = null;
        if (this.id) this.fail("helper", "The helper stopped");
      };
    });
  }

  private fail(code: string, message: string): void {
    this.error = { code, message };
    this.running = this.wanted = false;
    this.waiting?.(false);
    this.dispatchEvent(new Event("error"));
  }

  private heard(s: OutputStatus): void {
    if (!this.id) return;
    if (s.load !== this.id) {
      const others = s.load ? !s.load.startsWith(`${this.client}-`) : s.state === "idle";
      if (this.known && others) {
        this.position = this.currentTime;
        this.id = "";
        this.running = this.wanted = false;
        bit.status = null;
        this.dispatchEvent(new Event("taken"));
      }
      return;
    }
    bit.status = s;
    if (s.state === "failed") { if (!this.error) this.fail(s.error?.code ?? "device", s.error?.message ?? "The device failed"); return; }
    if (!this.known && s.source) {
      this.known = true;
      this.duration = s.duration > 0 ? s.duration : NaN;
      this.dispatchEvent(new Event("loadedmetadata"));
    }
    const was = this.running;
    this.running = s.state === "playing" && this.wanted;
    if (!this.seeking) { this.position = s.position; this.at = performance.now(); }
    if (this.running) {
      this.waiting?.(true);
      if (!was) this.dispatchEvent(new Event("playing"));
    } else if (s.state === "ended" && !this.over && this.wanted) {
      this.over = true;
      this.waiting?.(true);
      if (this.duration > 0) this.position = this.duration;
      this.dispatchEvent(new Event("ended"));
    }
  }
}

export const helperAudio = new HelperAudio();
