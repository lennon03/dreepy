// A small wrapper around OpenJOC's WASM decoder (E-AC-3 JOC, Atmos). No Node-only APIs: it runs in Bun, a Worker and node.
// The class has the shape of the `@audio/decode-*` decoders (decode / flush / free, planar Float32 out), so it can stand in for them.

import type { BuiltinHead, HrtfId } from "./openjoc-hrtf";

/** `ptsSamples`: only from decodePacket, the output position (in samples) of the first sample, as the stream's timestamps give it. */
export type Pcm = { channelData: Float32Array[]; sampleRate: number; samplesDecoded: number; ptsSamples?: number };
export type JocOptions = {
  /** "virtual": the virtual speakers of the binaural render (7.1.4, or 9.1.6 with `wide`), for a HeadTurner to make two ears of. */
  renderer: "stereo" | "binaural" | "speaker" | "virtual";
  /** Binaural only: which head model: SADIE II D1 KU100 or D2 KEMAR (built-in assets), or a SOFA file (Dreepy's own, or the user's). */
  hrtf?: HrtfId;
  /** Binaural only: the head model's bytes (shared/openjoc-hrtf.ts), for the module built without one inside. Required for a SOFA file. */
  hrtfAsset?: Uint8Array;
  /** Binaural and virtual only: 9.1.6 virtual speakers instead of 7.1.4. */
  wide?: boolean;
  /** Speaker only: a preset layout name, "7.1.4" by default. */
  layout?: string;
};
export type JocStats = Record<"decode" | "render" | "binaural" | "total", { meanMs: number; p95Ms: number; maxMs: number }> & {
  realtimeFactor: number;
  accessUnits: number;
  latencySamples: number;
};

/** The speaker layouts the module knows, by the code the ABI takes. */
export const JOC_LAYOUTS = ["5.1", "7.1", "5.1.4", "7.1.4", "9.1.4", "22.2", "2.0"];

// The module refuses allocations over 4 MiB, but its input buffer is far smaller (about 26 KB: a bigger push fails with a
// misleading "access unit contains N frames" error), so the pushes are small.
const MAX_PUSH = 8192;
const NEED_MORE = 0, FRAME = 1, END = 3, ERROR = -1;
/** Largest block of one HeadTurner.render(), and the step between its buffers' channels. */
export const HEAD_BLOCK = 1024;

// An AudioWorklet has neither TextDecoder nor performance, and the module's messages are plain ASCII.
const text = (bytes: Uint8Array): string => (typeof TextDecoder === "function" ? new TextDecoder().decode(bytes) : String.fromCharCode(...bytes));
const now = (): number => (typeof performance === "object" ? performance.now() : Date.now());

type Exports = Record<string, (...a: number[]) => number | bigint> & { memory: WebAssembly.Memory };

export async function loadOpenJoc(wasm: BufferSource | WebAssembly.Module): Promise<OpenJoc> {
  const imports = { env: { openjoc_wasm_clock_now_ms: now } };
  // (the cast keeps the two instantiate overloads apart for the type checker)
  const made = (await WebAssembly.instantiate(wasm as BufferSource, imports)) as unknown as WebAssembly.Instance | { instance: WebAssembly.Instance };
  const instance = "exports" in made ? made : made.instance;
  return new OpenJoc(instance.exports as unknown as Exports);
}

export class OpenJoc {
  constructor(private api: Exports) {}
  /** Size of the module's linear memory now (it only grows). */
  get memoryBytes(): number { return this.api.memory.buffer.byteLength; }
  /** Makes a decoder; throws when the module cannot (bad options, or an external-HRTF module without its HRTF). */
  create(opts: JocOptions): JocDecoder {
    const a = this.api;
    let handle = 0;
    if (opts.renderer === "speaker") {
      const code = JOC_LAYOUTS.indexOf(opts.layout ?? "7.1.4");
      if (code < 0) throw new Error(`unknown speaker layout ${opts.layout}`);
      handle = Number(a.openjoc_wasm_decoder_create_with_speaker_layout(0, code));
    } else if (opts.renderer === "virtual") {
      a.openjoc_wasm_set_binaural_layout!(opts.wide ? 1 : 0);
      handle = Number(a.openjoc_wasm_decoder_create_virtual_speakers!());
    } else if (opts.renderer === "binaural") {
      const index = opts.hrtf === "kemar" ? 1 : 0;
      a.openjoc_wasm_set_binaural_layout!(opts.wide ? 1 : 0);
      if (opts.hrtf === "dreepy" || opts.hrtf?.startsWith("sofa-")) {
        if (!opts.hrtfAsset) throw new Error("OpenJOC: this head model needs its SOFA file");
        // a custom SOFA file: borrowed only during the create call too, so it is freed right after (also when the create throws)
        const len = opts.hrtfAsset.length;
        const ptr = Number(a.openjoc_wasm_custom_sofa_alloc!(len));
        if (!ptr) throw new Error("OpenJOC: out of memory for the head model");
        try {
          new Uint8Array(a.memory.buffer, ptr, len).set(opts.hrtfAsset);
          handle = Number(a.openjoc_wasm_decoder_create_with_renderer_and_custom_sofa!(0, 1, ptr, len));
        } finally {
          a.openjoc_wasm_dealloc!(ptr, len);
        }
      } else if (opts.hrtfAsset) {
        // the module only borrows the asset during the create call, so its copy is freed right after
        const len = opts.hrtfAsset.length;
        const ptr = Number(a.openjoc_wasm_hrtf_asset_alloc!(len));
        if (!ptr) throw new Error("OpenJOC: out of memory for the head model");
        try {
          new Uint8Array(a.memory.buffer, ptr, len).set(opts.hrtfAsset);
          handle = Number(a.openjoc_wasm_decoder_create_with_renderer_and_hrtf_asset!(0, 1, index, ptr, len));
        } finally {
          a.openjoc_wasm_dealloc!(ptr, len);
        }
      } else {
        handle = Number(a.openjoc_wasm_decoder_create_with_renderer_and_hrtf(0, 1, index));
      }
    } else {
      handle = Number(a.openjoc_wasm_decoder_create_with_renderer(0, 0));
    }
    if (!handle) throw new Error(`OpenJOC could not create the decoder${this.why()}`);
    return new JocDecoder(a, handle);
  }
  /** The module's reason for the create call that failed last, after a colon. */
  private why(): string {
    const a = this.api, len = Number(a.openjoc_wasm_create_error_len!()), ptr = Number(a.openjoc_wasm_create_error_ptr!());
    return len ? `: ${text(new Uint8Array(a.memory.buffer, ptr, len))}` : "";
  }
  /** The ears of the binaural render, with a head that can be turned: it takes what a "virtual" decoder of the same `wide` puts out. */
  createHead(opts: { hrtf: HrtfId; hrtfAsset: Uint8Array; wide?: boolean; sampleRate: number }): HeadTurner {
    const a = this.api, len = opts.hrtfAsset.length;
    const kind = opts.hrtf === "ku100" ? 0 : opts.hrtf === "kemar" ? 1 : 2;
    a.openjoc_wasm_set_binaural_layout!(opts.wide ? 1 : 0);
    const ptr = Number(kind === 2 ? a.openjoc_wasm_custom_sofa_alloc!(len) : a.openjoc_wasm_hrtf_asset_alloc!(len));
    if (!ptr) throw new Error("OpenJOC: out of memory for the head model");
    let handle = 0;
    try {
      new Uint8Array(a.memory.buffer, ptr, len).set(opts.hrtfAsset);
      handle = Number(a.openjoc_wasm_head_create!(kind, opts.sampleRate, ptr, len));
    } finally {
      a.openjoc_wasm_dealloc!(ptr, len);
    }
    if (!handle) throw new Error(`OpenJOC could not load the head${this.why()}`);
    return new HeadTurner(a, handle);
  }
}

/** Virtual speakers in, two ears out. Write `input(c)`, call render(), read `left` and `right`; the views are made fresh each time. */
export class HeadTurner {
  readonly channelCount: number;
  private views: Float32Array[] = []; // inputs, then left and right: kept, an audio thread should not make garbage
  constructor(private api: Exports, private h: number) {
    this.channelCount = Number(api.openjoc_wasm_head_channel_count!(h));
  }
  private view(i: number): Float32Array {
    if (this.views[0]?.buffer !== this.api.memory.buffer) { // the memory grew
      const at = (ptr: string, c: number) => new Float32Array(this.api.memory.buffer, Number(this.api[`openjoc_wasm_head_${ptr}`]!(this.h)) + c * HEAD_BLOCK * 4, HEAD_BLOCK);
      this.views = [...Array.from({ length: this.channelCount }, (_, c) => at("input_ptr", c)), at("output_ptr", 0), at("output_ptr", 1)];
    }
    return this.views[i]!;
  }
  input(channel: number): Float32Array { return this.view(channel); }
  get left(): Float32Array { return this.view(this.channelCount); }
  get right(): Float32Array { return this.view(this.channelCount + 1); }
  render(samples: number): void {
    if (Number(this.api.openjoc_wasm_head_render!(this.h, samples)) !== 0) throw new Error("OpenJOC: cannot render the head");
  }
  /** Turns the head: the listener-to-room rotation (x, y, z, w), x right, y front, z up. False when the head has nothing for it: the pose stays. */
  turn([x, y, z, w]: readonly [number, number, number, number]): boolean {
    return Number(this.api.openjoc_wasm_head_turn!(this.h, x, y, z, w)) === 0;
  }
  free(): void { this.api.openjoc_wasm_head_destroy!(this.h); }
}

/** What is heard alone: a bit per object, and per channel of 7.1.4 (levels.ts). An object that also sounds on a chosen speaker is heard once. */
export interface Solo { objects: number; speakers: number }

export class JocDecoder {
  private freed = false;
  constructor(private api: Exports, private h: number) {}

  private call(name: string, ...args: number[]): number {
    return Number(this.api[`openjoc_wasm_decoder_${name}`]!(this.h, ...args));
  }
  private live(): void {
    if (this.freed) throw new Error("OpenJOC decoder was freed");
  }
  private fail(): never {
    const len = this.call("error_len"), ptr = this.call("error_ptr");
    // the memory may have grown, so the view is made fresh
    const msg = len && ptr ? text(new Uint8Array(this.api.memory.buffer, ptr, len)) : "unknown error";
    throw new Error(`OpenJOC: ${msg}`);
  }

  get sampleRate(): number { this.live(); return this.call("sample_rate"); }
  get channelCount(): number { this.live(); return this.call("channel_count"); }
  /** Audio objects in the stream (0 until the first JOC frame is seen). */
  get objectCount(): number { this.live(); return this.call("object_count"); }
  /** The decoder's complexity class index for the stream (the module's own number; meaning in OpenJOC's docs). */
  get complexity(): number { this.live(); return this.call("complexity_index"); }
  /** The decoder's own message of the last error, or "". */
  get lastError(): string {
    this.live();
    const len = this.call("error_len"), ptr = this.call("error_ptr");
    return len && ptr ? text(new Uint8Array(this.api.memory.buffer, ptr, len)) : "";
  }
  get stats(): JocStats {
    this.live();
    const t = (p: string) => ({ meanMs: this.call(`${p}_mean_ms`), p95Ms: this.call(`${p}_p95_ms`), maxMs: this.call(`${p}_max_ms`) });
    return {
      decode: t("decode"), render: t("render"), binaural: t("binaural"), total: t("total"),
      realtimeFactor: this.call("realtime_factor"),
      accessUnits: this.call("decoded_access_units"),
      latencySamples: this.call("latency_samples"),
    };
  }

  /** The renderer's fixed output delay, in samples (stereo 609; binaural as the module reports it). */
  get latencySamples(): number { this.live(); return this.call("latency_samples"); }

  /**
   * One whole access unit (one MP4 sample, or the frames of one raw AU), labelled `ptsSamples` (its position in the song, in
   * samples). `discontinuity` starts a fresh stream state (a seek). The module ignores the preroll flag, so the caller drops
   * preroll PCM itself. Binaural output lags one call behind (the first call can return nothing); the PCM carries its own position.
   */
  decodePacket(au: Uint8Array, ptsSamples: number, discontinuity = false): Pcm {
    this.live();
    const ptr = Number(this.api.openjoc_wasm_alloc!(au.length));
    if (!ptr) throw new Error("OpenJOC: out of memory");
    let status: number;
    try {
      new Uint8Array(this.api.memory.buffer, ptr, au.length).set(au);
      const push = this.api.openjoc_wasm_decoder_push_packet as unknown as (h: number, p: number, n: number, pts: bigint, flags: number) => number;
      status = Number(push(this.h, ptr, au.length, BigInt(ptsSamples), discontinuity ? 1 : 0));
    } finally {
      this.api.openjoc_wasm_dealloc!(ptr, au.length);
    }
    if (status < 0) this.fail();
    const out = new Collector();
    this.drain(out);
    return out.pcm(this);
  }

  /** Takes any amount of bytes (cut into small pushes) and returns all the PCM ready so far. */
  decode(bytes: Uint8Array): Pcm {
    this.live();
    const out = new Collector();
    for (let at = 0; at < bytes.length; at += MAX_PUSH) {
      const chunk = bytes.subarray(at, at + MAX_PUSH);
      const ptr = Number(this.api.openjoc_wasm_alloc!(chunk.length));
      if (!ptr) throw new Error("OpenJOC: out of memory");
      let status: number;
      try {
        new Uint8Array(this.api.memory.buffer, ptr, chunk.length).set(chunk);
        status = this.call("push_bytes", ptr, chunk.length);
      } finally {
        this.api.openjoc_wasm_dealloc!(ptr, chunk.length);
      }
      // A push yields at most one access unit's PCM and keeps the rest of its bytes, so an empty push goes on with them.
      for (let i = 0; status !== NEED_MORE; i++) {
        if (status === ERROR || i > 100_000) this.fail();
        this.drain(out);
        status = this.call("push_bytes", 0, 0);
      }
      this.drain(out);
    }
    return out.pcm(this);
  }

  /** Ends the stream and returns the tail (the filters' delay). Call reset() before decoding another stream. */
  flush(): Pcm {
    this.live();
    const out = new Collector();
    for (let i = 0; i < 64; i++) {
      const status = this.call("flush");
      if (status === ERROR) this.fail();
      this.drain(out);
      if (status === END) break;
    }
    return out.pcm(this);
  }

  /** Speaker mode: also keep the objects' positions, levels and sound. Take them after every call: takeLevels() and takeSound(), then takePositions(). */
  enablePositions(): void {
    this.live();
    if (this.call("enable_object_positions") !== 0) this.fail();
  }
  /**
   * The level records since the last takePositions(), 4 numbers each: object, start (samples since the last reset), mean square of the
   * object's own sound over the 768 samples from there (with the file's gain for it), and its size as the file gives it (0..1).
   */
  takeLevels(): Float64Array {
    this.live();
    const len = this.call("object_levels_len");
    return len ? new Float64Array(this.api.memory.buffer, this.call("object_levels_ptr"), len).slice() : new Float64Array(0);
  }
  /** The objects' own sound in the access unit decoded last, one object's samples after the other's (16 of them); empty when there is none. */
  takeSound(): Float32Array {
    this.live();
    const len = this.call("object_pcm_len");
    return len ? new Float32Array(this.api.memory.buffer, this.call("object_pcm_ptr"), len).slice() : new Float32Array(0);
  }
  /** The position records since the last call, 7 numbers each: object, start (samples since the last reset), ramp (samples), x, y, z, active. */
  takePositions(): Float64Array {
    this.live();
    const len = this.call("object_positions_len");
    const out = len ? new Float64Array(this.api.memory.buffer, this.call("object_positions_ptr"), len).slice() : new Float64Array(0);
    this.call("clear_object_positions");
    return out;
  }

  /** Plays only some objects (without the bed), some channels of the speaker layout, or with both what those objects send there; null: no limit. Kept over a reset. */
  limit(objects: number | null, speakers: number | null): void {
    this.live();
    if (this.call("set_solo", (objects === null ? 0 : 1) | (speakers === null ? 0 : 2), objects ?? 0, speakers ?? 0) !== 0) throw new Error("OpenJOC: cannot isolate");
  }

  /** Back to a fresh stream, keeping the renderer and the head model. */
  reset(): void {
    this.live();
    if (this.call("reset") !== 0) this.fail();
  }

  free(): void {
    if (this.freed) return;
    this.freed = true;
    this.api.openjoc_wasm_decoder_destroy!(this.h);
  }

  // takes every PCM frame the decoder holds; a frame's memory is only valid until it is consumed
  private drain(out: Collector): void {
    for (let i = 0; i < 4096; i++) {
      if (this.call("receive_pcm") !== FRAME) return;
      const len = this.call("pcm_len"), samples = this.call("pcm_samples"), ptr = this.call("pcm_ptr");
      out.add(new Float32Array(this.api.memory.buffer, ptr, len), samples, this.call("channel_count"), this.call("sample_rate"), Number(this.api.openjoc_wasm_decoder_pcm_pts_samples!(this.h)));
      this.call("consume_pcm");
    }
  }
}

// gathers frames, deinterleaving as they come
class Collector {
  private parts: Float32Array[][] = [];
  private n = 0;
  private ch = 0;
  private rate = 0;
  private pts: number | undefined;
  add(frame: Float32Array, samples: number, channels: number, rate: number, pts: number): void {
    this.pts ??= pts;
    const planes = Array.from({ length: channels }, () => new Float32Array(samples));
    for (let c = 0; c < channels; c++) {
      const p = planes[c]!;
      for (let i = 0, j = c; i < samples; i++, j += channels) p[i] = frame[j]!;
    }
    this.parts.push(planes);
    this.n += samples;
    this.ch = channels;
    this.rate = rate;
  }
  pcm(d: JocDecoder): Pcm {
    if (!this.n) return { channelData: [], sampleRate: this.rate || d.sampleRate, samplesDecoded: 0 };
    const channelData = Array.from({ length: this.ch }, () => new Float32Array(this.n));
    let at = 0;
    for (const planes of this.parts) {
      for (let c = 0; c < this.ch; c++) channelData[c]!.set(planes[c]!, at);
      at += planes[0]!.length;
    }
    return { channelData, sampleRate: this.rate, samplesDecoded: this.n, ...(this.pts !== undefined && this.pts >= 0 ? { ptsSamples: this.pts } : {}) };
  }
}

// ---------- the link to @audio/decode-eac3 ----------
// stubs/openjoc-eac3 stands in for that package (package.json overrides). Its decoder() asks this hook, which the app sets
// with configureOpenJoc() before decoding. The setup runs (and the wasm is read) only when an E-AC-3 song is decoded.
const HOOK = Symbol.for("dreepy.openjoc");

export type JocSetup = {
  wasm: BufferSource | WebAssembly.Module;
  renderer: "stereo" | "binaural";
  hrtf?: BuiltinHead;
  hrtfAsset?: Uint8Array;
};
/** How an Atmos song plays: for speakers, or on headphones with a head, on 7.1.4 virtual speakers or (+916) on 9.1.6. */
export type SpatialRender = "stereo" | `binaural-${HrtfId}` | `binaural-${HrtfId}+916`;
type Hook = { make: () => Promise<JocDecoder> };
let used: SpatialRender | null = null;

/** How the E-AC-3 decoders made since configureOpenJoc render (null until one was made). */
export const spatialRender = (): SpatialRender | null => used;

/** Sets how E-AC-3 is decoded. `setup` is called once, at the first E-AC-3 decoder. */
export function configureOpenJoc(setup: () => Promise<JocSetup>): void {
  let ready: Promise<{ joc: OpenJoc; cfg: JocSetup }> | null = null;
  used = null;
  const hook: Hook = {
    make: async () => {
      ready ??= setup().then(async (cfg) => ({ cfg, joc: await loadOpenJoc(cfg.wasm) }));
      const { joc, cfg } = await ready.catch((e) => { ready = null; throw e; });
      const d = joc.create({ renderer: cfg.renderer, hrtf: cfg.hrtf, hrtfAsset: cfg.hrtfAsset });
      used = cfg.renderer === "binaural" ? `binaural-${cfg.hrtf ?? "ku100"}` : "stereo";
      return d;
    },
  };
  (globalThis as Record<symbol, unknown>)[HOOK] = hook;
}

/** A decoder for E-AC-3 as the app set it up; throws when configureOpenJoc was not called. */
export async function decoder(): Promise<JocDecoder> {
  const hook = (globalThis as Record<symbol, unknown>)[HOOK] as Hook | undefined;
  if (!hook) throw new Error("E-AC-3 needs OpenJOC, which is not set up (configureOpenJoc was not called)");
  return hook.make();
}
