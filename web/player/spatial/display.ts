// What the Spatial audio view draws, eased from what is measured: bar lengths, speaker levels, objects and their trails. Pure, and it
// allocates nothing while it runs.
import { MIX } from "../../../shared/spatial/kinds";
import { NB, NCH } from "../../../shared/spatial/levels";
import { Eye, LOGO, speakerAt } from "./layout";
import { type Objects, SLOTS } from "./timeline";

/** The scale: from the loudest second of a speaker (a little over it is the top) down this many dB. */
export const RANGE_DB = 50;
const HEADROOM_DB = 4, QUIETEST_DB = -40;
const ATTACK = 0.03, RELEASE = 0.22, CALM = 1; // seconds
const QUIET_S = 3, FAINT = 0.25;
export const TRAIL = 32;
const TRAIL_STEP = 1.5 / TRAIL;
const APART = 0.15; // room units between objects at one place

const scaleTop = (loudest: number): number => Math.max(QUIETEST_DB, loudest > 0 ? 10 * Math.log10(loudest) : QUIETEST_DB) + HEADROOM_DB;
const ease = (from: number, to: number, dt: number): number => (Number.isNaN(from) ? to : from + (to - from) * (1 - Math.exp(-dt / 0.4)));
const length = (p: number, top: number): number => (p <= 0 ? 0 : Math.min(1, Math.max(0, 1 + (10 * Math.log10(p) - top) / RANGE_DB)));

/** Moves the tone at `i` towards the loudest band of `power` at `i`; silence keeps the last one. */
function lean(tone: Float32Array, power: Float64Array, i: number, k: number): void {
  let best = -1, most = 0;
  for (let b = 0; b < NB; b++) if (power[i + b]! > most) { most = power[i + b]!; best = b; }
  if (best >= 0) for (let b = 0; b < NB; b++) tone[i + b] = tone[i + b]! + ((b === best ? 1 : 0) - tone[i + b]!) * k;
}
const TONE = 0.18, SWAP = 0.1, CALMED = 1; // seconds
export const SIGNS = 5; // kinds with a logo
const UNLIT = 0.22;
/** Places from left to right that a stereo song is split into, for the Ring look. */
export const PANS = 49;

export class Display {
  /** Where it is seen from. */
  readonly eye = new Eye();
  /** 0..1 per speaker and band. */
  readonly bars = new Float32Array(NCH * NB);
  /** 0..1 per speaker. */
  readonly level = new Float32Array(NCH);
  /** 1 for a speaker in use, down to FAINT for one that has been silent for a while. */
  readonly alive = new Float32Array(NCH).fill(FAINT);
  /** Where each object is in the song's own room, 0..1. */
  readonly at = new Float32Array(SLOTS * 3);
  /** Mean squares of a stereo song by place and band. */
  readonly stage = new Float32Array(PANS * NB);
  /** Room units, three per object. */
  readonly place = new Float32Array(SLOTS * 3);
  readonly shown = new Float32Array(SLOTS);
  /** 0..1: how much of its diamond is drawn. One that stands on a speaker is that speaker's own sound: its logo is at the speaker's name. */
  readonly drawn = new Float32Array(SLOTS);
  /** The speaker each object stands on, or -1. */
  readonly home = new Int8Array(SLOTS).fill(-1);
  /** 0..1 per speaker and kind: the logos at its name. */
  readonly signs = new Float32Array(NCH * SIGNS);
  /** What the pointer is on. */
  hot: { kind: "objects" | "speakers"; index: number } | null = null;
  /** 0..1: it moves now, or did a moment ago. */
  readonly moving = new Float32Array(SLOTS);
  /** 0..1: how loud its own sound is, on a scale from the loudest object. */
  readonly loud = new Float32Array(SLOTS);
  /** The band with the most energy, eased: near 1 for that band, near 0 for the others. Per speaker. */
  readonly tone = new Float32Array(NCH * NB);
  /** What kind of sound each object carries (KINDS in kinds.ts). */
  readonly kind = new Uint8Array(SLOTS).fill(MIX);
  /** The kind whose logo is drawn, which follows `kind` once it has faded, and how much of it, 0..1. */
  readonly sign = new Uint8Array(SLOTS).fill(MIX);
  readonly logo = new Float32Array(SLOTS);
  /** Fainter for a quiet object, too slow to follow the beat. */
  readonly strength = new Float32Array(SLOTS);
  /** What a logo takes on the picture, in room units. */
  logoSize = 0.1;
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
  private on = new Uint8Array(SLOTS);
  private merged = new Float32Array(SLOTS);
  private chosen = 0xfff; // speakers, a bit each
  private used = new Uint8Array(SLOTS);
  private put = new Uint8Array(SLOTS);
  private free = new Uint8Array(SLOTS);
  private side = new Float32Array(SLOTS);
  private spot = new Float32Array(SLOTS * 2);
  private top = NaN;
  private objectTop = NaN;
  private trailTime = 0;

  /** A new song: the scale starts over, and the objects do not glide in from the old one's places. */
  restart(): void { this.top = this.objectTop = NaN; this.shown.fill(0); this.drawn.fill(0); this.merged.fill(0); this.home.fill(-1); this.signs.fill(0); this.loud.fill(0); this.moving.fill(0); this.trailLength.fill(0); this.kind.fill(MIX); this.on.fill(0); this.used.fill(0); this.put.fill(0); }

  /** Shows only these (a bit each) at full strength; null shows everything. `speakers`: these objects are the speakers' own sounds. */
  only(solo: { objects: number; speakers: number } | null, speakers = false): void {
    this.chosen = !solo || speakers ? 0xfff : solo.speakers;
    for (let s = 0; s < SLOTS; s++) this.objectLit[s] = !solo || solo.objects & (1 << s) ? 1 : UNLIT;
    this.light();
  }
  /** A speaker is also lit by a chosen object that stands on it. */
  private light(): void {
    for (let c = 0; c < NCH; c++) this.lit[c] = this.chosen & (1 << c) ? 1 : UNLIT;
    if (this.chosen !== 0xfff) for (let s = 0; s < SLOTS; s++) if (this.home[s]! >= 0 && this.objectLit[s] === 1 && this.on[s]) this.lit[this.home[s]!] = 1;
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
    const fade = 1 - Math.exp(-dt / 0.15), back = 1 - Math.exp(-dt / 0.04); // it is there with its first note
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
      if (!o || !o.visible(s)) { this.on[s] = 0; continue; }
      // one that is moved while it is silent is put somewhere else, not a sound that moves: it goes out and comes back there when it sounds
      if (o.power[s]! > o.limit) this.put[s] = 0;
      else if (o.speed[s]! > 0.05 && this.loud[s]! < 0.02) this.put[s] = 1;
      if (o.sounds[s]! >= 0) this.used[s] = o.sounds[s]!; // not known after a seek: as it was
      this.on[s] = this.put[s] ? 0 : this.used[s]!;
    }
    for (let s = 0; s < SLOTS; s++) {
      const on = !!this.on[s], d = (on ? 1 : 0) - this.shown[s]!, fresh = this.shown[s]! < 0.05;
      if (fresh) { this.logo[s] = 0; this.strength[s] = 1; }
      this.shown[s] = this.shown[s]! + d * (on ? back : fade);
      change = Math.max(change, Math.abs(d));
      if (!on) { this.trailLength[s] = 0; this.moving[s] = 0; this.drawn[s] = this.shown[s]! * (1 - this.merged[s]!); continue; }
      if (o!.kind[s]! >= 0) this.kind[s] = o!.kind[s]!; // unknown for a moment after a seek: the last one stays
      const l = length(o!.power[s]!, this.objectTop) - this.loud[s]!, e = o!.extent[s]! - this.extent[s]!;
      this.loud[s] = this.loud[s]! + l * (l > 0 ? up : down);
      this.extent[s] = this.extent[s]! + e * fade;
      change = Math.max(change, Math.abs(l), Math.abs(e));
      const i = s * 3, x = o!.at[i]!, y = o!.at[i + 1]!, z = o!.at[i + 2]!;
      this.at[i] = x; this.at[i + 1] = y; this.at[i + 2] = z;
      // objects at one place stand in a row around it, in their order: they close up when one goes
      let before = 0, all = 1;
      for (let q = 0; q < SLOTS; q++) if (q !== s && this.on[q] && Math.abs(o!.at[q * 3]! - x) + Math.abs(o!.at[q * 3 + 1]! - y) + Math.abs(o!.at[q * 3 + 2]! - z) < 0.06) { all++; if (q < s) before++; }
      const side = (before - (all - 1) / 2) * APART;
      const jump = o!.jumped[s] || fresh;
      this.side[s] = jump ? side : this.side[s]! + (side - this.side[s]!) * fade;
      change = Math.max(change, Math.abs(side - this.side[s]!));
      const home = o!.speed[s]! > 0.05 ? -1 : speakerAt(x, y, z), at = (home >= 0 ? 1 : 0) - this.merged[s]!;
      if (home >= 0) this.home[s] = home;
      this.merged[s] = this.merged[s]! + at * (jump ? 1 : fade);
      if (home < 0 && this.merged[s]! < 0.5) this.home[s] = -1;
      this.drawn[s] = this.shown[s]! * (1 - this.merged[s]!);
      change = Math.max(change, jump ? 0 : Math.abs(at));
      this.eye.object(x, y, z, this.place, i);
      this.place[i] = this.place[i]! + this.side[s]!;
      const m = o!.speed[s]! > 0.05 ? 1 : 0;
      this.moving[s] = this.moving[s]! + (m - this.moving[s]!) * (1 - Math.exp(-dt / (m ? 0.1 : 0.9)));
      change = Math.max(change, this.moving[s]! > 0.01 ? 1 : 0);
      if (jump || this.reduced) this.trailLength[s] = 0;
      if (step && !this.reduced) {
        const t = (s * TRAIL + this.trailHead) * 3;
        this.trail[t] = this.place[i]!; this.trail[t + 1] = this.place[i + 1]!; this.trail[t + 2] = this.place[i + 2]!;
        this.trailLength[s] = Math.min(TRAIL, this.trailLength[s]! + 1);
      }
    }
    this.light();
    return Math.max(change, this.logos(dt), this.marks(dt));
  }
  /** The logos at the speakers' names. */
  private marks(dt: number): number {
    const swap = 1 - Math.exp(-dt / SWAP), { signs, home, on, kind } = this;
    let change = 0;
    for (let i = 0; i < signs.length; i++) {
      let want = 0;
      for (let s = 0; s < SLOTS; s++) if (on[s] && home[s] === (i / SIGNS | 0) && kind[s] === i % SIGNS) want = 1;
      const d = want - signs[i]!;
      signs[i] = signs[i]! + d * swap;
      change = Math.max(change, Math.abs(d));
    }
    return change;
  }

  /** Fades the logos in and out. One that would lie on another's, or on a speaker, gives way to it. */
  private logos(dt: number): number {
    const swap = 1 - Math.exp(-dt / SWAP), calm = 1 - Math.exp(-dt / CALMED), { spot, place, free, logoSize, eye } = this;
    let change = 0;
    for (let s = 0; s < SLOTS; s++) {
      const was = free[s]!, x = s * 2;
      free[s] = 0;
      if (!this.on[s]) continue; // it goes with its object
      if (this.logo[s]! < 0.03) this.sign[s] = this.kind[s]!;
      eye.project(spot, x, place[s * 3]!, place[s * 3 + 1]!, place[s * 3 + 2]!);
      const near = logoSize * (was ? 0.8 : 0.9); // it does not come and go at the edge
      free[s] = this.kind[s] === MIX || this.merged[s]! > 0.5 || eye.onSpeaker(spot[x]!, spot[x + 1]!, logoSize / LOGO.px) ? 0 : 1;
      for (let q = 0; q < s; q++) if (free[q] && Math.abs(spot[q * 2]! - spot[x]!) < near && Math.abs(spot[q * 2 + 1]! - spot[x + 1]!) < near) free[s] = 0;
      const d = (free[s] && this.sign[s] === this.kind[s] ? 1 : 0) - this.logo[s]!, e = 0.5 + 0.5 * Math.min(1, this.loud[s]! / 0.3) - this.strength[s]!;
      this.logo[s] = this.logo[s]! + d * swap;
      this.strength[s] = this.strength[s]! + e * calm;
      change = Math.max(change, Math.abs(d), Math.abs(e));
    }
    return change;
  }
}
