// The room of the Spatial audio view, in its own units: x to the right, y up, z to the back, seen from behind and above the listener.
// The camera never moves: a window only scales the picture. Bars and names have one size wherever they stand, so equal levels are
// equally long. The places are the 7.1.4 ones moved slightly, so that no two speakers cover each other. Pure.
import { CHANNELS, LFE, NB, NCH } from "../../../shared/spatial/levels";

export const ROOM = { w: 6, d: 4.1, h: 1.9 };
const PITCH = (36 * Math.PI) / 180, LOOK_AT = 0.7;
/** From the camera to the middle of the room. */
export const DISTANCE = 13;
export const TOP = 8; // first ceiling channel

// share of the room: from the left, from the front
const PLACE: readonly (readonly [number, number])[] = [
  [0.05, 0], [0.95, 0], [0.5, 0], [0.38, 0], [0.05, 1], [0.95, 1], [0, 0.55], [1, 0.55], [0.27, 0.22], [0.73, 0.22], [0.27, 0.92], [0.73, 0.92],
];
export type P3 = [number, number, number];
/** Where each speaker's bars stand. */
export const SPEAKERS: readonly P3[] = PLACE.map(([x, z], c) => [(x - 0.5) * ROOM.w, c >= TOP ? ROOM.h : 0, (z - 0.5) * ROOM.d]);
export const NAMES: readonly string[] = CHANNELS;
/** Bars per speaker: LFE carries only its lowest band. */
export const barsOf = (c: number): number => (c === LFE ? 1 : NB);

// on the picture, in room units at the middle of the room
export const METER = { h: 0.72, bar: 0.076, step: 0.1 };
/** The name's middle, below the bars' foot, and the room it takes. */
export const LABEL = { y: -0.13, w: 0.36, h: 0.2 };

/** Objects are placed a little inside the speakers. A room box position (x right, y back, z up) to the room's units. */
const INSIDE_X = 0.8, INSIDE_Z = 0.64;
export function objectPlace(x: number, y: number, z: number, out: Float32Array, at: number): void {
  out[at] = (x - 0.5) * ROOM.w * INSIDE_X;
  out[at + 1] = z * ROOM.h;
  out[at + 2] = (y - 0.5) * ROOM.d * INSIDE_Z;
}

/**
 * Is this place (x right, y back, z up, 0..1) one of the layout's speakers? Many songs carry their speaker channels as objects that stand
 * there. Ceiling speakers are written in the corners or a quarter in. `wide`: 9.1.6, with wide and top middle speakers.
 */
export function onSpeaker(x: number, y: number, z: number, wide: boolean): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.03, side = near(x, 0) || near(x, 1);
  if (near(z, 0)) return (side && (near(y, 0) || near(y, 0.5) || near(y, 1) || (wide && near(y, 0.16)))) || (near(x, 0.5) && near(y, 0));
  return near(z, 1) && (x < 0.28 || x > 0.72) && (y < 0.28 || y > 0.72 || (wide && near(y, 0.5)));
}

const cp = Math.cos(PITCH), sp = Math.sin(PITCH);
export const EYE: P3 = [0, LOOK_AT + sp * DISTANCE, cp * DISTANCE];
export const TARGET: P3 = [0, LOOK_AT, 0];
/** Where a point falls on the picture. */
export function project([x, y, z]: P3): [number, number] {
  const up = (y - LOOK_AT) * cp - z * sp, k = DISTANCE / (DISTANCE - (y - LOOK_AT) * sp - z * cp);
  return [x * k, up * k];
}

export type Box = { left: number; right: number; bottom: number; top: number };
/** What a speaker's bars and name cover on the picture. */
export function cover(c: number): Box {
  const [x, y] = project(SPEAKERS[c]!), half = Math.max((barsOf(c) * METER.step) / 2, LABEL.w / 2);
  return { left: x - half, right: x + half, bottom: y + LABEL.y - LABEL.h / 2, top: y + METER.h };
}
/** What the picture must show: the room and every speaker. */
export const FRAME: Box = (() => {
  const all = Array.from({ length: NCH }, (_, c) => cover(c));
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, ROOM.h]) {
    const [px, py] = project([(x * ROOM.w) / 2, y, (z * ROOM.d) / 2]);
    all.push({ left: px, right: px, bottom: py, top: py });
  }
  return { left: Math.min(...all.map((b) => b.left)), right: Math.max(...all.map((b) => b.right)), bottom: Math.min(...all.map((b) => b.bottom)), top: Math.max(...all.map((b) => b.top)) };
})();

/** Room units per css pixel in a picture of this size, and its middle. */
export function view(w: number, h: number): { k: number; x: number; y: number } {
  const side = Math.min(36, w * 0.03);
  return {
    k: Math.max((FRAME.right - FRAME.left) / Math.max(50, w - side * 2), (FRAME.top - FRAME.bottom) / Math.max(50, h - side * 2)),
    x: (FRAME.left + FRAME.right) / 2, y: (FRAME.top + FRAME.bottom) / 2,
  };
}
const REACH = 16; // px around an object
/** What is at a point of the picture (css pixels): an object in `shown` before the speaker behind it. */
export function pick(px: number, py: number, w: number, h: number, place: Float32Array, shown: ArrayLike<number>): { kind: "objects" | "speakers"; index: number } | null {
  const v = view(w, h), x = v.x + (px - w / 2) * v.k, y = v.y - (py - h / 2) * v.k;
  let best = -1, near = REACH * v.k;
  for (let s = 0; s < shown.length; s++) {
    if (shown[s]! < 0.5) continue;
    const [ox, oy] = project([place[s * 3]!, place[s * 3 + 1]! + 0.05, place[s * 3 + 2]!]), d = Math.hypot(ox - x, oy - y);
    if (d < near) { near = d; best = s; }
  }
  if (best >= 0) return { kind: "objects", index: best };
  const c = SPEAKERS.findIndex((_, i) => { const b = cover(i); return x >= b.left && x <= b.right && y >= b.bottom && y <= b.top; });
  return c < 0 ? null : { kind: "speakers", index: c };
}
