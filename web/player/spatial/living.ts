// The Living room: the same room, bars and diamonds as the Studio (scene.ts) over a furnished room in pixels, seen through its missing
// fourth wall. It is evening: a lamp is on, and the speakers light what stands around them. The furniture carries no data and stands clear
// of the speakers' bars. scene.ts draws it into a small picture when the eye moves, and shows that in whole pixels.
import {
  AmbientLight, BackSide, BasicShadowMap, BoxGeometry, type BufferGeometry, Color, CylinderGeometry, DataTexture, DirectionalLight, Group, type Light, type Material, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter,
  type Object3D, RedFormat, type Scene, ShaderMaterial, SphereGeometry, type WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LFE } from "../../../shared/spatial/levels";
import { BODY, Eye, type Shape, TOP } from "./layout";
import type { Furniture, Look } from "./scene";

const C = {
  wall: "#e3dcd3", trim: "#f5f0e8", slab: "#8a5d49", sofa: "#c4776f", seat: "#d68d83", cushion: "#edc069", orange: "#de7d47", sky: "#7f86b8", sky2: "#e0a183",
  wood: "#c8965c", dark: "#96613f", pale: "#dcc6a6", inside: "#80553a", shade: "#ffe9b8", brass: "#a9805a", pot: "#b86e50", leaf: "#6f9a5b", leaf2: "#8db36a", black: "#3a3642", screen: "#55526a", cone: "#a39cab", case: "#c08d5c",
};
const PLANKS = ["#c39a74", "#bd936d", "#c9a17b", "#c0966f"], BOOKS = ["#4d6f9c", "#d8c9a8", "#b75f5b", "#6f9a5b", "#5d4a78"];

export const LIVING: Look = {
  bg: "#1d1e26", dim: "#b9a99c", object: "#fff6e6", name: "#fff6e6", ink: "#2c1c24",
  colors: ["#cf6042", "#eba84f", "#f6ebd6", "#86bbe6", "#4f7fd6"],
  furnish,
};

/** Fills the scene. `texel`: the size of a pixel in room units. */
function furnish(scene: Scene, renderer: WebGLRenderer, texel: { value: number }, shape: Shape): Furniture {
  const eye = new Eye();
  eye.shape = shape;
  eye.update();
  const spot = (c: number) => [eye.at[c * 3]!, eye.at[c * 3 + 2]!] as const;
  const steps = new DataTexture(new Uint8Array([0, 0, 150, 255]), 4, 1, RedFormat); // three tones: shadow, side, light
  steps.minFilter = steps.magFilter = NearestFilter;
  steps.needsUpdate = true;
  const paint = new Map<string, MeshToonMaterial>(), rims = new Map<string, ShaderMaterial>();
  const mat = (c: string) => paint.get(c) ?? paint.set(c, new MeshToonMaterial({ color: new Color(c), gradientMap: steps })).get(c)!;
  /** One pixel of a darker shade of the thing's own colour around it: the thing itself, that much larger and seen from inside. */
  const rim = (c: string) => {
    const known = rims.get(c);
    if (known) return known;
    const { r, g, b } = new Color(c).multiplyScalar(0.42).lerp(new Color("#3b2630"), 0.35);
    const m = new ShaderMaterial({
      side: BackSide, uniforms: { texel },
      vertexShader: "uniform float texel;void main(){vec3 n=normalize(normalMatrix*normal);vec4 v=modelViewMatrix*vec4(position,1.);v.xy+=n.xy*texel;gl_Position=projectionMatrix*v;}",
      fragmentShader: `void main(){gl_FragColor=vec4(${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)},1.);}`,
    });
    rims.set(c, m);
    return m;
  };
  const hull = (geo: BufferGeometry) => {
    let h = geo.clone();
    h.deleteAttribute("uv"); h.deleteAttribute("normal"); h = mergeVertices(h, 1e-4); h.computeVertexNormals();
    return h;
  };
  const add = (geo: BufferGeometry, c: string, x: number, y: number, z: number, to: Object3D = scene, line = true): Mesh => {
    const m = new Mesh(geo, mat(c));
    m.position.set(x, y, z);
    m.castShadow = to !== scene;
    m.receiveShadow = true;
    if (line) m.add(new Mesh(hull(geo), rim(c)));
    to.add(m);
    return m;
  };
  const box = (w: number, h: number, d: number, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 3, r) : new BoxGeometry(w, h, d));
  const can = (top: number, bottom: number, h: number) => new CylinderGeometry(top, bottom, h, 24);
  const group = (x: number, y: number, z: number, to: Object3D = scene) => { const o = new Group(); o.position.set(x, y, z); to.add(o); return o; };

  // the floor, plank by plank, and three walls; the fourth is where we look in
  const H = shape.h + 0.1, w = shape.w + 0.15, back = -shape.d / 2 - 0.14, near = shape.d / 2 + 0.36, d = near - back, rows = 14, deep = d / rows, side = shape.d / 2 - back;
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
  const plain = (geo: BufferGeometry, c: string, x: number, y: number, z: number, to: Object3D = walls) => { const m = new Mesh(geo, new MeshBasicMaterial({ color: new Color(c) })); m.position.set(x, y, z); to.add(m); };
  add(box(w + 0.16, H, 0.08), C.wall, 0, H / 2 - 0.02, back - 0.04, walls, false);
  add(box(w, 0.09, 0.03), C.trim, 0, 0.045, back + 0.015, walls, false);
  for (const s of [-1, 1]) {
    const to = sides[s < 0 ? 0 : 1];
    plain(box(0.08, H, side), s < 0 ? "#c9b5a7" : "#d6c4b6", s * (w / 2 + 0.04), H / 2 - 0.02, back + side / 2, to);
    plain(box(0.08, 0.02, side + 0.08), C.trim, s * (w / 2 + 0.04), H - 0.015, back + side / 2 - 0.04, to);
    add(box(0.03, 0.09, side), C.trim, s * (w / 2 - 0.015), 0.045, back + side / 2, to, false);
  }

  // the window
  const pane = group(0, 1.4, back + 0.02, walls);
  plain(box(w + 0.16, 0.02, 0.08), C.trim, 0, H - 0.015, back - 0.04);
  add(box(1.1, 0.62, 0.05), C.trim, 0, 0, 0, pane, false);
  for (const s of [-1, 1]) { add(box(0.47, 0.5, 0.02), C.sky, s * 0.255, 0, 0.025, pane, false); add(box(0.47, 0.14, 0.02), C.sky2, s * 0.255, -0.18, 0.03, pane, false); }
  add(box(1.2, 0.05, 0.12), C.trim, 0, -0.33, 0.04, pane);

  // a loudspeaker under each speaker's bars, aimed at the sofa: the front ones on cabinets, the others on stands, the ceiling ones on a mount
  const speakers = group(0, 0, 0), units: Group[] = [], SOFA = { y: 0.5, z: 0.45 };
  const cone = (to: Object3D, r: number, x: number, y: number, z: number) => { for (const [k, c, out] of [[1, C.cone, 0.012], [0.42, C.black, 0.02]] as const) add(new CylinderGeometry(r * k, r * k, 0.012, 20).rotateX(Math.PI / 2), c, x, y, z + out, to, false); };
  BODY.forEach((_, c) => {
    const [x, z] = spot(c), top = c >= TOP, front = c <= LFE, sub = c === LFE, centre = c === 2;
    const at = group(x, 0, front ? z + 0.04 : z - 0.1, speakers), yaw = Math.atan2(-x, SOFA.z - z);
    const foot = (top ? shape.h : 0) + BODY[c]!.foot, bh = BODY[c]!.h;
    units.push(at);
    if (top) {
      add(can(0.02, 0.02, 0.14), C.brass, 0, foot + bh + 0.06, 0, at);
      add(can(0.055, 0.055, 0.025), C.brass, 0, foot + bh + 0.13, 0, at);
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
      add(box(0.32, 0.035, 0.3), C.dark, 0, 0.018, 0, stand);
      for (const q of [-1, 1]) add(box(0.045, foot - 0.05, 0.06), C.wood, q * 0.07, foot / 2, 0, stand);
      add(box(0.27, 0.03, 0.25), C.dark, 0, foot - 0.015, 0, stand);
    }
    const [bw, bd] = sub ? [0.42, 0.34] : centre ? [0.52, 0.2] : top ? [0.28, 0.2] : [0.27, 0.23];
    const body = group(0, foot + bh / 2, 0, at);
    body.rotation.order = "YXZ";
    body.rotation.y = sub ? 0 : yaw;
    if (top) body.rotation.x = 0.4;
    add(box(bw, bh, bd, 0.015), C.case, 0, 0, 0, body);
    add(box(bw - 0.05, bh - 0.05, 0.012), C.black, 0, 0, bd / 2 + 0.003, body, false);
    if (!front) add(box(bw * 0.45, bh * 0.3, 0.012), C.black, 0, -bh * 0.18, -bd / 2 - 0.004, body, false); // the sockets
    const face = bd / 2 + 0.006;
    if (sub) cone(body, 0.15, 0, 0, face);
    else if (centre) { for (const q of [-0.16, 0.16]) cone(body, 0.065, q, 0, face); cone(body, 0.03, 0, 0, face); }
    else if (top) cone(body, 0.085, 0, 0, face);
    else { cone(body, 0.085, 0, -0.075, face); cone(body, 0.042, 0, 0.105, face); }
    if (top) at.traverse((o) => { o.castShadow = false; });
  });

  // the sofa, its back to us, with cushions and a blanket over it
  const sofa = group(0, 0, 0.55);
  add(box(1.56, 0.2, 0.62, 0.05), C.sofa, 0, 0.15, 0, sofa);
  for (const s of [-1, 1]) {
    add(box(0.68, 0.13, 0.5, 0.05), C.seat, s * 0.34, 0.27, -0.06, sofa);
    add(box(0.19, 0.36, 0.66, 0.06), C.sofa, s * 0.78, 0.22, 0, sofa);
    add(box(0.73, 0.46, 0.18, 0.06), C.sofa, s * 0.365, 0.33, 0.26, sofa);
    add(box(0.27, 0.27, 0.12, 0.045), s < 0 ? C.cushion : C.orange, s * 0.5, 0.43, 0.05, sofa).rotation.set(-0.25, s * -0.2, s * 0.12);
  }
  add(box(0.36, 0.42, 0.215, 0.03), C.orange, -0.36, 0.37, 0.262, sofa);
  for (const y of [0.24, 0.34, 0.44]) add(box(0.36, 0.03, 0.01), C.cushion, -0.36, y, 0.372, sofa, false);

  // the coffee table with two bowls
  const table = group(0, 0, -0.4);
  add(box(0.86, 0.05, 0.42), C.pale, 0, 0.25, 0, table);
  add(box(0.74, 0.03, 0.32), C.pale, 0, 0.09, 0, table);
  for (const x of [-0.38, 0.38]) for (const z of [-0.17, 0.17]) add(box(0.05, 0.23, 0.05), C.pale, x, 0.115, z, table);
  add(can(0.06, 0.035, 0.04), C.leaf2, -0.16, 0.295, 0.04, table);
  add(can(0.055, 0.03, 0.04), C.orange, 0.12, 0.295, -0.04, table);

  // a small table with the lamp, and a plant on the other side
  const stand = group(1.14, 0, 0.55);
  add(box(0.34, 0.04, 0.34), C.dark, 0, 0.32, 0, stand);
  add(box(0.28, 0.03, 0.28), C.dark, 0, 0.1, 0, stand);
  for (const x of [-0.14, 0.14]) for (const z of [-0.14, 0.14]) add(box(0.04, 0.3, 0.04), C.dark, x, 0.15, z, stand);
  add(can(0.06, 0.075, 0.03), C.brass, 0, 0.355, 0, stand);
  add(can(0.014, 0.014, 0.13), C.brass, 0, 0.43, 0, stand);
  const shade = new Mesh(can(0.085, 0.14, 0.17), new MeshBasicMaterial({ color: new Color(C.shade) }));
  shade.position.set(0, 0.57, 0);
  shade.add(new Mesh(hull(shade.geometry), rim(C.brass)));
  stand.add(shade);
  const plant = group(-1.2, 0, 0.62), leaf = new SphereGeometry(0.075, 14, 10).scale(1, 2.4, 0.35).translate(0, 0.19, 0);
  add(can(0.13, 0.1, 0.2), C.pot, 0, 0.1, 0, plant);
  for (let i = 0; i < 9; i++) {
    const l = add(leaf, i % 2 ? C.leaf : C.leaf2, 0, 0.16, 0, plant);
    l.rotation.y = i * 2.4 + 0.4;
    l.rotateX(0.18 + (i % 3) * 0.26);
  }

  const hifi = group(0, 0, 0);
  // a bookshelf
  const books = group(-1.62, 0, back + 0.17, hifi);
  add(box(0.86, 1.02, 0.03), C.inside, 0, 0.53, -0.12, books);
  for (const x of [-0.42, 0.42]) add(box(0.05, 1.06, 0.28), C.wood, x, 0.53, 0, books);
  for (const y of [0.05, 0.38, 0.71, 1.04]) add(box(0.86, 0.045, 0.28), C.wood, 0, y, 0, books);
  for (let row = 0; row < 3; row++) for (let i = 0; i < (row === 1 ? 8 : 12); i++) { const h = 0.19 + ((i * 3 + row) % 4) * 0.018; add(box(0.052, h, 0.16), BOOKS[(i * 2 + row * 3 + (i >> 2)) % 5]!, -0.355 + i * 0.058, 0.075 + row * 0.33 + h / 2, 0.02, books, false); }
  add(can(0.05, 0.035, 0.1), C.pot, 0.2, 0.455, 0.02, books);
  add(new SphereGeometry(0.065, 12, 9), C.leaf, 0.2, 0.55, 0.02, books);

  // the TV on its stand
  const tv = group(1.4, 0, back + 0.21, hifi);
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
  for (const o of [...scene.children]) if (!(o as Light).isLight && ![walls, ...sides, speakers, hifi].includes(o as Group)) still.add(o);
  scene.add(still);
  for (const o of [still, walls, ...sides, books, tv, units[0]!, units[1]!]) bake(o);
  const many = new Group(); // the ten a stereo song does not use
  many.add(...units.slice(2));
  bake(many);
  speakers.add(many);
  let shown = { walls: true, speakers: true }, from = 0;
  const wall = () => { walls.visible = shown.walls; sides[0].visible = shown.walls && from > -w / 2 - 0.2; sides[1].visible = shown.walls && from < w / 2 + 0.2; };
  return {
    show(parts) { shown = parts; speakers.visible = parts.speakers; wall(); },
    look(at) { from = at.x; wall(); },
    // the TV goes between the two, the books make room
    pair(t) {
      many.visible = t < 0.5;
      eye.now.pair = t;
      eye.update();
      for (const c of [0, 1]) { const [x, z] = spot(c); units[c]!.position.set(x, 0, z + 0.04); units[c]!.scale.setScalar(eye.size[c]!); }
      tv.position.x = 1.4 * (1 - t);
      books.position.x = -1.62 - 0.62 * t;
    },
  };
}

/** Joins everything in a group that has the same paint, so that a room of some hundred things is drawn in a few calls. */
function bake(g: Object3D): void {
  g.updateMatrixWorld(true);
  const back = g.matrixWorld.clone().invert(), sets = new Map<string, { of: Mesh; geos: BufferGeometry[] }>();
  g.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const n of Object.keys(geo.attributes)) if (n !== "position" && n !== "normal") geo.deleteAttribute(n);
    geo.applyMatrix4(m.matrixWorld).applyMatrix4(back);
    const key = `${(m.material as Material).uuid} ${m.castShadow}`, set = sets.get(key);
    if (set) set.geos.push(geo); else sets.set(key, { of: m, geos: [geo] });
  });
  g.traverse((o) => (o as Mesh).geometry?.dispose());
  g.clear();
  for (const { of, geos } of sets.values()) {
    const m = new Mesh(mergeGeometries(geos)!, of.material);
    m.castShadow = of.castShadow; m.receiveShadow = of.receiveShadow;
    g.add(m);
    for (const x of geos) x.dispose();
  }
}
