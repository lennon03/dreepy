// A spatial (E-AC-3 / Atmos) song as a seekable float32 WAV (stereo, or the virtual speakers for a head that turns), decoded by OpenJOC only as the player pulls it.
// A player asks for byte ranges, so any start works: the decoder restarts a few AUs before it (bit-identical to a
// continuous decode) and the output is cut to the bytes asked for. Pure: no Node / Bun APIs, it runs in a service worker.
import type { JocDecoder, Pcm, Solo } from "../openjoc";
import { AU_SAMPLES, type Reader, type Units } from "./units";

const HEADER = 44, PLAIN = 44, WIDE = 68; // the header of a stereo WAV, and of one with more channels
const PREROLL = 3; // AUs decoded and dropped before the first wanted one; 2 is not always clean, more gains nothing
const READ_AHEAD = 128 * 1024;

export const wavSize = (u: Units, channels = 2): number => (channels > 2 ? WIDE : PLAIN) + u.totalSamples * channels * 4;

/** Parse a single "bytes=" range. null = no/ignored header, "invalid" = unsatisfiable. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)(?:\s*,.*)?$/.exec(header.trim());
  if (!m) return null; // malformed: ignore and send the whole file, as the spec allows
  const [, a, b] = m;
  if (a === "" && b === "") return null;
  let start: number, end: number;
  if (a === "") {
    const n = Number(b);
    if (n === 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || start > end) return "invalid";
  return { start, end };
}

/** Decoders of one renderer, reused: a reset is 0.1 ms, a new binaural decoder 140-600 ms. Keeps up to `max` idle ones. */
export class DecoderPool {
  private idle: JocDecoder[] = [];
  constructor(private make: () => JocDecoder | Promise<JocDecoder>, private max = 3) {}
  /** Idle decoders now. */
  get size(): number { return this.idle.length; }
  async acquire(): Promise<JocDecoder> {
    const d = this.idle.pop();
    if (!d) return this.make();
    d.reset();
    return d;
  }
  /** Gives a decoder back; `ok` false (it threw) frees it instead. */
  release(d: JocDecoder, ok = true): void {
    if (ok && this.idle.length < this.max) this.idle.push(d);
    else d.free();
  }
  free(): void {
    for (const d of this.idle.splice(0)) d.free();
  }
}

export type SpatialWav = { status: 200 | 206; headers: Record<string, string>; body: ReadableStream<Uint8Array> | null };
export type WavOptions = {
  units: Units;
  /** Reads the song file (same bytes the units table was made from). */
  read: Reader;
  pool: DecoderPool;
  /** Byte range of the WAV, inclusive, as parseRange gives it. Both left out: the whole file (200). */
  start?: number;
  end?: number;
  /** Only the headers (body null). */
  head?: boolean;
  /** Never pause between access units: for a worker with nothing else to do (the pause costs about 4 ms each). */
  eager?: boolean;
  /** Only these objects or speakers. A 7.1.4 speaker decoder in the pool is mixed down to two channels. */
  solo?: Solo | null;
  /** 2 by default. 12 or 16: the pool's decoders are "virtual" ones, and their speakers are sent as they are. */
  channels?: number;
};

function wavHeader(u: Units, channels: number): Uint8Array {
  const wide = channels > 2, frame = channels * 4, data = u.totalSamples * frame;
  const b = new Uint8Array(wide ? WIDE : PLAIN), v = new DataView(b.buffer), HEADER = b.length;
  b.set([...("RIFF")].map((c) => c.charCodeAt(0)), 0);
  v.setUint32(4, (36 + data) >>> 0, true);
  b.set([..."WAVEfmt "].map((c) => c.charCodeAt(0)), 8);
  v.setUint32(16, wide ? 40 : 16, true);
  v.setUint16(20, wide ? 0xfffe : 3, true); // IEEE float (more than two channels: "extensible", which says it further down)
  v.setUint16(22, channels, true);
  v.setUint32(24, u.sampleRate, true);
  v.setUint32(28, u.sampleRate * frame, true);
  v.setUint16(32, frame, true);
  v.setUint16(34, 32, true);
  if (wide) {
    v.setUint16(36, 22, true); // extension size
    v.setUint16(38, 32, true); // valid bits
    v.setUint32(40, 0, true); // no speaker mask: the channels stay as they are
    b.set([3, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44); // the IEEE float subformat
  }
  b.set([..."data"].map((c) => c.charCodeAt(0)), HEADER - 8);
  v.setUint32(HEADER - 4, data >>> 0, true);
  return b;
}

// lets the event loop run (the server's other requests, a service worker's events) between decodes
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export function spatialWav(o: WavOptions): SpatialWav {
  const { units, read, pool, channels = 2 } = o;
  const size = wavSize(units, channels), HEADER = channels > 2 ? WIDE : PLAIN, FRAME = channels * 4;
  const whole = o.start === undefined && o.end === undefined;
  const start = Math.max(0, o.start ?? 0), end = Math.min(size - 1, o.end ?? size - 1);
  const headers: Record<string, string> = {
    "content-type": "audio/wav", "accept-ranges": "bytes", "cache-control": "no-store", "content-length": String(end - start + 1),
  };
  if (!whole) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  const status = whole ? 200 : 206;
  if (o.head) return { status, headers, body: null };

  const head = start < HEADER ? wavHeader(units, channels).subarray(start, Math.min(end + 1, HEADER)) : null;
  // the sample frames wanted: s0..s1, the first cut `skip` bytes in
  const first = Math.max(start, HEADER) - HEADER, last = end - HEADER;
  const s0 = Math.floor(first / FRAME), s1 = last < 0 ? -1 : Math.floor(last / FRAME);
  let skip = first - s0 * FRAME, left = last < 0 ? 0 : last - first + 1; // body bytes still to send
  const src = left ? new Source(units, read, pool, s0, s1, o.eager, o.solo ?? null, channels) : null;

  let sentHead = !head;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        if (!sentHead) {
          sentHead = true;
          c.enqueue(head!.slice());
        } else {
          let chunk = await src!.next();
          if (!chunk) throw new Error("the spatial stream ended early");
          if (skip) { chunk = chunk.subarray(skip); skip = 0; }
          if (chunk.length > left) chunk = chunk.subarray(0, left);
          left -= chunk.length;
          c.enqueue(chunk as Uint8Array<ArrayBuffer>);
        }
        if (!left) { src?.close(); c.close(); }
      } catch (e) {
        src?.close(false);
        c.error(e);
      }
    },
    cancel() { src?.close(); },
  }, { highWaterMark: 64 * 1024, size: (c) => c?.byteLength ?? 0 });
  return { status, headers, body };
}

const HALF = Math.SQRT1_2;
/** 7.1.4 (levels.ts) to stereo: the front as it is, everything else 3 dB lower on its side, centre and LFE on both. */
const LEFT = [1, 0, HALF, HALF, HALF, 0, HALF, 0, HALF, 0, HALF, 0], RIGHT = [0, 1, HALF, HALF, 0, HALF, 0, HALF, 0, HALF, 0, HALF];
function mixDown(ch: Float32Array[]): Float32Array[] {
  return [LEFT, RIGHT].map((gains) => {
    const out = new Float32Array(ch[0]!.length);
    gains.forEach((g, c) => { const s = ch[c]!; if (g) for (let i = 0; i < out.length; i++) out[i] = out[i]! + g * s[i]!; });
    return out;
  });
}

/** The interleaved float32 bytes of WAV samples s0..s1, about one AU per next(); gives its decoder back when done, closed or failed. */
class Source {
  private d: JocDecoder | null = null;
  private more: JocDecoder | null = null; // the chosen objects on the other speakers, when speakers are chosen too
  private latency = 0;
  private au = 0; // next AU to decode
  private flushed = false;
  private pos: number; // next WAV sample to emit
  private outEnd = 0; // decoder output position after the last PCM
  private closed = false;
  private cache: { at: number; bytes: Uint8Array } = { at: 0, bytes: new Uint8Array(0) };
  constructor(private u: Units, private read: Reader, private pool: DecoderPool, s0: number, private s1: number, private eager = false, private solo: Solo | null = null, private channels = 2) { this.pos = s0; }

  /** The next bytes, or null once everything up to s1 was sent. */
  async next(): Promise<Uint8Array | null> {
    try {
      while (this.pos <= this.s1) {
        if (this.closed) return null;
        if (!this.d) await this.open();
        else if (!this.eager) await tick();
        if (this.closed) return null;
        const out = await this.step();
        if (out) return out;
      }
      this.close();
      return null;
    } catch (e) {
      this.close(false);
      throw e;
    }
  }

  /** Stops and hands the decoder back (`ok` false: it failed, so it is freed). */
  close(ok = true): void {
    this.closed = true;
    if (this.d) this.pool.release(this.d, ok);
    if (this.more) this.pool.release(this.more, ok);
    this.d = this.more = null;
  }

  private async open(): Promise<void> {
    const d = await this.pool.acquire();
    if (this.closed) return void this.pool.release(d); // cancelled while the decoder was being made
    this.d = d;
    const { objects = 0, speakers = 0 } = this.solo ?? {};
    d.limit(this.solo && !speakers ? objects : null, speakers || null);
    if (objects && speakers) {
      const more = await this.pool.acquire();
      if (this.closed) return void this.pool.release(more);
      this.more = more;
      more.limit(objects, ~speakers & 0xfff);
    }
    this.latency = d.latencySamples;
    // output sample t + latency is WAV sample t, so decoding starts PREROLL AUs before the one holding it
    this.au = Math.max(0, Math.floor((this.pos + this.latency) / AU_SAMPLES) - PREROLL);
    this.cache = { at: 0, bytes: new Uint8Array(0) };
    this.startAu = this.au;
  }
  private startAu = 0;

  private async auBytes(a: number): Promise<Uint8Array> {
    const off = this.u.offsets[a]!, n = this.u.sizes[a]!, c = this.cache;
    if (off < c.at || off + n > c.at + c.bytes.length) {
      this.cache = { at: off, bytes: await this.read(off, Math.max(n, READ_AHEAD)) };
    }
    const from = off - this.cache.at;
    if (from + n > this.cache.bytes.length) throw new Error("the song file is shorter than its table says");
    return this.cache.bytes.subarray(from, from + n);
  }

  private both(run: (d: JocDecoder) => Pcm | null): Pcm | null {
    const a = run(this.d!), b = this.more && run(this.more);
    if (!a || !b) return a;
    return { ...a, channelData: a.channelData.map((x, c) => { const y = b.channelData[c]!, out = new Float32Array(x.length); for (let i = 0; i < out.length; i++) out[i] = x[i]! + y[i]!; return out; }) };
  }
  // decodes one AU (or flushes, or pads) and returns the wanted part of what came out
  private async step(): Promise<Uint8Array | null> {
    let pcm: Pcm | null;
    let zeros = 0;
    if (this.au < this.u.count) {
      const a = this.au++;
      const au = await this.auBytes(a);
      if (this.closed) return null;
      pcm = this.both((x) => x.decodePacket(au, a * AU_SAMPLES, a === this.startAu));
    } else if (!this.flushed) {
      this.flushed = true;
      pcm = this.both((x) => x.flush());
    } else {
      pcm = null;
      zeros = Math.min(this.s1 - this.pos + 1, 16384);
    }
    if (pcm && !pcm.samplesDecoded) return null;
    if (this.channels === 2 && pcm?.channelData.length === 12) pcm = { ...pcm, channelData: mixDown(pcm.channelData) };
    if (pcm && pcm.channelData.length !== this.channels) throw new Error(`the spatial render does not have ${this.channels} channels`);
    const n = pcm ? pcm.samplesDecoded : zeros;
    const t = pcm ? (pcm.ptsSamples ?? this.outEnd) - this.latency : this.pos; // WAV sample of the PCM's first sample
    if (pcm) this.outEnd = (pcm.ptsSamples ?? this.outEnd) + n;
    const from = Math.max(t, this.pos), to = Math.min(t + n - 1, this.s1); // WAV samples to take
    if (to < from) return null; // preroll, or beyond the end
    const ch = this.channels, out = new Float32Array((to - this.pos + 1) * ch); // a gap before `from` stays zero
    if (pcm) {
      for (let c = 0; c < ch; c++) {
        const plane = pcm.channelData[c]!;
        for (let w = from, o = (from - this.pos) * ch + c; w <= to; w++, o += ch) out[o] = plane[w - t]!;
      }
    }
    this.pos = to + 1;
    return new Uint8Array(out.buffer);
  }
}
