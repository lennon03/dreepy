// The Living room: the same room, bars and diamonds as the Studio (scene.ts) over a furnished room in pixels, seen through its missing
// fourth wall. It is sunset: a glass door looks into the garden (garden.ts), a lamp is on, and the speakers light what stands around them.
// The furniture carries no data and stands clear of the speakers. scene.ts draws it into a small picture when the eye moves, and shows that
// in whole pixels, so none of this costs anything while the eye rests.
import {
  MeshBasicMaterial,
  AmbientLight, BasicShadowMap, CylinderGeometry, DirectionalLight, Group, type Light, type Object3D, type Scene, SphereGeometry, type WebGLRenderer,
} from "three";
import { LFE } from "../../../shared/spatial/levels";
import { brickWall, doorSun, garden } from "./garden";
import { bake, kit } from "./kit";
import { BODY, Eye, METER, type Shape, stereoX, TOP, YAW } from "./layout";
import type { Furniture, Look } from "./scene";

const C = {
  wall: "#e3dcd3", trim: "#f5f0e8", slab: "#8a5d49", sofa: "#c4776f", seat: "#d68d83", cushion: "#edc069", orange: "#de7d47", sky: "#7f86b8", sky2: "#e0a183",
  wood: "#c8965c", dark: "#96613f", pale: "#dcc6a6", inside: "#80553a", shade: "#ffe9b8", brass: "#a9805a", pot: "#b86e50", leaf: "#6f9a5b", leaf2: "#8db36a", black: "#3a3642", screen: "#55526a", cone: "#a39cab", case: "#c08d5c",
  ceiling: "#cfc4b8", wall2: "#d6c4b6", brickTop: "#b08a7c",
  hill: "#6d86a0", rug: "#8f5a66", rug2: "#6e4555", curtain: "#e9cdae", curtain2: "#d9b598", fur: "#4d4654",
};
const PLANKS = ["#c39a74", "#bd936d", "#c9a17b", "#c0966f"], BOOKS = ["#4d6f9c", "#d8c9a8", "#b75f5b", "#6f9a5b", "#5d4a78"];

export const LIVING: Look = {
  bg: "#1d1e26", dim: "#b9a99c", object: "#fff6e6", name: "#fff6e6", ink: "#2c1c24",
  colors: ["#cf6042", "#eba84f", "#f6ebd6", "#86bbe6", "#4f7fd6"],
  furnish,
};

/** Fills the scene. `texel`: the size of a pixel in room units. */
function furnish(scene: Scene, renderer: WebGLRenderer, texel: { value: number }, shape: Shape, inside: { value: number }): Furniture {
  const eye = new Eye();
  eye.shape = shape;
  eye.update();
  const spot = (c: number) => [eye.at[c * 3]!, eye.at[c * 3 + 2]!] as const;
  const { add, flat, group, box, can } = kit(scene, texel, inside);
  const ball = (r: number, sides = 10) => new SphereGeometry(r, sides, Math.round(sides * 0.7));
  /** A row of books standing from `x` on, `span` wide. */
  const shelf = (to: Object3D, x: number, y: number, z: number, span: number, tall: number, seed: number) => {
    for (let at = x, i = seed; ; i++) {
      const w = 0.032 + ((i * 7) % 4) * 0.008, h = tall * (0.7 + ((i * 5) % 6) * 0.06);
      if (at + w > x + span) break;
      if (i % 11 === 9) { at += 0.05; continue; } // a gap where one was taken
      add(box(w - 0.004, h, 0.17), BOOKS[(i * 3 + (i >> 2)) % 5]!, at + w / 2, y + h / 2, z, to, false);
      if (w > 0.045) add(box(w - 0.003, 0.012, 0.172), C.pale, at + w / 2, y + h * 0.78, z, to, false);
      at += w;
    }
  };
  /** A plant in a pot: leaves round a middle. */
  const potted = (to: Object3D, x: number, y: number, z: number, size: number) => {
    const at = group(x, y, z, to);
    at.scale.setScalar(size);
    add(can(0.1, 0.07, 0.13), C.pot, 0, 0.065, 0, at);
    const leaf = ball(0.055, 8).scale(1, 2.1, 0.35).translate(0, 0.14, 0);
    for (let i = 0; i < 8; i++) { const l = add(leaf, i % 2 ? C.leaf : C.leaf2, 0, 0.1, 0, at); l.rotation.y = i * 2.4; l.rotateX(0.15 + (i % 3) * 0.3); }
  };
  /** A framed picture of hills under a sun, hung flat: it faces +z until the caller turns it. */
  const picture = (to: Object3D, x: number, y: number, z: number, w: number, h: number, sky: string) => {
    const at = group(x, y, z, to);
    add(box(w, h, 0.025), C.dark, 0, 0, 0, at);
    flat(box(w - 0.07, h - 0.07, 0.004), C.pale, 0, 0, 0.014, at);
    flat(box(w - 0.11, h - 0.11, 0.004), sky, 0, 0, 0.017, at);
    flat(can(h * 0.11, h * 0.11, 0.004).rotateX(Math.PI / 2), C.shade, w * 0.12, h * 0.07, 0.02, at);
    flat(box(w - 0.11, h * 0.18, 0.004), C.leaf, 0, -h * 0.5 + 0.055 + h * 0.09, 0.022, at);
    flat(ball(1).scale(w * 0.22, h * 0.16, 0.004), C.hill, -w * 0.17, -h * 0.17, 0.023, at);
    return at;
  };

  // the floor, plank by plank, and three walls; the fourth is where we look in
  const H = shape.h + 0.1, w = shape.w + 0.5, back = -shape.d / 2 - 0.24, near = shape.d / 2 + 0.36, d = near - back, rows = 14, deep = d / rows, side = shape.d / 2 - back;
  add(box(w + 0.16, 0.12, d + 0.08), C.slab, 0, -0.085, (near + back) / 2 - 0.04);
  for (let i = 0; i < rows; i++) {
    let x = -w / 2;
    for (let q = 0; x < w / 2 - 1e-6; q++) {
      const len = Math.min(w / 2 - x, q ? 2.1 : 0.7 + ((i * 5) % 7) * 0.22);
      add(box(len, 0.02, deep), PLANKS[(i * 3 + q * 2 + (i >> 1)) % 4]!, x + len / 2, -0.012, back + deep * (i + 0.5), scene, false);
      x += len;
    }
  }
  const walls = group(0, 0, 0);
  const sides = [group(0, 0, 0), group(0, 0, 0)] as const;
  /** The glass door into the garden, between the centre speaker and the right one. */
  const door = { left: 0.45, right: 2.18, top: Math.min(1.74, H - 0.14) }, wide = door.right - door.left, mid = (door.left + door.right) / 2;
  const slab = (from: number, to: number, low: number, high: number) => add(box(to - from, high - low, 0.08), C.wall, (from + to) / 2, (low + high) / 2, back - 0.04, walls, false);
  slab(-w / 2 - 0.08, door.left, -0.02, H - 0.02);
  slab(door.right, w / 2 + 0.08, -0.02, H - 0.02);
  slab(door.left, door.right, door.top, H - 0.02);
  for (const [from, to] of [[-w / 2, door.left], [door.right, w / 2]] as const) add(box(to - from, 0.09, 0.03), C.trim, (from + to) / 2, 0.045, back + 0.015, walls, false);
  for (const s of [-1, 1]) {
    const to = sides[s < 0 ? 0 : 1];
    flat(box(0.08, H, side), s < 0 ? "#c9b5a7" : "#d6c4b6", s * (w / 2 + 0.04), H / 2 - 0.02, back + side / 2, to);
    flat(box(0.08, 0.02, side + 0.08), C.trim, s * (w / 2 + 0.04), H - 0.015, back + side / 2 - 0.04, to);
    add(box(0.03, 0.09, side), C.trim, s * (w / 2 - 0.015), 0.045, back + side / 2, to, false);
  }
  flat(box(w + 0.16, 0.02, 0.08), C.trim, 0, H - 0.015, back - 0.04, walls);

  // the door: its frame, the two sliding leaves, a curtain drawn aside and a small clock
  for (const x of [door.left, door.right]) add(box(0.07, door.top, 0.12), C.trim, x, door.top / 2, back - 0.02, walls, false);
  add(box(wide + 0.07, 0.07, 0.12), C.trim, mid, door.top, back - 0.02, walls, false);
  add(box(wide, 0.035, 0.12), C.trim, mid, 0.0175, back - 0.02, walls, false);
  add(box(0.04, door.top, 0.035), C.trim, mid, door.top / 2, back - 0.05, walls, false);
  for (const x of [mid - 0.06, mid + 0.06]) add(box(0.018, 0.09, 0.02), C.trim, x, door.top * 0.36, back - 0.03, walls, false);
  add(box(wide + 0.3, 0.025, 0.025), C.brass, mid, door.top + 0.09, back + 0.05, walls, false);
  for (let i = 0; i < 4; i++) add(can(0.028, 0.036, door.top + 0.06), i % 2 ? C.curtain : C.curtain2, door.left - 0.07 + i * 0.047, (door.top + 0.06) / 2 + 0.02, back + 0.05 + (i % 2) * 0.012, walls, i === 0);
  const clock = group(-0.92, H - 0.34, back + 0.02, walls);
  add(can(0.14, 0.14, 0.03).rotateX(Math.PI / 2), C.dark, 0, 0, 0, clock);
  flat(can(0.115, 0.115, 0.004).rotateX(Math.PI / 2), C.trim, 0, 0, 0.018, clock);
  flat(box(0.014, 0.08, 0.004), C.black, 0, 0.033, 0.023, clock);
  flat(box(0.062, 0.014, 0.004), C.black, 0.026, 0, 0.023, clock);

  // on the side walls, gone with their wall: framed pictures
  const hung = (s: number, y: number, z: number, wd: number, hg: number, sky: string) => { picture(sides[s < 0 ? 0 : 1], s * (w / 2 - 0.015), y, z, wd, hg, sky).rotation.y = -s * Math.PI / 2; };
  hung(-1, 1.33, 1.15, 0.52, 0.4, C.sky2);
  hung(1, 1.12, -1.32, 0.46, 0.36, C.sky);
  hung(1, 1.2, -0.68, 0.34, 0.44, C.sky2);
  hung(1, 1.25, 1.2, 0.5, 0.38, C.hill);

  // a loudspeaker under each speaker's bars, turned as they are: the front ones on cabinets, the others on stands, the ceiling ones on an
  // arm from behind. The bars stand in a row along its top, so a cabinet is at least as large that way as its row
  const speakers = group(0, 0, 0), units: Group[] = [];
  const cone = (to: Object3D, r: number, x: number, y: number, z: number) => { for (const [k, c, out] of [[1, C.cone, 0.012], [0.42, C.black, 0.02]] as const) add(new CylinderGeometry(r * k, r * k, 0.012, 16).rotateX(Math.PI / 2), c, x, y, z + out, to, false); };
  BODY.forEach((_, c) => {
    const [x, z] = spot(c), top = c >= TOP, front = c <= LFE, sub = c === LFE, centre = c === 2, yaw = YAW[c]!, sideways = Math.abs(Math.sin(yaw)) > 0.7;
    const at = group(x, 0, z, speakers);
    const foot = (top ? shape.h : 0) + BODY[c]!.foot, bh = BODY[c]!.h;
    const row = METER.step * 5 + 0.05, [bw, bd] = sub ? [0.42, 0.34] : centre ? [0.54, 0.2] : sideways ? [0.24, row] : [row, 0.22];
    units.push(at);
    if (top) {
      const arm = group(0, foot + bh / 2, 0, at);
      arm.rotation.y = yaw;
      add(box(0.04, 0.04, 0.16), C.brass, 0, 0, -bd / 2 - 0.07, arm);
      add(can(0.06, 0.06, 0.025).rotateX(Math.PI / 2), C.brass, 0, 0, -bd / 2 - 0.155, arm);
    } else if (front && !sub) {
      const cw = centre ? 0.66 : 0.6, half = cw / 2;
      add(box(cw, 0.34, 0.3), C.dark, 0, 0.23, 0, at);
      add(box(cw + 0.05, 0.03, 0.34), C.wood, 0, 0.415, 0, at);
      for (const q of [-1, 1]) {
        add(box(half - 0.05, 0.26, 0.012), C.wood, (q * half) / 2, 0.23, 0.152, at, false);
        add(box(0.02, 0.05, 0.02), C.brass, q * 0.035, 0.25, 0.165, at, false);
        add(box(0.04, 0.06, 0.24), C.dark, q * (half - 0.04), 0.03, 0, at, false);
      }
    } else if (!sub) {
      const stand = group(0, 0, 0, at);
      stand.rotation.y = yaw;
      add(box(0.28, 0.035, 0.34), C.dark, 0, 0.018, 0, stand);
      for (const q of [-1, 1]) add(box(0.06, foot - 0.05, 0.045), C.wood, 0, foot / 2, q * 0.09, stand);
      add(box(bw - 0.03, 0.03, bd - 0.04), C.dark, 0, foot - 0.015, 0, stand);
    }
    const body = group(0, foot + bh / 2, 0, at);
    body.rotation.y = yaw;
    add(box(bw, bh, bd, 0.015), C.case, 0, 0, 0, body);
    add(box(bw - 0.05, bh - 0.05, 0.012), C.black, 0, 0, bd / 2 + 0.003, body, false);
    if (!front) add(box(bw * 0.4, bh * 0.25, 0.012), C.black, 0, -bh * 0.18, -bd / 2 - 0.004, body, false); // the sockets
    if (sideways) for (const q of [-1, 1]) add(box(0.008, bh * 0.14, bd * 0.6), C.dark, q * (bw / 2 + 0.002), -bh * 0.3, 0, body, false); // a band along its sides
    const face = bd / 2 + 0.006;
    if (sub) cone(body, 0.15, 0, 0, face);
    else if (centre) { for (const q of [-0.16, 0.16]) cone(body, 0.065, q, 0, face); cone(body, 0.03, 0, 0, face); }
    else if (top) { for (const q of [-0.1, 0.1]) cone(body, 0.07, q, 0, face); }
    else if (sideways) { cone(body, 0.075, 0, -0.075, face); cone(body, 0.038, 0, 0.09, face); }
    else { cone(body, 0.085, -0.08, -0.03, face); cone(body, 0.042, 0.11, 0.06, face); }
    if (top) at.traverse((o) => { o.castShadow = false; });
  });

  // a rug under the seat and the table
  const rug = group(0, 0, 0.08);
  add(box(2.7, 0.008, 1.9), C.rug2, 0, 0.004, 0, rug, false);
  add(box(2.52, 0.008, 1.72), C.rug, 0, 0.007, 0, rug, false);
  for (const s of [-1, 1]) {
    for (const [x, wd] of [[0.98, 0.07], [0.83, 0.025]] as const) add(box(wd, 0.008, 1.5), C.pale, s * x, 0.01, 0, rug, false);
    for (let i = 0; i < 17; i++) add(box(0.07, 0.006, 0.028), C.pale, s * 1.38, 0.003, -0.88 + i * 0.11, rug, false); // the fringe
  }

  // the corner sofa, its back to us, with patterned cushions and a blanket over it
  const sofa = group(0, 0, 0.55);
  add(box(1.56, 0.2, 0.62, 0.05), C.sofa, 0, 0.15, 0, sofa);
  add(box(0.52, 0.2, 0.5, 0.05), C.sofa, -0.6, 0.15, -0.52, sofa);
  add(box(0.46, 0.11, 0.48, 0.045), C.seat, -0.6, 0.27, -0.52, sofa);
  for (const s of [-1, 1]) {
    add(box(0.68, 0.13, 0.5, 0.05), C.seat, s * 0.34, 0.27, -0.06, sofa);
    add(box(0.19, 0.36, 0.66, 0.06), C.sofa, s * 0.78, 0.22, 0, sofa);
    add(box(0.73, 0.46, 0.18, 0.06), C.sofa, s * 0.365, 0.33, 0.26, sofa);
    const pad = group(s * 0.5, 0.43, 0.05, sofa);
    pad.rotation.set(-0.25, s * -0.2, s * 0.12);
    add(box(0.27, 0.27, 0.11, 0.045), s < 0 ? C.cushion : C.orange, 0, 0, 0, pad);
    for (const q of [-1, 1]) add(box(0.21, 0.022, 0.006), C.pale, 0, q * 0.055, 0.058, pad, false);
    add(box(0.07, 0.07, 0.006), s < 0 ? C.orange : C.cushion, 0, 0, 0.059, pad, false).rotation.z = Math.PI / 4;
  }
  add(box(0.36, 0.42, 0.215, 0.03), C.orange, -0.36, 0.37, 0.262, sofa);
  for (const y of [0.24, 0.34, 0.44]) add(box(0.36, 0.03, 0.01), C.cushion, -0.36, y, 0.372, sofa, false);

  // a cat asleep on the rug
  const cat = group(0.74, 0, -0.46);
  cat.rotation.y = -0.6;
  add(ball(0.11, 12).scale(1.25, 0.62, 1), C.fur, 0, 0.075, 0, cat);
  add(ball(0.06, 10), C.fur, 0.11, 0.1, 0.055, cat);
  for (const q of [-1, 1]) add(can(0, 0.022, 0.045), C.fur, 0.11 + q * 0.032, 0.163, 0.055, cat);
  for (let i = 0; i < 5; i++) add(ball(0.027, 8), i === 4 ? C.pale : C.fur, 0.04 - i * 0.043, 0.035, 0.115 - i * i * 0.004, cat, false);

  // the coffee table: bowls, books, a mug and an open magazine, another underneath
  const table = group(0, 0, -0.4);
  add(box(0.86, 0.05, 0.42), C.pale, 0, 0.25, 0, table);
  add(box(0.74, 0.03, 0.32), C.pale, 0, 0.09, 0, table);
  for (const x of [-0.38, 0.38]) for (const z of [-0.17, 0.17]) add(box(0.05, 0.23, 0.05), C.pale, x, 0.115, z, table);
  add(can(0.06, 0.035, 0.04), C.leaf2, -0.16, 0.295, 0.04, table);
  add(can(0.055, 0.03, 0.04), C.orange, 0.12, 0.295, -0.04, table);
  add(box(0.17, 0.028, 0.12), BOOKS[0]!, -0.31, 0.29, -0.06, table).rotation.y = 0.2;
  add(box(0.15, 0.024, 0.11), BOOKS[2]!, -0.31, 0.316, -0.06, table).rotation.y = -0.15;
  add(can(0.032, 0.028, 0.07), C.trim, 0.3, 0.31, 0.06, table);
  for (const q of [-1, 1]) add(box(0.09, 0.008, 0.13), C.trim, 0.01 + q * 0.047, 0.28, 0.09, table, false).rotation.z = q * 0.08;
  add(box(0.22, 0.05, 0.16), BOOKS[3]!, 0.18, 0.13, 0, table, false);

  // a pouf, slippers, and a basket with rolled blankets
  add(can(0.16, 0.18, 0.17), C.cushion, -1.24, 0.085, -0.18);
  flat(can(0.04, 0.04, 0.006), C.orange, -1.24, 0.172, -0.18);
  for (const q of [0, 1]) add(ball(0.045, 8).scale(0.75, 0.5, 1.5), C.seat, 0.55 + q * 0.1, 0.025, 1.04 - q * 0.04);
  const basket = group(1.3, 0, 0.02);
  add(can(0.15, 0.12, 0.17), C.wood, 0, 0.085, 0, basket);
  for (const y of [0.05, 0.12]) add(can(0.152 - (0.17 - y) * 0.18, 0.15 - (0.17 - y) * 0.18, 0.018), C.dark, 0, y, 0, basket, false);
  for (const [x, c, r] of [[-0.045, C.hill, 0.7], [0.055, C.curtain, -0.9]] as const) add(can(0.045, 0.045, 0.24), c, x, 0.2, 0, basket).rotation.set(0.25, 0, r);

  // a small table with the lamp, and a plant on the other side
  const stand = group(1.14, 0, 0.55);
  add(box(0.34, 0.04, 0.34), C.dark, 0, 0.32, 0, stand);
  add(box(0.28, 0.03, 0.28), C.dark, 0, 0.1, 0, stand);
  for (const x of [-0.14, 0.14]) for (const z of [-0.14, 0.14]) add(box(0.04, 0.3, 0.04), C.dark, x, 0.15, z, stand);
  add(box(0.17, 0.03, 0.13), BOOKS[4]!, 0, 0.13, 0, stand, false);
  add(can(0.06, 0.075, 0.03), C.brass, 0, 0.355, 0, stand);
  add(can(0.014, 0.014, 0.13), C.brass, 0, 0.43, 0, stand);
  flat(can(0.085, 0.14, 0.17), C.shade, 0, 0.57, 0, stand);
  const plant = group(-1.2, 0, 0.62), leaf = ball(0.075, 12).scale(1, 2.4, 0.35).translate(0, 0.19, 0);
  add(can(0.13, 0.1, 0.2), C.pot, 0, 0.1, 0, plant);
  for (let i = 0; i < 9; i++) {
    const l = add(leaf, i % 2 ? C.leaf : C.leaf2, 0, 0.16, 0, plant);
    l.rotation.y = i * 2.4 + 0.4;
    l.rotateX(0.18 + (i % 3) * 0.26);
  }

  // what stands along the side walls hides only when one looks from behind that wall
  const props = [group(0, 0, 0), group(0, 0, 0)] as const;
  // left: a packed bookcase with things on top, and a basket of umbrellas
  const books = group(-w / 2 + 0.17, 0, Math.max(back + 0.95, -1.12), props[0]);
  books.rotation.y = Math.PI / 2;
  add(box(1.16, 1.3, 0.03), C.inside, 0, 0.67, -0.12, books);
  for (const x of [-0.57, 0.57]) add(box(0.05, 1.34, 0.28), C.wood, x, 0.67, 0, books);
  for (const y of [0.05, 0.37, 0.69, 1.01, 1.33]) add(box(1.16, 0.04, 0.28), C.wood, 0, y, 0, books);
  shelf(books, -0.53, 0.07, 0.02, 0.62, 0.27, 1);
  add(box(0.34, 0.2, 0.2, 0.02), C.hill, 0.3, 0.175, 0.02, books);
  shelf(books, -0.53, 0.39, 0.02, 1.06, 0.27, 4);
  shelf(books, -0.53, 0.71, 0.02, 0.4, 0.27, 9);
  potted(books, 0.02, 0.71, 0.02, 0.8);
  shelf(books, 0.14, 0.71, 0.02, 0.4, 0.27, 2);
  shelf(books, -0.53, 1.03, 0.02, 0.72, 0.27, 6);
  add(ball(0.07, 12), C.orange, 0.36, 1.1, 0.04, books);
  add(box(0.3, 0.09, 0.2), BOOKS[1]!, -0.3, 1.395, 0, books);
  potted(books, 0.28, 1.35, 0, 0.95);
  const brolly = group(-w / 2 + 0.22, 0, 1.18, props[0]);
  add(can(0.11, 0.095, 0.3), C.wood, 0, 0.15, 0, brolly);
  for (const y of [0.04, 0.27]) add(can(0.114, 0.11, 0.025), C.brass, 0, y, 0, brolly, false);
  for (const [x, z, tip, c] of [[-0.035, 0.02, 0.16, BOOKS[0]!], [0.04, -0.02, -0.2, BOOKS[2]!], [0.01, 0.045, -0.04, C.cushion]] as const) {
    const one = group(x, 0.3, z, brolly);
    one.rotation.z = tip;
    add(can(0.03, 0.012, 0.2), c, 0, 0.04, 0, one);
    add(can(0.01, 0.01, 0.12), C.dark, 0, 0.19, 0, one, false);
    add(box(0.055, 0.022, 0.022), C.dark, 0.018, 0.255, 0, one, false);
  }
  // right: a sideboard with plants, a radio and small things; a tall plant further on
  const board = group(w / 2 - 0.19, 0, Math.max(back + 0.93, -1.05), props[1]);
  board.rotation.y = -Math.PI / 2;
  add(box(1.22, 0.04, 0.34), C.wood, 0, 0.53, 0, board);
  add(box(1.18, 0.4, 0.02), C.inside, 0, 0.31, -0.15, board);
  for (const x of [-0.58, -0.19, 0.19, 0.58]) add(box(0.04, 0.45, 0.32), C.wood, x, 0.285, 0, board);
  for (const y of [0.1, 0.31]) add(box(1.16, 0.035, 0.32), C.wood, 0, y, 0, board);
  for (const x of [-0.38, 0.38]) { add(box(0.34, 0.37, 0.015), C.pale, x, 0.31, 0.155, board); add(box(0.02, 0.07, 0.02), C.brass, x - Math.sign(x) * 0.12, 0.33, 0.17, board, false); }
  shelf(board, -0.16, 0.33, 0.02, 0.32, 0.17, 3);
  add(ball(0.065, 10).scale(1, 0.75, 1), C.hill, -0.06, 0.17, 0.03, board);
  add(box(0.1, 0.1, 0.1, 0.01), C.cushion, 0.08, 0.17, 0.03, board);
  potted(board, -0.44, 0.55, 0, 1.25);
  potted(board, 0.47, 0.55, 0.02, 0.85);
  add(box(0.3, 0.16, 0.12, 0.03), C.orange, 0.06, 0.63, -0.02, board);
  add(can(0.045, 0.045, 0.012).rotateX(Math.PI / 2), C.pale, -0.01, 0.63, 0.045, board, false);
  for (const q of [0, 1]) add(can(0.012, 0.012, 0.014).rotateX(Math.PI / 2), C.dark, 0.1 + q * 0.05, 0.62, 0.045, board, false);
  add(can(0.04, 0.052, 0.1), C.hill, -0.2, 0.6, 0.06, board);
  const tall = group(w / 2 - 0.28, 0, 1.2, props[1]);
  add(can(0.12, 0.09, 0.22), C.pale, 0, 0.11, 0, tall);
  add(can(0.018, 0.026, 0.45), C.dark, 0, 0.42, 0, tall);
  for (let i = 0; i < 13; i++) add(ball(0.09, 8).scale(1, 0.45, 0.7), i % 2 ? C.leaf : C.leaf2, Math.cos(i * 2.4) * (0.06 + (i % 3) * 0.035), 0.5 + i * 0.026, Math.sin(i * 2.4) * (0.06 + (i % 3) * 0.035), tall).rotation.y = -i * 2.4;

  // what only the listener sees, for from outside one looks in through it: the fourth wall, the walls' tops and the ceiling
  const within = group(0, 0, 0), C_H = shape.h + 1.35, front = near + 0.04, long = front - back + 0.08, midZ = (front + back - 0.08) / 2;
  flat(box(w + 0.16, 0.06, long), C.ceiling, 0, C_H + 0.03, midZ, within);
  // (a little in front of the edges that close the walls as cut for the view from outside)
  const cut = H - 0.04;
  flat(box(w + 0.16, C_H - cut, 0.08), C.wall, 0, (C_H + cut) / 2, back - 0.034, within);
  add(box(w + 0.16, C_H, 0.08), C.wall, 0, C_H / 2, front, within, false);
  add(box(w, 0.09, 0.03), C.trim, 0, 0.045, front - 0.055, within, false);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + 0.04), tone = s < 0 ? C.brickTop : C.wall2;
    flat(box(0.08, C_H - cut, shape.d / 2 - back), tone, x - s * 0.006, (C_H + cut) / 2, back + (shape.d / 2 - back) / 2, within);
    flat(box(0.08, C_H, front - shape.d / 2), tone, x, C_H / 2, (front + shape.d / 2) / 2, within);
    add(box(0.03, 0.09, front - shape.d / 2), C.trim, s * (w / 2 - 0.015), 0.045, (front + shape.d / 2) / 2, within, false);
  }
  for (const y of [C_H - 0.04]) { // a moulding where the walls meet the ceiling
    add(box(w, 0.08, 0.08), C.trim, 0, y, back + 0.04, within, false);
    add(box(w, 0.08, 0.08), C.trim, 0, y, front - 0.08, within, false);
    for (const s of [-1, 1]) add(box(0.08, 0.08, long - 0.2), C.trim, s * (w / 2 - 0.04), y, midZ, within, false);
  }
  flat(can(0.34, 0.42, 0.09), C.shade, 0, C_H - 0.04, 0.1, within);
  // the ceiling speakers hang from it
  const rods = group(0, 0, 0, within);
  for (let c = TOP; c < 12; c++) {
    const [x, z] = spot(c), a = YAW[c]!, far = 0.265, rod = C_H - shape.h - 0.14;
    add(can(0.018, 0.018, rod), C.brass, x - Math.sin(a) * far, C_H - rod / 2, z - Math.cos(a) * far, rods, false);
  }
  // on the fourth wall: the door to the hall, coats beside it, a shelf of plants and a wide picture
  const hall = group(1.45, 0, front - 0.06, within);
  add(box(0.92, 1.72, 0.04), C.trim, 0, 0.86, 0, hall);
  add(box(0.78, 1.64, 0.03), C.wood, 0, 0.82, -0.025, hall);
  for (const [y, h] of [[1.2, 0.56], [0.42, 0.56]] as const) add(box(0.54, h, 0.015), C.case, 0, y, -0.045, hall, false);
  add(box(0.05, 0.05, 0.05, 0.02), C.brass, -0.29, 0.82, -0.07, hall);
  add(box(0.72, 0.07, 0.05), C.dark, 2.42, 1.3, front - 0.065, within);
  for (const [x, c, h] of [[2.2, C.hill, 0.6], [2.45, C.orange, 0.5], [2.68, C.rug, 0.66]] as const) add(box(0.19, h, 0.1, 0.045), c, x, 1.27 - h / 2, front - 0.1, within);
  picture(within, -0.25, 1.35, front - 0.06, 0.96, 0.62, C.sky2).rotation.y = Math.PI;
  add(box(0.9, 0.04, 0.2), C.wood, -1.8, 1.12, front - 0.13, within);
  for (const [x, size] of [[-2.1, 0.95], [-1.72, 0.7]] as const) potted(within, x, 1.14, front - 0.13, size);
  shelf(within, -1.6, 1.14, front - 0.13, 0.22, 0.24, 5);

  const hifi = group(0, 0, 0);
  // the TV on its stand
  const tvAt = -1.6, tv = group(tvAt, 0, back + 0.21, hifi);
  add(box(1.14, 0.05, 0.32), C.dark, 0, 0.345, 0, tv);
  add(box(1.14, 0.05, 0.32), C.dark, 0, 0.045, 0, tv);
  add(box(1.06, 0.26, 0.03), C.inside, 0, 0.195, -0.13, tv, false);
  for (const x of [-0.545, 0, 0.545]) add(box(0.05, 0.35, 0.32), C.dark, x, 0.195, 0, tv);
  add(box(0.3, 0.07, 0.2), C.black, -0.27, 0.105, 0.03, tv, false);
  for (let i = 0; i < 5; i++) add(box(0.05, 0.17, 0.16), BOOKS[(i * 3 + 1) % 5]!, 0.1 + i * 0.054, 0.155, 0.03, tv, false);
  add(box(0.3, 0.025, 0.16), C.black, 0, 0.383, 0.02, tv);
  add(box(0.06, 0.08, 0.04), C.black, 0, 0.42, 0, tv, false);
  add(box(0.78, 0.46, 0.04), C.black, 0, 0.67, 0, tv);
  add(box(0.71, 0.39, 0.01), C.screen, 0, 0.67, 0.022, tv, false);
  add(box(0.19, 0.035, 0.05), C.trim, -0.4, 0.39, 0.1, tv, false);

  scene.add(new AmbientLight("#fff1ea", 2.15));
  const sun = new DirectionalLight("#fff3df", 1.05);
  sun.position.set(-3, 7, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 });
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.002;
  scene.add(sun);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = BasicShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const still = new Group(); // everything that never moves
  for (const o of [...scene.children]) if (!(o as Light).isLight && ![walls, ...sides, ...props, within, speakers, hifi].includes(o as Group)) still.add(o);
  scene.add(still);
  within.remove(rods); // baked on its own: it goes with the ceiling speakers
  for (const o of [still, walls, ...sides, ...props, within, rods, tv, units[0]!, units[1]!]) bake(o);
  within.add(rods);
  within.traverse((o) => { o.castShadow = false; o.receiveShadow = false; }); // a ceiling would shade all of it
  const many = new Group(); // the ten a stereo song does not use
  many.add(...units.slice(2));
  bake(many);
  speakers.add(many);
  // what keeps its own paint: the brick of the left wall, the garden behind the door and the evening sun it lets in
  sides[0].add(brickWall(side, H - 0.04, -w / 2 + 0.002, back));
  // from inside the bricks go up to the ceiling and on to the fourth wall, row on row
  const above = brickWall(front - back, C_H - H + 0.04, -w / 2 + 0.009, back), ahead = brickWall(front - back - side, H - 0.04, -w / 2 + 0.002, back + side);
  above.position.y = (C_H + H - 0.04) / 2;
  (above.material as MeshBasicMaterial).map!.offset.y = ((H - 0.04) / 0.52) % 1;
  (ahead.material as MeshBasicMaterial).map!.offset.x = (side / 1.6) % 1;
  within.add(above, ahead);
  const out = garden({ ...door, z: back });
  walls.add(out.mesh, doorSun(door.left, door.right, back));
  let shown = { walls: true, speakers: true }, from = 0, atHead = 0, closed = false;
  const wall = () => {
    // the listener is in a whole room, whatever is shown of it from outside
    const whole = closed || atHead > 0.5;
    walls.visible = shown.walls || whole;
    within.visible = closed;
    for (const [i, s] of [-1, 1].entries()) {
      const inside = closed || s * from < w / 2 + 0.2;
      sides[i]!.visible = (shown.walls || whole) && inside;
      if (props[i]!.visible !== inside) renderer.shadowMap.needsUpdate = true; // its shadows go and come with it
      props[i]!.visible = inside;
    }
  };
  // a stereo song's two speakers come closer, and the TV goes between them; from the listener they stay where they are
  let paired = 0, shaped = 1, moved = "";
  function place(t: number): void {
    const near = paired * (1 - t), side = paired * t, key = `${near} ${side} ${side && shaped}`; // the picture's shape moves only what stands aside
    if (key === moved) return;
    moved = key; eye.now.pair = near;
    eye.update();
    for (const c of [0, 1]) { const [full, z] = spot(c), x = full + ((c ? 1 : -1) * stereoX(shape.w / 2, shape.d, shaped) - full) * side; units[c]!.position.set(x, 0, z); units[c]!.scale.setScalar(eye.size[c]!); }
    tv.position.x = tvAt * (1 - near - (stereoX(shape.w / 2, shape.d, shaped) < shape.w / 2 ? side : 0)); // to the middle also where they come in from the sides
    renderer.shadowMap.needsUpdate = true;
  }
  return {
    show(parts) { shown = parts; speakers.visible = parts.speakers; wall(); },
    look(at, t, aspect) {
      from = at.x; atHead = t; shaped = aspect;
      closed = t > 0 && at.z < front - 0.1 && at.y < C_H - 0.05 && Math.abs(at.x) < w / 2 - 0.05;
      out.fall(1 - t);
      place(t);
      wall();
    },
    pair(t) {
      many.visible = rods.visible = t < 0.5;
      paired = t;
      place(atHead);
    },
  };
}
