// What kind of sound an object carries, judged over some seconds: sub-bass, bass, instrument, vocals, shimmer, or a mix. Pure.
//
// Ear (in the worker) hears each object once per access unit and keeps seven bytes: its level in the five bands of levels.ts, how much
// its middle is made of clear tones, and in how many octaves those tones slide. Judge (in the page) weighs five seconds of them.
//
// A voice is told from an instrument by its pitch: sung and spoken pitches slide all the time, while a string, a key or a pipe holds
// each note. The spectrum on a logarithmic axis is matched with the one before it, as in the "fluctogram" of B. Lehner et al. (2014), and
// a slide counts only when two in a row go the same way, which a new note or noise does not do. Bent notes (a guitar or saxophone solo) slide too.
import { binBands, NB, POWER, toByte } from "./levels";
import { Fft } from "./fft";
import { AU_SAMPLES } from "./units";

export const KINDS = ["sub", "bass", "instrument", "vocals", "shimmer", "mix"] as const;
export const SUB = 0, BASS = 1, INSTRUMENT = 2, VOCALS = 3, SHIMMER = 4, MIX = 5;
export const NK = KINDS.length;
/** Bytes per object and access unit: five band levels, tone (0..255), sliding octaves (0..3). */
export const EAR_STEP = NB + 2;

const N = 4096;
/** Access units after a restart before what the ear says can be used: a whole window and the two before it, without the decoder's first unit. */
export const EAR_WARM = 6;
const PER_OCTAVE = 48, LOW = 250, BINS = 4 * PER_OCTAVE + 16; // a quarter of a semitone each, 250 Hz to 5 kHz
const TONES = 4 * PER_OCTAVE, HALF = 14; // bins the tone is measured on; half the width of the local mean
const SLIDE_FROM = PER_OCTAVE, REACH = 5; // slides are looked for from 500 Hz up, this many bins each way
const ALIKE = 0.7, SLIDE = 0.7; // correlation, bins per access unit
const SILENT = 1e-9; // mean square

export class Ear {
  private ring: Float32Array[];
  private pos = 0;
  private heard = 0;
  private bands: Int8Array;
  private at = new Uint16Array(BINS); // FFT bin below each log bin, and the way to the next
  private way = new Float32Array(BINS);
  private map: Float32Array[]; // the tones above their surroundings, now and before
  private sums = new Float64Array(BINS + 1);
  private line = new Float32Array(BINS);
  private power = new Float32Array((N / 2) * 2);
  private last: Float32Array; // the slide before, per slot and octave; 0 for none
  private fft = new Fft(N);
  private odd = 0;
  constructor(sampleRate: number, private slots: number) {
    this.ring = Array.from({ length: slots }, () => new Float32Array(N));
    this.map = Array.from({ length: slots * 2 }, () => new Float32Array(BINS));
    this.last = new Float32Array(slots * 3);
    this.bands = binBands(N / 2, sampleRate / N);
    for (let i = 0; i < BINS; i++) { const k = (LOW * 2 ** (i / PER_OCTAVE) * N) / sampleRate; this.at[i] = Math.floor(k); this.way[i] = k - Math.floor(k); }
  }
  /** The next block does not follow the last one. */
  reset(): void { for (const r of this.ring) r.fill(0); for (const m of this.map) m.fill(0); this.last.fill(0); this.pos = this.heard = 0; }

  /** One access unit: AU_SAMPLES of every slot, slot after slot. Null until enough was heard; `start`: silence came before it (the song's beginning). */
  hear(pcm: Float32Array, start: boolean): Uint8Array | null {
    if (start) this.heard = EAR_WARM;
    const { slots, ring, pos } = this, out = new Uint8Array(slots * EAR_STEP);
    this.odd ^= 1;
    for (let s = 0; s < slots; s++) for (let i = 0, r = ring[s]!, o = s * AU_SAMPLES; i < AU_SAMPLES; i++) r[(pos + i) & (N - 1)] = pcm[o + i] ?? 0;
    this.pos = (pos + AU_SAMPLES) & (N - 1);
    let first = -1; // two objects per transform
    for (let s = 0; s < slots; s++) {
      if (this.quiet(s)) { this.map[s * 2 + this.odd]!.fill(0); this.last.fill(0, s * 3, s * 3 + 3); continue; }
      if (first < 0) first = s; else { this.pair(first, s, out); first = -1; }
    }
    if (first >= 0) this.pair(first, -1, out);
    return ++this.heard > EAR_WARM ? out : null;
  }
  private quiet(s: number): boolean {
    const r = this.ring[s]!;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += r[i]! * r[i]!; // (half a millisecond less per unit than for...of)
    return sum < SILENT * N;
  }
  private pair(a: number, b: number, out: Uint8Array): void {
    const { fft, pos, power } = this, { re, im, rev, win } = fft, x = this.ring[a]!, y = b < 0 ? null : this.ring[b]!, scale = 1 / (2 * N * fft.winPower);
    for (let i = 0; i < N; i++) { const j = rev[i]!, q = (pos + j) & (N - 1), w = win[j]!; re[i] = x[q]! * w; im[i] = y ? y[q]! * w : 0; }
    fft.run();
    for (let k = 1; k < N / 2; k++) {
      const m = N - k, ar = re[k]! + re[m]!, ai = im[k]! - im[m]!, br = im[k]! + im[m]!, bi = re[m]! - re[k]!;
      power[k] = (ar * ar + ai * ai) * scale;
      power[N / 2 + k] = (br * br + bi * bi) * scale;
    }
    this.note(a, 0, out);
    if (b >= 0) this.note(b, N / 2, out);
  }
  private note(s: number, from: number, out: Uint8Array): void {
    const { power, bands, sums, line, at, way } = this, o = s * EAR_STEP, map = this.map[s * 2 + this.odd]!, old = this.map[s * 2 + (this.odd ^ 1)]!;
    sums.fill(0, 0, NB);
    for (let k = 1; k < N / 2; k++) { const b = bands[k]!; sums[b] = sums[b]! + power[from + k]!; }
    for (let b = 0; b < NB; b++) out[o + b] = toByte(sums[b]!);
    // what stands above its surroundings, in natural logarithms of the amplitude
    sums[0] = 0;
    for (let i = 0; i < BINS; i++) {
      const p = from + at[i]!, a = Math.sqrt(power[p]!), v = Math.log(1e-6 + a + (Math.sqrt(power[p + 1]!) - a) * way[i]!);
      line[i] = v;
      sums[i + 1] = sums[i]! + v;
    }
    let tone = 0;
    for (let i = 0; i < BINS; i++) {
      const lo = Math.max(0, i - HALF), hi = Math.min(BINS, i + HALF + 1), v = Math.max(0, line[i]! - (sums[hi]! - sums[lo]!) / (hi - lo));
      map[i] = v;
      if (i < TONES) tone += v * v;
    }
    out[o + NB] = Math.min(255, Math.round((tone / TONES) * 100));
    let slides = 0;
    for (let g = 0; g < 3; g++) {
      const d = slide(map, old, SLIDE_FROM + g * PER_OCTAVE), before = this.last[s * 3 + g]!;
      if (d * before > 0) slides++;
      this.last[s * 3 + g] = d;
    }
    out[o + NB + 1] = slides;
  }
}

const match = new Float32Array(2 * REACH + 1);
/** How far the tones of the octave from bin `lo` moved since `old`, in bins; 0 when they stand still or are not the same tones. */
function slide(map: Float32Array, old: Float32Array, lo: number): number {
  const hi = lo + PER_OCTAVE;
  let e = 1e-9, best = 0;
  for (let i = lo; i < hi; i++) e += map[i]! * map[i]!;
  for (let d = -REACH; d <= REACH; d++) {
    let c = 0, f = 1e-9;
    for (let i = lo, end = Math.min(hi, BINS + d); i < end; i++) { const v = old[i - d]!; c += map[i]! * v; f += v * v; }
    match[d + REACH] = c / Math.sqrt(e * f);
    if (match[d + REACH]! > match[best]!) best = d + REACH;
  }
  if (match[best]! < ALIKE || best === 0 || best === 2 * REACH) return 0;
  const a = match[best - 1]!, b = match[best]!, c = match[best + 1]!, bend = a - 2 * b + c;
  const d = best - REACH + (bend < -1e-6 ? (0.5 * (a - c)) / bend : 0);
  return Math.abs(d) >= SLIDE ? d : 0;
}

/** Access units per judged block, and on each side of its middle: a block is half a second, judged over five. */
export const BLOCK = 16, SIDE = 78;
/** Loudness of a byte's level, up to a factor: the ear's compression, so a steady quiet part counts next to short loud ones. */
const LOUD = POWER.map((p) => p ** 0.3);
// what the ear makes of each part next to the middle, in dB
const EAR_SUB = -12, EAR_BASS = -5, EAR_HIGH = 8;
const db = (loud: number) => (loud > 0 ? (10 / 0.3) * Math.log10(loud) : -200);

/** The five seconds around a block, weighed. All in dB next to the loudest part, but `bright` (2 to 6 kHz next to 250 to 2k), `tone` and `slide` (0..1). */
export interface Heard { sub: number; bass: number; mid: number; high: number; bright: number; tone: number; slide: number; /** Its power, a mean square. */ power: number }

/** Weighs access units `from`..`to` of one slot of `ear` (slots x EAR_STEP bytes per unit); null where it is silent or unknown. */
export function weigh(ear: Uint8Array, have: Uint8Array, slots: number, slot: number, from: number, to: number, into: Heard): Heard | null {
  const step = slots * EAR_STEP, at = slot * EAR_STEP;
  let mean = 0, n = 0;
  for (let a = from; a < to; a++) if (have[a]) { n++; const o = a * step + at; for (let b = 0; b < NB; b++) mean += POWER[ear[o + b]!]!; }
  if (!n || mean / n < SILENT) return null;
  const gate = (mean / n) * 0.01;
  let k = 0, sub = 0, bass = 0, mid = 0, high = 0, m = 0, middle = 0, upper = 0, tone = 0, slides = 0, midMean = 0;
  for (let a = from; a < to; a++) if (have[a]) { const o = a * step + at; midMean += POWER[ear[o + 2]!]! + POWER[ear[o + 3]!]!; }
  const midGate = Math.max(SILENT, (midMean / n) * 0.05);
  for (let a = from; a < to; a++) {
    if (!have[a]) continue;
    const o = a * step + at, p2 = POWER[ear[o + 2]!]!, p3 = POWER[ear[o + 3]!]!;
    if (POWER[ear[o]!]! + POWER[ear[o + 1]!]! + p2 + p3 + POWER[ear[o + 4]!]! < gate) continue;
    k++;
    sub += LOUD[ear[o]!]!; bass += LOUD[ear[o + 1]!]!; mid += (p2 + p3) ** 0.3; high += LOUD[ear[o + 4]!]!;
    middle += p2; upper += p3;
    if (p2 + p3 < midGate) continue;
    m++;
    tone += ear[o + NB]!; slides += ear[o + NB + 1]!;
  }
  const s = db(sub / k) + EAR_SUB, b = db(bass / k) + EAR_BASS, c = db(mid / k), h = db(high / k) + EAR_HIGH, top = Math.max(s, b, c, h);
  into.power = mean / n; into.sub = s - top; into.bass = b - top; into.mid = c - top; into.high = h - top;
  into.bright = 10 * Math.log10((upper + 1e-12) / (middle + 1e-12));
  into.tone = m ? tone / m / 100 : 0;
  into.slide = slides / 3 / (m + 5); // a few loud moments are no proof
  return into;
}

/** The kind of what was heard. `lean` moves every limit a little to one side (-1..1): where both sides agree, the judgement is clear. */
export function name(h: Heard, lean = 0): number {
  const deep = Math.max(h.sub, h.bass), d = lean * 1.5; // dB
  if (h.slide > 0.02 * (1 + lean * 0.4) && h.mid > -10 + d) return VOCALS;
  if (h.high > -3 + d && deep < -12 + d && (h.mid < -6 + d || h.bright > 6 + d)) return SHIMMER;
  if (h.high > -10 + d && deep > -14 + d) return h.tone > 0.45 + lean * 0.05 && h.high < -6 + d ? INSTRUMENT : MIX; // both ends of the spectrum, seldom one source
  if (h.sub >= h.bass + d && h.mid < -6 + d) return SUB;
  if (deep > -6 + d && (h.bright < -24 + d || (h.mid < -5 + d && h.high < -30 + d))) return BASS; // a dull middle, or little of it
  return h.mid > -8 + d && h.tone > 0.18 + lean * 0.03 ? INSTRUMENT : MIX;
}

const ENOUGH = 16; // access units known before a block is judged
const RECALL = 12, FAR = 240; // blocks looked back over for a clear judgement: six seconds that sound, two minutes with silence in between
/** Access units before a moment that its judgement can rest on. */
export const PAST = SIDE + RECALL * BLOCK;
const PAUSE = 1e-3; // a block this much quieter than the seconds around it is a pause: it has no say
const CLEAR = 8, SILENCE = 16; // a judgement's byte: its kind, or one of these with it

/** What the ear heard of one song, and the kinds judged from it. A judgement depends on the song around the moment only, not on how one got there. */
export class Judge {
  private ear: Uint8Array;
  private have: Uint8Array;
  private count = 0; // access units known
  private judged: Uint8Array; // per block and slot
  private seen: Uint32Array; // per block: how much was known when it was judged; ALL when nothing can change it
  private h: Heard = { sub: 0, bass: 0, mid: 0, high: 0, bright: 0, tone: 0, slide: 0, power: 0 };
  private votes = new Uint8Array(NK);
  constructor(private units: number, private slots: number) {
    this.ear = new Uint8Array(units * slots * EAR_STEP);
    this.have = new Uint8Array(units);
    const blocks = Math.ceil(units / BLOCK);
    this.judged = new Uint8Array(blocks * slots);
    this.seen = new Uint32Array(blocks);
  }
  add(au: number, bytes: Uint8Array): void {
    if (au >= this.units || this.have[au]) return;
    this.ear.set(bytes, au * this.slots * EAR_STEP);
    this.have[au] = 1;
    this.count++;
  }
  private block(b: number): boolean {
    if (this.seen[b] === ALL || this.seen[b] === this.count) return this.seen[b] !== 0;
    const mid = b * BLOCK + BLOCK / 2, from = Math.max(0, mid - SIDE), to = Math.min(this.units, mid + SIDE);
    let known = 0;
    for (let a = from; a < to; a++) known += this.have[a]!;
    if (known < Math.min(ENOUGH, to - from)) return false;
    this.seen[b] = known === to - from ? ALL : this.count;
    for (let s = 0; s < this.slots; s++) {
      const h = weigh(this.ear, this.have, this.slots, s, from, to, this.h);
      let v = SILENCE;
      if (h && this.sounds(b, s, h.power * PAUSE)) { const k = name(h); v = k | (name(h, 1) === k && name(h, -1) === k ? CLEAR : 0); }
      this.judged[b * this.slots + s] = v;
    }
    return true;
  }
  private sounds(b: number, s: number, power: number): boolean {
    for (let a = b * BLOCK, end = Math.min(this.units, a + BLOCK), step = this.slots * EAR_STEP; a < end; a++) {
      if (!this.have[a]) continue;
      let sum = 0;
      for (let i = 0, o = a * step + s * EAR_STEP; i < NB; i++) sum += POWER[this.ear[o + i]!]!;
      if (sum > power) return true;
    }
    return false;
  }
  /** The kind of a slot at an access unit: the latest clear judgement, or without one what the last seconds were taken for most often. -1: nothing known yet. */
  at(au: number, slot: number): number {
    const now = Math.min(this.units - 1, Math.max(0, au)) / BLOCK | 0;
    this.votes.fill(0);
    let sounding = 0, best = -1;
    for (let b = now; b >= 0 && b > now - FAR && sounding < RECALL && this.block(b); b--) {
      const v = this.judged[b * this.slots + slot]!, k = v & 7;
      if (v & SILENCE) continue;
      sounding++;
      if (v & CLEAR) return k;
      if (++this.votes[k]! > (best < 0 ? 0 : this.votes[best]!)) best = k;
    }
    return best;
  }
}
const ALL = 0xffffffff;
