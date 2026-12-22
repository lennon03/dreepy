// What the Spatial audio view knows of one song: its band levels and object positions by song sample, as the worker sends them. Pure.
import { OBJ_BYTES, OBJ_STEP, REC, SLOTS } from "../../../shared/spatial/level-job";
import { Judge } from "../../../shared/spatial/kinds";
import { FRAME_BYTES, HOP, NB, NCH, POWER } from "../../../shared/spatial/levels";
import { AU_SAMPLES } from "../../../shared/spatial/units";

import { onSpeaker } from "./layout";

export { SLOTS };
/** An object is silent this far under the loudest one's loudest second, or under -80 dB. */
const SILENT = 1e-6, NOTHING = 1e-8;
/** Access units an object is still shown after its last sound: two seconds. */
const LINGER = 62;
/** Frames in the running mean behind the scale: about one second. */
const MEAN = 64;

export class Song {
  frames: Uint8Array;
  have: Uint8Array;
  /** Position records per access unit; undefined while unknown. */
  units: (Float64Array | undefined)[];
  /** The loudest one second mean of a speaker so far, as a mean square. */
  loudest = 0;
  /** Levels and sizes of the objects per access unit (level-job.ts); undefined while unknown. */
  levels: (Uint8Array | undefined)[];
  /** The loudest one second mean of an object so far, as a mean square. */
  loudestObject = 0;
  /** The first access unit known in which each object sounds. */
  readonly first = new Float64Array(SLOTS).fill(Infinity);
  /** A bit for every object that sounded before a moment that was shown. */
  heard = 0;
  /** What kind of sound each object carries, from what was heard of it so far. */
  readonly judge: Judge;
  /** A bit for every object heard of so far. */
  known = 0;
  /** A bit for every object that stood somewhere else than on a speaker, in 7.1.4 and in 9.1.6. */
  readonly loose = [0, 0] as [number, number];
  constructor(readonly samples: number, readonly sampleRate: number, units: number) {
    const n = Math.floor(samples / HOP) + 1;
    this.frames = new Uint8Array(n * FRAME_BYTES);
    this.have = new Uint8Array(n);
    this.units = new Array<Float64Array | undefined>(units).fill(undefined);
    this.levels = new Array<Uint8Array | undefined>(units).fill(undefined);
    this.judge = new Judge(units, SLOTS);
  }
  addObjects(au: number, records: Float64Array, levels: Uint8Array | null, ear: Uint8Array | null = null): void {
    if (ear) this.judge.add(au, ear);
    this.units[au] ??= records;
    for (let i = 0; i < records.length; i += REC) {
      if (!records[i + 6] || records[i]! >= SLOTS) continue;
      const bit = 1 << records[i]!;
      this.known |= bit;
      for (const w of [0, 1] as const) if (!(this.loose[w] & bit) && !onSpeaker(records[i + 3]!, records[i + 4]!, records[i + 5]!, w === 1)) this.loose[w] |= bit;
    }
    if (!levels || this.levels[au]) return;
    this.levels[au] = levels;
    for (let s = 0; s < SLOTS; s++) if (au < this.first[s]! && this.sounds(au, s) > 0) this.first[s] = au;
    if (au % 8 && au !== this.levels.length - 1) return; // the mean moves slowly
    const from = Math.max(0, au - MEAN / 2 + 1);
    for (let s = 0; s < SLOTS; s++) {
      let sum = 0, n = 0;
      for (let a = from; a <= au; a++) { const l = this.levels[a]; if (l) for (let o = s * OBJ_STEP; o < OBJ_BYTES; o += SLOTS * OBJ_STEP) { n++; sum += POWER[l[o]!]!; } }
      if (n >= Math.min(MEAN, (au + 1) * 2) / 2) this.loudestObject = Math.max(this.loudestObject, sum / n);
    }
  }
  /** The mean square an object must pass to count as a sound. */
  get limit(): number { return Math.max(NOTHING, this.loudestObject * SILENT); }
  /** 1: an object sounds in this access unit, 0: it is silent, -1: not known. */
  private sounds(au: number, s: number): number {
    const l = this.levels[au];
    return l ? (Math.max(POWER[l[s * OBJ_STEP]!]!, POWER[l[(SLOTS + s) * OBJ_STEP]!]!) > this.limit ? 1 : 0) : -1;
  }
  /** The same for the two seconds up to an access unit. */
  lately(au: number, s: number): number {
    let known = 0;
    for (let a = au; a >= 0 && a > au - LINGER; a--) { const v = this.sounds(a, s); if (v > 0) return 1; known = Math.min(known, v); }
    return known;
  }
  addFrames(first: number, bytes: Uint8Array): void {
    const n = Math.min(bytes.length / FRAME_BYTES, this.have.length - first);
    if (n <= 0) return;
    this.frames.set(bytes.subarray(0, n * FRAME_BYTES), first * FRAME_BYTES);
    this.have.fill(1, first, first + n);
    this.scale(first + n);
  }
  // the mean of the second that ends here, per speaker
  private scale(end: number): void {
    const from = Math.max(0, end - MEAN);
    if (!this.have[from]) return;
    for (let c = 0; c < NCH; c++) {
      let sum = 0, n = 0;
      for (let f = from; f < end; f++) if (this.have[f]) { n++; for (let b = 0, o = f * FRAME_BYTES + c * NB; b < NB; b++) sum += POWER[this.frames[o + b]!]!; }
      if (n >= Math.min(MEAN, end) / 2) this.loudest = Math.max(this.loudest, sum / n);
    }
  }
  /** The byte offset of the frame at a song time, or -1 while it is unknown. */
  frameAt(sec: number): number {
    const i = Math.min(this.have.length - 1, Math.max(0, Math.round((sec * this.sampleRate) / HOP)));
    return this.have[i] ? i * FRAME_BYTES : -1;
  }
}

const HOP_FAR = 0.3, HOP_S = 0.05; // room units, seconds
const LOOK_BACK = 320; // access units (10 s): how far a jump in time looks for an object's last record

/** Where every object is at a moment of the song. Going forward it reads on; any other move starts over from the records before it. */
export class Objects {
  /** x, y, z of each slot. */
  readonly at = new Float32Array(SLOTS * 3);
  readonly active = new Uint8Array(SLOTS);
  /** Room units per second. */
  readonly speed = new Float32Array(SLOTS);
  /** Mean square of each object's own sound. */
  readonly power = new Float64Array(SLOTS);
  /** The size the file gives each object: 0 a point, 1 the whole room. */
  readonly extent = new Float32Array(SLOTS);
  /** The kind of sound each object carries (KINDS in kinds.ts), judged over some seconds; -1 while unknown. */
  readonly kind = new Int8Array(SLOTS).fill(-1);
  /** 1: it sounded in the last two seconds, 0: it did not, -1: not known. */
  readonly sounds = new Int8Array(SLOTS).fill(-1);
  /** The song's scale for `power`. */
  loudest = 0;
  /** Song.limit. */
  limit = 0;
  /** Set when the last seek() started over, or a slot jumped: its path so far does not lead here. */
  readonly jumped = new Uint8Array(SLOTS);
  private from = new Float64Array(SLOTS * 3);
  private to = new Float64Array(SLOTS * 3);
  private start = new Float64Array(SLOTS);
  private ramp = new Float64Array(SLOTS);
  private known = new Uint8Array(SLOTS);
  private song: Song | null = null;
  private au = 0;
  private rec = 0;
  private last = -1;

  seek(song: Song | null, sample: number): void {
    this.jumped.fill(0);
    const fresh = song !== this.song || sample < this.last || sample - this.last > song!.sampleRate;
    if (fresh) {
      this.song = song;
      this.known.fill(0);
      this.active.fill(0);
      this.jumped.fill(1);
      if (song) {
        let a = Math.min(song.units.length - 1, Math.floor(sample / AU_SAMPLES));
        const stop = Math.max(0, a - LOOK_BACK);
        while (a > stop && song.units[a - 1]) a--;
        this.au = a;
        this.rec = 0;
      }
    }
    if (!song) return;
    this.loudest = song.loudestObject;
    this.limit = song.limit;
    const f = Math.min(song.levels.length * 2 - 1, Math.max(0, Math.round((sample * 2) / AU_SAMPLES))), l = song.levels[f >> 1];
    if (l) for (let s = 0, o = (f & 1) * SLOTS * OBJ_STEP; s < SLOTS; s++, o += OBJ_STEP) {
      this.power[s] = POWER[l[o]!]!;
      this.extent[s] = l[o + 1]! / 255;
    }
    else if (fresh) { this.power.fill(0); this.extent.fill(0); }
    const au = Math.min(song.levels.length - 1, Math.floor(sample / AU_SAMPLES));
    for (let s = 0; s < SLOTS; s++) {
      this.kind[s] = song.judge.at(au, s);
      this.sounds[s] = song.lately(au, s);
      if (song.first[s]! <= au) song.heard |= 1 << s;
    }
    for (let r = song.units[this.au]; r; r = song.units[this.au]) {
      while (this.rec < r.length && r[this.rec + 1]! <= sample) { this.take(r, this.rec); this.rec += REC; }
      if (this.rec < r.length || this.au + 1 >= song.units.length || (this.au + 1) * AU_SAMPLES > sample) break;
      this.au++;
      this.rec = 0;
    }
    const dt = (sample - this.last) / song.sampleRate;
    for (let s = 0; s < SLOTS; s++) {
      if (!this.known[s]) continue;
      let d = 0;
      for (let k = s * 3; k < s * 3 + 3; k++) { const v = this.value(s, k, sample); d += (v - this.at[k]!) ** 2; this.at[k] = v; }
      if (this.jumped[s] || fresh) this.speed[s] = 0;
      else if (dt > 0) this.speed[s] = Math.sqrt(d) / dt;
    }
    this.last = sample;
  }
  private value(s: number, k: number, sample: number): number {
    const r = this.ramp[s]!, f = r > 0 ? Math.min(1, Math.max(0, (sample - this.start[s]!) / r)) : 1;
    return this.from[k]! + (this.to[k]! - this.from[k]!) * f;
  }
  private take(r: Float64Array, i: number): void {
    const s = r[i]!, when = r[i + 1]!, ramp = r[i + 2]!;
    if (!(s >= 0 && s < SLOTS)) return;
    this.active[s] = r[i + 6] ? 1 : 0;
    if (!Number.isFinite(r[i + 3]! + r[i + 4]! + r[i + 5]!)) return;
    const first = !this.known[s];
    let d = 0;
    for (let a = 0; a < 3; a++) {
      const k = s * 3 + a, to = r[i + 3 + a]!, now = first ? to : this.value(s, k, when);
      d += (to - now) ** 2;
      this.from[k] = now;
      this.to[k] = to;
    }
    this.known[s] = 1;
    this.start[s] = when;
    this.ramp[s] = ramp;
    // a jump, where the mix uses the object for another sound: at once, or across the room in a blink (files write a hop with a ramp of a few hundredths of a second)
    if (first || (ramp <= 0 && d > 1e-6) || (d > HOP_FAR ** 2 && ramp < HOP_S * this.song!.sampleRate)) {
      this.jumped[s] = 1;
      this.ramp[s] = 0; // there at once: the blink is no movement either
    }
  }
  visible(s: number): boolean { return !!this.known[s] && !!this.active[s]; }
}

/** Seconds of sound the element has ready after its position; Infinity when the rest of the song is. */
export function readyAhead(el: Pick<HTMLMediaElement, "buffered" | "currentTime" | "duration">): number {
  const t = el.currentTime, b = el.buffered;
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) >= t) return b.end(i) >= el.duration - 0.5 ? Infinity : b.end(i) - t;
  return 0;
}
