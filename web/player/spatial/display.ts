// What the Spatial audio view draws, eased from what is measured: bar lengths, speaker levels, objects and their trails. Pure, and it
// allocates nothing while it runs.
import { MIX, NK } from "../../../shared/spatial/kinds";
import { NB, NCH } from "../../../shared/spatial/levels";
import { objectPlace } from "./layout";
import { type Objects, SLOTS } from "./timeline";

/** The scale: from the loudest second of a speaker (a little over it is the top) down this many dB. */
export const RANGE_DB = 50;
const HEADROOM_DB = 4, QUIETEST_DB = -40;
const ATTACK = 0.03, RELEASE = 0.22, CALM = 1; // seconds
const QUIET_S = 3, FAINT = 0.25;
export const TRAIL = 32;
const TRAIL_STEP = 1.5 / TRAIL;
const APART = 0.13; // room units between objects at one place

const scaleTop = (loudest: number): number => Math.max(QUIETEST_DB, loudest > 0 ? 10 * Math.log10(loudest) : QUIETEST_DB) + HEADROOM_DB;
const ease = (from: number, to: number, dt: number): number => (Number.isNaN(from) ? to : from + (to - from) * (1 - Math.exp(-dt / 0.4)));
const length = (p: number, top: number): number => (p <= 0 ? 0 : Math.min(1, Math.max(0, 1 + (10 * Math.log10(p) - top) / RANGE_DB)));

/** Moves the tone at `i` towards the loudest band of `power` at `i`; silence keeps the last one. */
function lean(tone: Float32Array, power: Float64Array, i: number, k: number): void {
  let best = -1, most = 0;
  for (let b = 0; b < NB; b++) if (power[i + b]! > most) { most = power[i + b]!; best = b; }
  if (best >= 0) for (let b = 0; b < NB; b++) tone[i + b] = tone[i + b]! + ((b === best ? 1 : 0) - tone[i + b]!) * k;
}
const TONE = 0.18, KIND = 0.5; // seconds
const UNLIT = 0.22;

export class Display {
  /** 0..1 per speaker and band. */
  readonly bars = new Float32Array(NCH * NB);
  /** 0..1 per speaker. */
  readonly level = new Float32Array(NCH);
  /** 1 for a speaker in use, down to FAINT for one that has been silent for a while. */
  readonly alive = new Float32Array(NCH).fill(FAINT);
  /** Room units, three per object. */
  readonly place = new Float32Array(SLOTS * 3);
  readonly shown = new Float32Array(SLOTS);
  /** 0..1: it moves now, or did a moment ago. */
  readonly moving = new Float32Array(SLOTS);
  /** 0..1: how loud its own sound is, on a scale from the loudest object. */
  readonly loud = new Float32Array(SLOTS);
  /** The band with the most energy, eased: near 1 for that band, near 0 for the others. Per speaker. */
  readonly tone = new Float32Array(NCH * NB);
  /** What kind of sound each object carries (KINDS in kinds.ts), and that eased like `tone`: SLOTS x NK. */
  readonly kind = new Uint8Array(SLOTS).fill(MIX);
  readonly kindTone = new Float32Array(SLOTS * NK);
  /** Its size in the room, as the file gives it. */
  readonly extent = new Float32Array(SLOTS);
  /** The last places of each object, oldest overwritten: SLOTS x TRAIL x 3. */
  readonly trail = new Float32Array(SLOTS * TRAIL * 3);
  readonly trailLength = new Uint8Array(SLOTS);
  trailHead = 0;
  /** 0..1: how much of each is drawn; the others are faint while some are isolated. */
  readonly lit = new Float32Array(NCH).fill(1);
  readonly objectLit = new Float32Array(SLOTS).fill(1);
  reduced = false;
  private quiet = new Float32Array(NCH).fill(QUIET_S);
  private side = new Float32Array(SLOTS);
  private top = NaN;
  private objectTop = NaN;
  private trailTime = 0;

  /** A new song: the scale starts over, and the objects do not glide in from the old one's places. */
  restart(): void { this.top = this.objectTop = NaN; this.shown.fill(0); this.loud.fill(0); this.moving.fill(0); this.trailLength.fill(0); this.kind.fill(MIX); }

  /** Shows only these (a bit each) at full strength; null shows everything. `speakers`: these objects are the speakers' own sounds. */
  only(solo: { objects: number; speakers: number } | null, speakers = false): void {
    for (let c = 0; c < NCH; c++) this.lit[c] = !solo || speakers || solo.speakers & (1 << c) ? 1 : UNLIT;
    for (let s = 0; s < SLOTS; s++) this.objectLit[s] = !solo || solo.objects & (1 << s) ? 1 : UNLIT;
  }

  /** `power`: mean squares per speaker and band. `loudest`: the song's loudest second so far. Returns the largest change. */
  levels(power: Float64Array, loudest: number, dt: number): number {
    const want = scaleTop(loudest);
    this.top = ease(this.top, want, dt);
    let change = Math.abs(want - this.top) / RANGE_DB;
    const up = 1 - Math.exp(-dt / (this.reduced ? CALM : ATTACK)), down = 1 - Math.exp(-dt / (this.reduced ? CALM : RELEASE));
    for (let c = 0; c < NCH; c++) {
      let sum = 0;
      for (let b = 0; b < NB; b++) {
        const i = c * NB + b, p = power[i]!, v = length(p, this.top), d = v - this.bars[i]!;
        sum += p;
        this.bars[i] = this.bars[i]! + d * (d > 0 ? up : down);
        change = Math.max(change, Math.abs(d));
      }
      lean(this.tone, power, c * NB, 1 - Math.exp(-dt / TONE));
      const v = length(sum, this.top), d = v - this.level[c]!;
      this.level[c] = this.level[c]! + d * (d > 0 ? up : down);
      this.quiet[c] = v > 0 ? 0 : this.quiet[c]! + dt;
      const a = this.quiet[c]! >= QUIET_S ? FAINT : 1;
      const e = a - this.alive[c]!;
      this.alive[c] = this.alive[c]! + e * (1 - Math.exp(-dt / (e > 0 ? 0.05 : 0.5)));
      change = Math.max(change, Math.abs(e));
    }
    return change;
  }

  /** `o`: null for a song without objects. Returns the largest change. */
  objects(o: Objects | null, dt: number): number {
    const fade = 1 - Math.exp(-dt / 0.15);
    const up = 1 - Math.exp(-dt / (this.reduced ? CALM : ATTACK)), down = 1 - Math.exp(-dt / (this.reduced ? CALM : RELEASE));
    let change = 0;
    if (o) {
      const want = scaleTop(o.loudest);
      this.objectTop = ease(this.objectTop, want, dt);
      change = Math.abs(want - this.objectTop) / RANGE_DB;
    }
    this.trailTime += dt;
    const step = this.trailTime >= TRAIL_STEP;
    if (step) { this.trailTime = this.trailTime > 1 ? 0 : this.trailTime - TRAIL_STEP; this.trailHead = (this.trailHead + 1) % TRAIL; }
    for (let s = 0; s < SLOTS; s++) {
      // one that is moved while it is silent is put somewhere else, not a sound that moves: it goes out and comes back there
      const on = !!o && o.visible(s) && !(o.speed[s]! > 0.05 && this.loud[s]! < 0.02 && length(o.power[s]!, this.objectTop) <= 0), d = (on ? 1 : 0) - this.shown[s]!;
      this.shown[s] = this.shown[s]! + d * fade;
      change = Math.max(change, Math.abs(d));
      if (!on) { this.trailLength[s] = 0; this.moving[s] = 0; continue; }
      if (o.kind[s]! >= 0) this.kind[s] = o.kind[s]!; // unknown for a moment after a seek: the last one stays
      for (let k = 0, soon = this.shown[s]! < 0.05 ? 1 : 1 - Math.exp(-dt / KIND); k < NK; k++) {
        const t = s * NK + k, e = (k === this.kind[s] ? 1 : 0) - this.kindTone[t]!;
        this.kindTone[t] = this.kindTone[t]! + e * soon;
        change = Math.max(change, Math.abs(e));
      }
      const l = length(o.power[s]!, this.objectTop) - this.loud[s]!, e = o.extent[s]! - this.extent[s]!;
      this.loud[s] = this.loud[s]! + l * (l > 0 ? up : down);
      this.extent[s] = this.extent[s]! + e * fade;
      change = Math.max(change, Math.abs(l), Math.abs(e));
      const i = s * 3, x = o.at[i]!, y = o.at[i + 1]!, z = o.at[i + 2]!;
      // objects at one place stand side by side
      let same = 0;
      for (let q = 0; q < s; q++) if (o.visible(q) && Math.abs(o.at[q * 3]! - x) + Math.abs(o.at[q * 3 + 1]! - y) + Math.abs(o.at[q * 3 + 2]! - z) < 0.06) same++;
      const side = (same & 1 ? 1 : -1) * ((same + 1) >> 1) * APART;
      const jump = o.jumped[s] || this.shown[s]! < 0.05;
      this.side[s] = jump ? side : this.side[s]! + (side - this.side[s]!) * fade;
      change = Math.max(change, Math.abs(side - this.side[s]!));
      objectPlace(x, y, z, this.place, i);
      this.place[i] = this.place[i]! + this.side[s]!;
      const m = o.speed[s]! > 0.05 ? 1 : 0;
      this.moving[s] = this.moving[s]! + (m - this.moving[s]!) * (1 - Math.exp(-dt / (m ? 0.1 : 0.9)));
      change = Math.max(change, this.moving[s]! > 0.01 ? 1 : 0);
      if (jump || this.reduced) this.trailLength[s] = 0;
      if (step && !this.reduced) {
        const t = (s * TRAIL + this.trailHead) * 3;
        this.trail[t] = this.place[i]!; this.trail[t + 1] = this.place[i + 1]!; this.trail[t + 2] = this.place[i + 2]!;
        this.trailLength[s] = Math.min(TRAIL, this.trailLength[s]! + 1);
      }
    }
    return change;
  }
}
