// The second decode behind the Spatial audio view: one song in 7.1.4, a little ahead of the clock, as band levels (levels.ts),
// object positions and what each object sounds like (kinds.ts). It starts anywhere, skips what is already known and never touches the decode that plays. Pure: a worker drives it.
import type { JocDecoder, Pcm } from "../openjoc";
import { Ear } from "./kinds";
import { HOP, LevelMeter, toByte } from "./levels";
import { AU_SAMPLES, type Reader, type Units } from "./units";

const PREROLL = 6; // access units decoded and dropped after a restart: the filters need 3 (as in stream.ts), the ear EAR_WARM
const NEAR = 64; // frames: a gap this short is decoded through instead of restarting
const READ_AHEAD = 128 * 1024;
/** Numbers per position record: object, start sample in the song, ramp in samples, x, y, z, active. */
export const REC = 7;
/** Objects a song can have. */
export const SLOTS = 16;
/** Bytes per object and frame: a level (levels.ts) and a size (255 = the whole room). */
export const OBJ_STEP = 2;
/** Bytes of object levels per access unit: two frames of every slot. */
export const OBJ_BYTES = 2 * SLOTS * OBJ_STEP;
const LEVEL_REC = 4; // numbers per level record (openjoc.ts)

export const frameCount = (totalSamples: number): number => Math.floor(totalSamples / HOP) + 1;

export interface LevelSink {
  frame(index: number, bytes: Uint8Array): void;
  /** The position records of one access unit (it can have none), and its objects' levels and sounds (Ear in kinds.ts); null where a restart makes them wrong. */
  objects(au: number, records: Float64Array, levels: Uint8Array | null, ear: Uint8Array | null): void;
}

/** `start`: the access unit's first sample, counted as the records count. */
function objectLevels(r: Float64Array, start: number): Uint8Array {
  const out = new Uint8Array(OBJ_BYTES);
  for (let i = 0; i < r.length; i += LEVEL_REC) {
    const s = r[i]!, half = (r[i + 1]! - start) / HOP;
    if (s >= SLOTS || (half !== 0 && half !== 1)) continue;
    const o = (half * SLOTS + s) * OBJ_STEP;
    out[o] = toByte(r[i + 2]!);
    out[o + 1] = Math.round(Math.min(1, Math.max(0, r[i + 3]!)) * 255);
  }
  return out;
}

export class LevelJob {
  readonly frames: number;
  private au = -1; // next access unit; -1 before the first start
  private base = 0; // first access unit since the last reset
  private at = 0; // song sample the meter expects next
  private frame = 0; // next frame the meter gives
  private meter: LevelMeter;
  private ear: Ear;
  private cache: { at: number; bytes: Uint8Array } = { at: 0, bytes: new Uint8Array(0) };
  /** `have`: 1 for every frame that is known already; it is filled in here. `d`: a speaker 7.1.4 decoder with positions on. */
  constructor(private u: Units, private read: Reader, private d: JocDecoder, private have: Uint8Array, private sink: LevelSink) {
    this.frames = frameCount(u.totalSamples);
    this.ear = new Ear(u.sampleRate, SLOTS);
    this.meter = new LevelMeter(u.sampleRate, (i, bytes) => {
      this.frame = i + 1;
      if (i >= this.frames || this.have[i]) return;
      this.have[i] = 1;
      sink.frame(i, bytes);
    });
  }

  /** The first unknown frame from `from` on, before `to`; -1 when there is none. */
  missing(from: number, to: number): number {
    for (let i = Math.max(0, from), end = Math.min(to, this.frames); i < end; i++) if (!this.have[i]) return i;
    return -1;
  }

  /** Decodes one access unit towards the first unknown frame between the two song samples. False when there is nothing to do. */
  async step(from: number, to: number): Promise<boolean> {
    const want = this.missing(Math.floor(from / HOP), Math.ceil(to / HOP));
    if (want < 0) return false;
    if (this.au < 0 || want < this.frame || want - this.frame > NEAR) this.start(want);
    if (this.au >= this.u.count) { // the end: the filters' tail, then silence
      this.take(this.d.flush());
      if (this.at < this.u.totalSamples) { this.meter.push([], 0, this.u.totalSamples - this.at); this.at = this.u.totalSamples; }
      this.meter.finish();
      this.au = -1;
      this.have.fill(1, want); // whatever the tail did not give is silence
      return true;
    }
    const a = this.au, bytes = await this.auBytes(a);
    this.au++;
    const pcm = this.d.decodePacket(bytes, a * AU_SAMPLES, a === this.base);
    const levels = a === this.base && a ? null : objectLevels(this.d.takeLevels(), (a - this.base) * AU_SAMPLES);
    const ear = this.ear.hear(this.d.takeSound(), a === 0);
    const rec = this.d.takePositions();
    for (let i = 1; i < rec.length; i += REC) rec[i] = rec[i]! + this.base * AU_SAMPLES;
    this.sink.objects(a, rec, levels, ear);
    this.take(pcm);
    return true;
  }

  private start(frame: number): void {
    this.at = frame ? frame * HOP - 1024 : 0;
    if (this.at < 0) { this.at = 0; frame = 0; }
    this.d.reset();
    this.base = this.au = Math.max(0, Math.floor((this.at + this.d.latencySamples) / AU_SAMPLES) - PREROLL);
    this.meter.reset(this.at);
    this.ear.reset();
    this.frame = this.at ? frame : 0;
  }

  private take(pcm: Pcm): void {
    if (!pcm.samplesDecoded) return;
    const t = (pcm.ptsSamples ?? this.at + this.d.latencySamples) - this.d.latencySamples; // song sample of the first one
    const from = Math.max(0, this.at - t), to = Math.min(pcm.samplesDecoded, this.u.totalSamples - t);
    if (to <= from) return;
    this.meter.push(pcm.channelData, from, to);
    this.at = t + to;
  }

  private async auBytes(a: number): Promise<Uint8Array> {
    const off = this.u.offsets[a]!, n = this.u.sizes[a]!, c = this.cache;
    if (off < c.at || off + n > c.at + c.bytes.length) this.cache = { at: off, bytes: await this.read(off, Math.max(n, READ_AHEAD)) };
    const at = off - this.cache.at;
    if (at + n > this.cache.bytes.length) throw new Error("the song file is shorter than its table says");
    return this.cache.bytes.subarray(at, at + n);
  }
}
