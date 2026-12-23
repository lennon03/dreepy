// The room of the Spatial audio view, in its own units: x to the right, y up, z to the back, seen from behind and above the listener, and
// the eye that looks into it. What is drawn, what a click finds and the tests all ask the same eye. Pure.
import { LFE, NB, NCH } from "../../../shared/spatial/levels";
import { SLOTS } from "../../../shared/spatial/level-job";

export interface Shape { w: number; d: number; h: number }
/** From the eye to the point it looks at, without zoom. */
export const DISTANCE = 11;
export const PITCH = (36 * Math.PI) / 180;
const LOOK_AT = 0.7;
/** How far the eye turns to each side, tips, and comes closer. */
export const LIMIT = { az: (50 * Math.PI) / 180, low: (14 * Math.PI) / 180, high: (68 * Math.PI) / 180, near: 3, far: 0.8 };
export const TOP = 8; // first ceiling channel
/** Where it is seen from: over the room from behind, from the listener's head, or from high up. */
export type Spot = "room" | "listener" | "above";
const PRESET: Record<Spot, { az: number; pitch: number; inside: number }> = { room: { az: 0, pitch: PITCH, inside: 0 }, listener: { az: 0, pitch: -0.08, inside: 1 }, above: { az: 0, pitch: LIMIT.high, inside: 0 } };
/** From the listener: how far one looks up and down and comes closer; to each side so much is seen that the corners' speakers are, upright between `least` and `most`. */
export const HEAD = { up: -1.4, down: 0.95, near: 2, far: 0.85, half: (58 * Math.PI) / 180, least: (70 * Math.PI) / 180, most: (94 * Math.PI) / 180 };
/** How far to each side a stereo song's speakers stand for the listener: where the front ones are (`full`), or as far in as a high, narrow picture needs. */
export const stereoX = (full: number, depth: number, aspect: number): number => {
  const up = clamp(2 * Math.atan(Math.tan(HEAD.half) / aspect), HEAD.least, HEAD.most);
  return Math.min(full, (depth / 2) * Math.tan(up / 2) * aspect * 0.78);
};
const BEHIND = 1e9; // where a thing behind the eye falls
/** A listener's ears, sitting. Sounds at height 0 in the file are there, not on the floor. */
export const EAR = 0.62;

// share of the room: from the left, from the front. The 7.1.4 places moved slightly, so that no two speakers cover each other
const PLACE: readonly (readonly [number, number])[] = [
  [0.063, 0], [0.937, 0], [0.5, 0], [0.38, 0], [0.05, 1], [0.95, 1], [0, 0.5], [1, 0.5], [0.24, 0.15], [0.76, 0.15], [0.338, 0.9], [0.662, 0.9],
];
export type P3 = [number, number, number];
/** The living room's loudspeakers: what each stands on (above its place) and how tall it is. */
export const BODY: readonly { foot: number; h: number }[] = PLACE.map(([x, z], c) => (c === LFE ? { foot: 0, h: 0.42 } : c >= TOP ? { foot: 0.02, h: 0.24 } : z === 0 ? { foot: 0.42, h: x === 0.5 ? 0.2 : 0.4 } : z === 1 ? { foot: 0.07, h: 0.3 } : { foot: 0.34, h: 0.4 }));
/** How far the bars go up to stand on them. */
const RAISE: readonly number[] = BODY.map((b) => b.foot + b.h);
/**
 * Which way each speaker is turned, about the upright: 0 faces the back of the picture's viewer (+z), a positive angle turns it to the right.
 * The front ones are turned in a little, the side and rear ones face across the room.
 */
export const YAW: readonly number[] = [12, -12, 0, 0, 95, -95, 90, -90, 12, -12, 168, -168].map((d) => (d * Math.PI) / 180);
/**
 * The line a speaker's bars stand in, low to high (x, z): along its cabinet, across its front or, on a speaker seen from its side, along its
 * depth. Always the way that runs from left to right in the usual view.
 */
export const ROW: readonly (readonly [number, number])[] = YAW.map((a) => {
  const [x, z] = Math.abs(Math.sin(a)) > 0.7 ? [Math.sin(a), Math.cos(a)] : [Math.cos(a), -Math.sin(a)], s = x < 0 ? -1 : 1;
  return [x * s, z * s];
});
/** What stands under a speaker's name, and what is said about it. */
export const NAMES: readonly string[] = ["Left", "Right", "Center", "Sub", "Back left", "Back right", "Side left", "Side right", "Top left", "Top right", "Top back left", "Top back right"];
/** Bars per speaker: the subwoofer carries only its lowest band. */
export const barsOf = (c: number): number => (c === LFE ? 1 : NB);

/**
 * Bars in the room: how long the longest is, how wide and deep (they are square, so that they are seen from any side), how far apart, and
 * the plate on the cabinet that they stand on. Lengths are lengths in the room: equal levels are equally long on every speaker.
 */
export const METER = { h: 0.76, bar: 0.068, step: 0.09, plate: 0.04, deep: 0.11 };
export const plateOf = (c: number): number => barsOf(c) * METER.step + 0.03;
/** The name's middle, below the bars' foot (at least so many pixels), and the room it takes with the logos under it. */
export const LABEL = { y: -0.13, letter: 0.058, h: 0.18, logos: 0.16, px: -12 };
/** An object's logo: its middle below the diamond's, clear of a loud one. In pixels its size, and what `below` adds for it. */
export const LOGO = { y: -0.07, px: 16, gap: 10 };

/** Objects are placed a little inside the speakers. */
const INSIDE_X = 0.84, INSIDE_Z = 0.76;

/** The speaker of 7.1.4 that stands at this place (x right, y back, z up, 0..1), or -1. Ceiling ones are written in the corners or a quarter in. */
export function speakerAt(x: number, y: number, z: number): number {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.03, right = near(x, 1) ? 1 : 0;
  if (near(z, 0)) {
    if (near(x, 0.5)) return near(y, 0) ? 2 : -1;
    return !right && !near(x, 0) ? -1 : near(y, 0) ? right : near(y, 0.5) ? 6 + right : near(y, 1) ? 4 + right : -1;
  }
  return near(z, 1) && (x < 0.28 || x > 0.72) && (y < 0.28 || y > 0.72) ? TOP + (y > 0.5 ? 2 : 0) + (x > 0.5 ? 1 : 0) : -1;
}
/**
 * Is this place one of the layout's speakers? Many songs carry their speaker channels as objects that stand there. `wide`: 9.1.6, with
 * wide and top middle speakers.
 */
export function onSpeaker(x: number, y: number, z: number, wide: boolean): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.03;
  return speakerAt(x, y, z) >= 0 || (wide && ((near(z, 0) && near(y, 0.16) && (near(x, 0) || near(x, 1))) || (near(z, 1) && near(y, 0.5) && (x < 0.28 || x > 0.72))));
}

/** A stereo song: its two speakers stand closer together, nearer and larger. */
const PAIR = { x: 1.2, z: -1, size: 1.2 };
const LISTENER = { half: 0.32, top: 0.8 }, AIR = { side: 0.3, top: 0.35, foot: 0.3, wall: 0.22 }; // and the room left around them

export type Box = { left: number; right: number; bottom: number; top: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Where one looks from, and how the room fills a picture. */
export class Eye {
  shape: Shape = { w: 6, d: 4.1, h: 1.9 };
  /** The bars stand on the living room's loudspeakers. */
  raised = false;
  /** The room keeps its width, for furniture along its front wall. */
  furnished = false;
  /** The picture, in css pixels. */
  width = 900;
  height = 600;
  /** Where it is, and where it goes: angle around the room, angle from above, zoom, how far the picture is moved, 1 for a stereo song's pair, 1 at the listener's head. */
  readonly now = { az: 0, pitch: PITCH, zoom: 1, x: 0, y: 0, pair: 0, inside: 0 };
  readonly to = { ...this.now };
  /** Where the bars of each speaker stand, and how large the speaker and its bars are. */
  readonly at = new Float32Array(NCH * 3);
  readonly size = new Float32Array(NCH).fill(1);
  spot: Spot = "room";
  /** The line each speaker's bars stand in just now (x, z): as ROW from outside, turned to face the listener from the head. */
  readonly rows = new Float32Array(NCH * 2);
  private slow = false;
  private cam: P3 = [0, 0, 0];
  private covers: Box[] = Array.from({ length: NCH }, () => ({ left: 0, right: 0, bottom: 0, top: 0 }));
  /** Room units per css pixel at the distance looked at (`outside`: as seen from outside, which also frames it), and the picture's middle. */
  k = 0.01;
  outside = 0.01;
  mx = 0;
  my = 0;
  private sa = 0; private ca = 1; private sp = 0; private cp = 1;
  private p: [number, number] = [0, 0];
  private q: [number, number] = [0, 0];
  private all: Box = { left: 0, right: 0, bottom: 0, top: 0 };
  constructor() { this.update(); }

  resize(w: number, h: number, reshape = true): void {
    this.width = Math.max(1, w); this.height = Math.max(1, h);
    // a high picture gets a deeper, higher and narrower room (without `reshape`, the room stays as it is for now)
    if (reshape) {
      const t = Math.round(clamp((1.75 - w / h) / 0.9, 0, 1) * 8) / 8;
      this.shape = this.furnished ? { w: 6, d: mix(4.5, 5.3, t), h: mix(1.9, 2.25, t) } : { w: mix(6.2, 4.5, t), d: mix(4.1, 4.9, t), h: mix(1.9, 2.4, t) };
    }
    this.update();
  }
  /** Its place in the room, and the way it looks. */
  get place(): P3 { return this.cam; }
  get ahead(): P3 { return [-this.sa * this.cp, -this.sp, -this.ca * this.cp]; }
  /** Has it been moved away from where its view starts? */
  get turned(): boolean { const { az, pitch, zoom, x, y } = this.to, from = PRESET[this.spot]; return Math.abs(az - from.az) + Math.abs(pitch - from.pitch) + Math.abs(zoom - 1) + Math.abs(x) + Math.abs(y) > 0.01; }

  /** Turns by an angle, within the limits; from the listener's head all the way round. */
  turn(az: number, pitch: number): void {
    const { to } = this;
    this.slow = false;
    if (to.inside) { to.az += az; to.pitch = clamp(to.pitch + pitch, HEAD.up, HEAD.down); }
    else { to.az = clamp(to.az + az, -LIMIT.az, LIMIT.az); to.pitch = clamp(to.pitch + pitch, LIMIT.low, LIMIT.high); }
  }
  /** From the listener's head: looks where the head points (degrees, right and up positive), the short way round. */
  face(yaw: number, pitch: number): void {
    const off = (-yaw * Math.PI) / 180 - this.now.az;
    this.slow = false;
    this.to.az = this.now.az + Math.atan2(Math.sin(off), Math.cos(off));
    this.to.pitch = clamp(PRESET.listener.pitch - (pitch * Math.PI) / 180, HEAD.up, HEAD.down);
  }
  /** Goes to a view, easing there; `now` at once. */
  go(spot: Spot, now = false): void {
    this.spot = spot;
    this.now.az = Math.atan2(Math.sin(this.now.az), Math.cos(this.now.az)); // the short way round
    Object.assign(this.to, PRESET[spot], { zoom: 1, x: 0, y: 0 });
    this.slow = true;
    if (now) { Object.assign(this.now, this.to); this.update(); }
  }
  /** Zooms by a factor; the point (css pixels) under the pointer stays where it is. */
  zoom(by: number, px = this.width / 2, py = this.height / 2): void {
    const { to } = this;
    this.slow = false;
    if (to.inside) { to.zoom = clamp(to.zoom * by, HEAD.far, HEAD.near); return; }
    const z = clamp(to.zoom * by, LIMIT.far, LIMIT.near), base = this.k * this.now.zoom, step = base / to.zoom - base / z;
    to.zoom = z;
    this.pan((px - this.width / 2) * step, -(py - this.height / 2) * step);
  }
  /** Moves the picture by room units; at the first size there is nowhere to go. */
  pan(x: number, y: number): void {
    if (this.to.inside) return;
    const { to, all } = this, free = Math.max(0, 1 - 1 / to.zoom) / 2;
    to.x = clamp(to.x + x, -(all.right - all.left) * free, (all.right - all.left) * free);
    to.y = clamp(to.y + y, -(all.top - all.bottom) * free, (all.top - all.bottom) * free);
  }
  back(): void { this.go(this.spot); }
  /** Whether it is still on its way. */
  get moving(): boolean { return (["az", "pitch", "zoom", "x", "y", "pair", "inside"] as const).some((i) => this.to[i] !== this.now[i]); }
  /** Goes on towards `to`. Returns whether it moved. */
  step(dt: number, still: boolean): boolean {
    let moved = false;
    for (const i of ["az", "pitch", "zoom", "x", "y", "pair", "inside"] as const) {
      const d = this.to[i] - this.now[i];
      if (!d) continue;
      this.now[i] = still || Math.abs(d) < 5e-4 ? this.to[i] : this.now[i] + d * (1 - Math.exp(-dt / (i === "pair" ? 0.28 : this.slow ? 0.2 : 0.07)));
      moved = true;
    }
    if (moved) this.update();
    return moved;
  }

  /** Works out everything that follows from the size and the angle. */
  update(): void {
    const { now, shape, at, size, all } = this, { pair } = now;
    this.sa = Math.sin(now.az); this.ca = Math.cos(now.az); this.sp = Math.sin(now.pitch); this.cp = Math.cos(now.pitch);
    this.cam = [this.sa * this.cp * DISTANCE, LOOK_AT + this.sp * DISTANCE, this.ca * this.cp * DISTANCE]; // from outside, which also frames it
    for (let c = 0; c < NCH; c++) {
      // (from the listener a stereo song's two stay where the front speakers are: that close they would fill the view)
      const [px, pz] = PLACE[c]!, i = c * 3, two = c < 2 ? pair * (1 - now.inside) : 0;
      size[c] = c < 2 ? mix(1, PAIR.size, two) : 1 - pair;
      at[i] = mix((px - 0.5) * shape.w, (c ? 1 : -1) * PAIR.x, two);
      at[i + 1] = (c >= TOP ? shape.h : 0) + (this.raised ? RAISE[c]! * size[c]! : 0);
      at[i + 2] = mix((pz - 0.5) * shape.d, PAIR.z, two);
      if (c < 2 && pair && now.inside && this.width && this.height) at[i] = mix(at[i]!, (c ? 1 : -1) * stereoX(shape.w / 2, shape.d, this.width / this.height), pair * now.inside);
      this.rows[c * 2] = ROW[c]![0]; this.rows[c * 2 + 1] = ROW[c]![1];
    }
    // the picture holds every speaker, or a stereo song's two and the listener; the room itself goes on past its edges
    all.left = all.bottom = Infinity; all.right = all.top = -Infinity;
    const add = (b: Box, m: Box) => { m.left = Math.min(m.left, b.left); m.right = Math.max(m.right, b.right); m.bottom = Math.min(m.bottom, b.bottom); m.top = Math.max(m.top, b.top); };
    const two = { ...all };
    for (let c = 0; c < NCH; c++) { const b = this.cover(c, this.covers[c]); if (c < 2) add(b, two); if (pair < 1) add(b, all); }
    this.project(this.p, 0, 0, 0, LISTENER.half); this.project(this.q, 0, 0, LISTENER.top, 0);
    add({ left: this.p[0] - LISTENER.half, right: this.p[0] + LISTENER.half, bottom: this.p[1], top: this.q[1] }, two);
    two.left -= AIR.side; two.right += AIR.side; two.top += AIR.top; two.bottom -= AIR.foot;
    if (this.furnished) { all.left -= AIR.wall; all.right += AIR.wall; } // the living room's side walls stand further out
    if (pair >= 1) Object.assign(all, two);
    else for (const s of ["left", "right", "bottom", "top"] as const) all[s] = mix(all[s], two[s], pair);
    const { width: w, height: h } = this, side = Math.min(30, w * 0.028);
    this.k = Math.max((all.right - all.left) / Math.max(50, w - side * 2), (all.top - all.bottom) / Math.max(50, h - side * 2)) / now.zoom;
    this.outside = this.k;
    this.mx = (all.left + all.right) / 2 + now.x;
    this.my = (all.top + all.bottom) / 2 + now.y;
    if (now.inside) this.enter(now.inside);
  }
  /** Moves the eye `t` of the way from outside to the listener's head, where each speaker's bars turn to be read from there. */
  private enter(t: number): void {
    const { cam, at, rows, now } = this, head: P3 = [0, EAR, 0], fov = clamp(2 * Math.atan((Math.tan(HEAD.half) * this.height) / this.width), HEAD.least, HEAD.most);
    this.cam = [mix(cam[0], head[0], t), mix(cam[1], head[1], t), mix(cam[2], head[2], t)];
    this.k = mix(this.k, (2 * Math.tan(fov / 2) * DISTANCE) / this.height / now.zoom, t);
    this.mx *= 1 - t; this.my *= 1 - t;
    for (let c = 0; c < NCH; c++) {
      // along the cabinet's front, low on the listener's left
      const x = Math.cos(YAW[c]!), z = -Math.sin(YAW[c]!), s = x * -at[c * 3 + 2]! + z * at[c * 3]! < 0 ? -1 : 1;
      const a = Math.atan2(ROW[c]![1], ROW[c]![0]), b = Math.atan2(z * s, x * s), turn = a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
      rows[c * 2] = Math.cos(turn); rows[c * 2 + 1] = Math.sin(turn);
    }
    for (let c = 0; c < NCH; c++) this.cover(c, this.covers[c]);
  }
  private depth(x: number, y: number, z: number): number { const [cx, cy, cz] = this.cam; return -((x - cx) * this.sa + (z - cz) * this.ca) * this.cp - (y - cy) * this.sp; }
  /** Where a point falls on the picture, in room units at the distance looked at. */
  project(out: { [i: number]: number }, at: number, x: number, y: number, z: number): void {
    const [cx, cy, cz] = this.cam, depth = this.depth(x, y, z), k = DISTANCE / depth;
    if (depth < 0.05) { out[at] = out[at + 1] = BEHIND; return; }
    out[at] = ((x - cx) * this.ca - (z - cz) * this.sa) * k;
    out[at + 1] = ((y - cy) * this.cp - ((x - cx) * this.sa + (z - cz) * this.ca) * this.sp) * k;
  }
  /** The same in css pixels of the picture. */
  pixel(x: number, y: number, z: number): [number, number] {
    this.project(this.p, 0, x, y, z);
    return [this.width / 2 + (this.p[0] - this.mx) / this.k, this.height / 2 - (this.p[1] - this.my) / this.k];
  }
  /** How far down in the room a point is that stands `on` lower on the picture. */
  below(x: number, y: number, z: number, on: number): number { return (on * this.depth(x, y, z)) / DISTANCE / this.cp; }

  /** The foot of one bar of a speaker in the room, or with `level` (0..1) its top. */
  bar(c: number, band: number, level = 0, out: P3 = [0, 0, 0]): P3 {
    const i = c * 3, s = this.size[c]!, rx = this.rows[c * 2]!, rz = this.rows[c * 2 + 1]!, along = (band - (barsOf(c) - 1) / 2) * METER.step * s;
    out[0] = this.at[i]! + rx * along; out[1] = this.at[i + 1]! + (METER.plate + METER.h * level) * s; out[2] = this.at[i + 2]! + rz * along;
    return out;
  }
  /** What a speaker's bars, name and logos cover on the picture. */
  cover(c: number, b: Box = { left: 0, right: 0, bottom: 0, top: 0 }): Box {
    const { at, p } = this, i = c * 3, s = this.size[c]!, half = (plateOf(c) / 2) * s, deep = (METER.deep / 2) * s, label = (NAMES[c]!.length * LABEL.letter) / 2;
    const foot = c < TOP && this.raised ? at[i + 1]! - RAISE[c]! * s : at[i + 1]!;
    this.project(p, 0, at[i]!, foot, at[i + 2]!);
    b.left = p[0] - label; b.right = p[0] + label; b.bottom = p[1] + LABEL.y * Math.max(1, s) - LABEL.h / 2 - LABEL.logos; b.top = p[1];
    const rx = this.rows[c * 2]!, rz = this.rows[c * 2 + 1]!;
    for (const u of [-half, half]) for (const v of [-deep, deep]) for (const y of [0, (METER.plate + METER.h) * s]) {
      this.project(p, 0, at[i]! + rx * u - rz * v, at[i + 1]! + y, at[i + 2]! + rz * u + rx * v);
      b.left = Math.min(b.left, p[0]); b.right = Math.max(b.right, p[0]); b.bottom = Math.min(b.bottom, p[1]); b.top = Math.max(b.top, p[1]);
    }
    if (b.right > BEHIND / 2) b.left = b.right = b.bottom = b.top = BEHIND; // partly behind the eye: not there to be hit
    return b;
  }
  /** The middle of a speaker's name. */
  name(c: number, px: number, out: { [i: number]: number } = [0, 0]): { [i: number]: number } {
    const i = c * 3, s = this.size[c]!;
    this.project(out, 0, this.at[i]!, this.foot(c), this.at[i + 2]!);
    out[1] = out[1]! + Math.min(LABEL.y * Math.max(1, s), LABEL.px * px);
    return out;
  }
  /** The height a speaker's name hangs under: the plate, or what its loudspeaker stands on. */
  foot(c: number): number { return this.at[c * 3 + 1]! - (this.raised && c < TOP ? RAISE[c]! * this.size[c]! : this.raised ? RAISE[c]! : 0); }
  /** Would a logo cover a speaker's bars or name? `x`, `y`: its diamond on the picture; `px`: room units per pixel. */
  onSpeaker(x: number, y: number, px: number): boolean {
    const at = y + LOGO.y - LOGO.gap * px, r = (LOGO.px / 2) * px;
    for (let c = 0; c < NCH; c++) { const b = this.covers[c]!; if (this.size[c]! > 0.5 && x + r > b.left && x - r < b.right && at + r > b.bottom && at - r < b.top) return true; }
    return false;
  }
  /** A place in the file's room box (x right, y back, z up) to the room's units. */
  object(x: number, y: number, z: number, out: { [i: number]: number }, at: number): void {
    out[at] = (x - 0.5) * this.shape.w * INSIDE_X;
    out[at + 1] = z >= 0 ? mix(EAR, this.shape.h, z) : EAR * (1 + z);
    out[at + 2] = (y - 0.5) * this.shape.d * INSIDE_Z;
  }

  /** What is at a point of the picture (css pixels): an object in `shown` before the speaker behind it. `band`: which of its bars, or -1. */
  pick(px: number, py: number, place: ArrayLike<number>, shown: ArrayLike<number>): Hit | null {
    const { k, p } = this, x = this.mx + (px - this.width / 2) * k, y = this.my - (py - this.height / 2) * k;
    let best = -1, near = REACH * k;
    for (let s = 0; s < shown.length && s < SLOTS; s++) {
      if (shown[s]! < 0.5) continue;
      this.project(p, 0, place[s * 3]!, place[s * 3 + 1]!, place[s * 3 + 2]!);
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < near) { near = d; best = s; }
    }
    if (best >= 0) return { kind: "objects", index: best, band: -1 };
    let hit = -1, close = Infinity;
    for (let c = 0; c < NCH; c++) {
      if (this.size[c]! < 0.5) continue;
      const b = this.covers[c]!;
      if (x < b.left || x > b.right || y < b.bottom || y > b.top) continue;
      const d = this.depth(this.at[c * 3]!, this.at[c * 3 + 1]!, this.at[c * 3 + 2]!); // turned, one can stand before another
      if (d < close) { close = d; hit = c; }
    }
    if (hit < 0) return null;
    // the bars stand in a row, from left to right
    const i = hit * 3, n = barsOf(hit), s = this.size[hit]!;
    let band = -1, off = METER.step * 0.6 * s;
    this.project(p, 0, this.at[i]!, this.at[i + 1]!, this.at[i + 2]!);
    if (y > p[1]) for (let b = 0; b < n; b++) { const at = this.bar(hit, b); this.project(p, 0, ...at); if (Math.abs(p[0] - x) < off) { off = Math.abs(p[0] - x); band = b; } }
    return { kind: "speakers", index: hit, band };
  }
}
export interface Hit { kind: "objects" | "speakers"; index: number; band: number }
const REACH = 18; // px around an object
