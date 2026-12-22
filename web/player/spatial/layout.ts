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
/** The living room's loudspeakers: what each stands on (above its place) and how tall it is. */
export const BODY: readonly { foot: number; h: number }[] = SPEAKERS.map(([x, , z], c) => (c === LFE ? { foot: 0, h: 0.42 } : c >= TOP ? { foot: 0.02, h: 0.24 } : z < -2 ? { foot: 0.42, h: x ? 0.4 : 0.2 } : z > 2 ? { foot: 0.07, h: 0.3 } : { foot: 0.34, h: 0.4 }));
/** How far the bars go up to stand on them. */
export const RAISE: readonly number[] = BODY.map((b, c) => b.foot + b.h + (c >= TOP + 2 ? 0.14 : 0.04)); // more for the rear ceiling ones, seen from above
export const NAMES: readonly string[] = CHANNELS;
/** Bars per speaker: LFE carries only its lowest band. */
export const barsOf = (c: number): number => (c === LFE ? 1 : NB);

// on the picture, in room units at the middle of the room
export const METER = { h: 0.72, bar: 0.076, step: 0.1 };
/** The name's middle, below the bars' foot (at least so many pixels), and the room it takes. */
export const LABEL = { y: -0.13, w: 0.36, h: 0.2, px: -11 };

/** An object's logo: its middle below the diamond's, clear of a loud one. In pixels its size, and what `below` adds for it. */
export const LOGO = { y: -0.07, px: 16, gap: 10 };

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
  const at: [number, number] = [0, 0];
  projectTo(at, 0, x, y, z);
  return at;
}
export function projectTo(out: { [i: number]: number }, at: number, x: number, y: number, z: number): void {
  const k = DISTANCE / depth(y, z);
  out[at] = x * k;
  out[at + 1] = ((y - LOOK_AT) * cp - z * sp) * k;
}
const depth = (y: number, z: number): number => DISTANCE - (y - LOOK_AT) * sp - z * cp;
/** How far down in the room a point is that stands `on` lower on the picture. */
export const below = (y: number, z: number, on: number): number => (on * depth(y, z)) / DISTANCE / cp;

export type Box = { left: number; right: number; bottom: number; top: number };
/** What a speaker's bars and name cover on the picture; `raised`: the bars stand on its loudspeaker, which counts too. */
export function cover(c: number, raised = false): Box {
  const p = SPEAKERS[c]!, [x, y] = project(p), foot = raised ? project([p[0], p[1] + RAISE[c]!, p[2]])[1] : y, half = Math.max((barsOf(c) * METER.step) / 2, LABEL.w / 2);
  return { left: x - half, right: x + half, bottom: y + LABEL.y - LABEL.h / 2, top: foot + METER.h };
}
/** Would a logo cover a speaker's name? `x`, `y`: its diamond on the picture; `px`: room units per pixel. */
export function onName(x: number, y: number, px: number): boolean {
  const at = y + LOGO.y - LOGO.gap * px;
  for (let c = 0; c < NCH; c++) if (Math.abs(NAME_AT[c]![0] - x) < 18 * px && Math.abs(NAME_AT[c]![1] + Math.min(LABEL.y, LABEL.px * px) - at) < 11 * px) return true;
  return false;
}
const NAME_AT = SPEAKERS.map(project);
const frame = (raised: boolean): Box => {
  const all = Array.from({ length: NCH }, (_, c) => cover(c, raised));
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, ROOM.h]) {
    const [px, py] = project([(x * ROOM.w) / 2, y, (z * ROOM.d) / 2]);
    all.push({ left: px, right: px, bottom: py, top: py });
  }
  return { left: Math.min(...all.map((b) => b.left)), right: Math.max(...all.map((b) => b.right)), bottom: Math.min(...all.map((b) => b.bottom)), top: Math.max(...all.map((b) => b.top)) };
};
/** What the picture must show: the room and every speaker. */
export const FRAME = frame(false);
/** The same for the living room, whose bars can stand higher. One frame for both, so that the room stays put when the loudspeakers go. */
export const TALL = frame(true);

/** Room units per css pixel in a picture of this size, and its middle. */
export function view(w: number, h: number, f: Box = FRAME): { k: number; x: number; y: number } {
  const side = Math.min(36, w * 0.03);
  return {
    k: Math.max((f.right - f.left) / Math.max(50, w - side * 2), (f.top - f.bottom) / Math.max(50, h - side * 2)),
    x: (f.left + f.right) / 2, y: (f.top + f.bottom) / 2,
  };
}
const REACH = 16; // px around an object
/** What is at a point of the picture (css pixels): an object in `shown` before the speaker behind it. */
export function pick(px: number, py: number, w: number, h: number, place: Float32Array, shown: ArrayLike<number>, f: Box = FRAME, raised = false): { kind: "objects" | "speakers"; index: number } | null {
  const v = view(w, h, f), x = v.x + (px - w / 2) * v.k, y = v.y - (py - h / 2) * v.k;
  let best = -1, near = REACH * v.k;
  for (let s = 0; s < shown.length; s++) {
    if (shown[s]! < 0.5) continue;
    const [ox, oy] = project([place[s * 3]!, place[s * 3 + 1]! + 0.05, place[s * 3 + 2]!]), d = Math.hypot(ox - x, oy - y);
    if (d < near) { near = d; best = s; }
  }
  if (best >= 0) return { kind: "objects", index: best };
  const c = SPEAKERS.findIndex((_, i) => { const b = cover(i, raised); return x >= b.left && x <= b.right && y >= b.bottom && y <= b.top; });
  return c < 0 ? null : { kind: "speakers", index: c };
}
