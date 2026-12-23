// What is seen outside the living room's glass door at sunset: a terrace with a table and chairs, a lawn, a wooden fence, shrubs, trees and a
// palm against the sky. All of it is one mesh in flat colours that gives its own light, drawn only where the eye looks through the door.
// The ground falls away behind the wall, so that from above one still looks out over it to the sky, as one does from eye height. With the
// brick of one wall and the sun on the floor, it is what the room shows that keeps its own paint.
import {
  AdditiveBlending, BoxGeometry, type BufferGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, RepeatWrapping, ShaderMaterial, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { tint } from "./kit";

/** The opening it is seen through, in the back wall at depth `z`. */
export interface Door { left: number; right: number; top: number; z: number }
/** How far the ground falls for each unit of distance from the wall, as seen from outside; from the listener's head it is level. */
const FALL = 0.55;

/** `fall(1)`: as seen from outside, `fall(0)`: from in the room. */
export function garden(door: Door): { mesh: Mesh; fall(part: number): void } {
  const parts: BufferGeometry[] = [], mid = (door.left + door.right) / 2;
  /** A thing at `u` across (from the door's middle), `y` above the ground and `far` behind the wall. `lit`: the colour of what faces up. */
  const put = (from: BufferGeometry, c: string, u: number, y: number, far: number, lit?: string): void => {
    const g = from.index ? from.toNonIndexed() : from.clone();
    from.dispose();
    for (const n of Object.keys(g.attributes)) if (n !== "position" && n !== "normal") g.deleteAttribute(n);
    g.translate(u, y, -far);
    tint(g, c);
    if (lit) { // the low sun behind catches it
      const n = g.getAttribute("normal"), col = g.getAttribute("color"), sun = tint(g.clone(), lit), t = sun.getAttribute("color");
      for (let i = 0; i < n.count; i += 3) if (n.getY(i) + n.getY(i + 1) + n.getY(i + 2) > 1.7) for (let k = i; k < i + 3; k++) col.setXYZ(k, t.getX(k), t.getY(k), t.getZ(k));
      sun.dispose();
    }
    g.deleteAttribute("normal");
    parts.push(g);
  };
  const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
  const can = (top: number, bottom: number, h: number, sides = 8) => new CylinderGeometry(top, bottom, h, sides);
  const puff = (r: number, squash = 0.8) => new IcosahedronGeometry(r, 1).scale(1, squash, 0.7);

  // the sky, in bands that rise from the hills, with streaks of cloud and the sun going down
  const bands = [[-4, "#ffd9a0"], [0.45, "#ffe9b0"], [0.62, "#ffc9a0"], [0.78, "#fda7a8"], [0.96, "#ee8fb6"], [1.18, "#cf7db8"], [1.5, "#a878b4"], [2.2, "#7c6ba6"]] as const;
  bands.forEach(([y, c], i) => { const high = (bands[i + 1]?.[0] ?? 6) - y; put(new PlaneGeometry(14, high), c, 0, y + high / 2, 3); });
  for (const [u, y, w, c] of [[-0.55, 0.86, 0.9, "#ffd3c4"], [0.45, 1.06, 1.2, "#ffc2d0"], [-0.15, 1.3, 0.8, "#f1a8c8"], [1.5, 0.82, 0.7, "#ffdcc0"], [-1.8, 1.14, 1.1, "#e9a0c6"], [2.3, 1.28, 1, "#e9a0c6"]] as const)
    for (const [du, dy, k] of [[0, 0, 1], [0.16, 0.05, 0.55], [-0.22, -0.04, 0.45]] as const) put(new PlaneGeometry(w * k, 0.045), c, u + du, y + dy, 2.98);
  put(new CylinderGeometry(0.17, 0.17, 0.01, 20).rotateX(Math.PI / 2), "#fff6c8", 0.3, 0.55, 2.95);
  for (const [u, r] of [[-2.2, 0.8], [-0.7, 0.55], [0.9, 0.65], [2.4, 0.9]] as const) put(puff(r, 0.42), "#9a78a6", u, 0.14, 2.8);

  // the ground: the terrace's boards by the door, then lawn
  for (let i = 0; i < 6; i++) put(box(9, 0.02, 0.098), i % 2 ? "#8c5c5c" : "#96635f", 0, -0.02, 0.1 + i * 0.1);
  put(box(9, 0.02, 2.4), "#46685a", 0, -0.04, 1.9);
  for (let i = 0; i < 40; i++) put(box(0.1, 0.02, 0.06), i % 2 ? "#547a60" : "#3d5c54", ((i * 37) % 41) / 10 - 2, -0.028, 0.8 + ((i * 17) % 13) / 12);

  // the fence
  for (let i = 0; i <= 50; i++) put(box(0.145, 0.46, 0.03), i % 2 ? "#543656" : "#5b3b5a", -4 + i * 0.16, 0.23, 2.05, "#e8a37c");
  for (const y of [0.14, 0.39]) put(box(8.2, 0.035, 0.02), "#724a66", 0, y, 2.025, "#f0b184");
  for (let i = 0; i <= 12; i++) put(box(0.065, 0.54, 0.065), "#44294a", -3.84 + i * 0.64, 0.27, 2.02, "#ffc98c");

  // behind the fence: trees and tall shrubs, dark against the sky, their tops gold
  const leaves = (u: number, y: number, far: number, r: number, c = "#2f5652", lit = "#8d9a5a") => put(puff(r), c, u, y, far, lit);
  for (const [u, y, r] of [[-1.15, 0.95, 0.38], [-0.78, 1.18, 0.3], [-1.4, 1.3, 0.32], [-0.98, 1.45, 0.27], [-1.7, 0.95, 0.34], [-0.62, 0.82, 0.24]] as const) leaves(u, y, 2.4, r);
  put(can(0.045, 0.07, 1.1), "#4a3350", -1.12, 0.55, 2.42);
  for (const [u, y, r] of [[-0.35, 0.46, 0.27], [0.02, 0.4, 0.2], [1.05, 0.55, 0.3], [1.38, 0.72, 0.34], [1.75, 0.5, 0.3], [2.4, 0.75, 0.4], [-2.4, 0.7, 0.42]] as const) leaves(u, y, 2.25, r, "#3a5f58", "#a5a361");
  // the palm: a leaning trunk, fronds that bend down in four lengths
  for (let i = 0; i < 7; i++) put(can(0.033 - i * 0.002, 0.038 - i * 0.002, 0.2), i % 2 ? "#57394f" : "#61405a", 0.66 + i * i * 0.0035, 0.1 + i * 0.19, 2.3);
  const u0 = 0.81, y0 = 1.38;
  for (const [turn, long] of [[0.15, 0.55], [0.75, 0.5], [1.4, 0.36], [2.2, 0.48], [2.95, 0.56], [-0.55, 0.42], [3.65, 0.44]] as const) {
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4, bend = turn > 1.57 ? turn + t * 0.9 - 0.3 : turn - t * 0.9 + 0.3;
      put(box(long / 3.6, 0.085 * (1 - t * 0.7), 0.02).rotateZ(bend), i < 2 ? "#376358" : "#2c544f", u0 + Math.cos(turn) * long * t, y0 + Math.sin(turn) * long * t - t * t * 0.14, 2.28 - i * 0.002, "#8d9a5a");
    }
  }
  put(puff(0.07, 1), "#2c544f", u0, y0, 2.27);

  // in front of the fence: low shrubs, flowers in pots
  for (const [u, r] of [[-1.55, 0.2], [-0.92, 0.14], [0.98, 0.13], [1.48, 0.2]] as const) leaves(u, r * 0.6, 1.78, r, "#35594f", "#86a067");
  for (const [u, far, bloom] of [[-0.66, 1.72, "#f2a3bd"], [0.72, 1.6, "#c9a2e8"], [1.02, 0.62, "#ffb36b"]] as const) {
    put(can(0.07, 0.05, 0.11), "#b0685c", u, 0.055, far, "#e79a6e");
    leaves(u, 0.15, far, 0.085, "#3f6a54", "#86a067");
    for (let i = 0; i < 5; i++) put(puff(0.022, 1), bloom, u + Math.cos(i * 1.3) * 0.06, 0.18 + (i % 3) * 0.025, far - 0.06);
  }

  // the table and two chairs, with a lantern and two cups
  const NEAR = 0.66, wood = "#c07862", leg = "#8a4e50", top = "#ffd29a";
  put(can(0.3, 0.3, 0.035, 14), wood, 0, 0.36, 0.95, top);
  put(can(0.035, 0.045, 0.34), leg, 0, 0.18, NEAR);
  put(box(0.34, 0.03, 0.08), leg, 0, 0.015, NEAR);
  for (const s of [-1, 1]) {
    const u = s * 0.55;
    put(box(0.26, 0.03, 0.24), wood, u, 0.22, NEAR + 0.03, top);
    for (const a of [-0.11, 0.11]) for (const b of [-0.1, 0.1]) put(box(0.03, 0.21, 0.03), leg, u + a, 0.105, NEAR + 0.03 + b);
    for (const b of [-0.1, 0.1]) put(box(0.03, 0.3, 0.03), wood, u + s * 0.115, 0.37, NEAR + 0.03 + b, top);
    for (const y of [0.4, 0.5]) put(box(0.025, 0.055, 0.23), wood, u + s * 0.118, y, NEAR + 0.03, top);
  }
  put(box(0.055, 0.08, 0.055), "#ffe9a8", 0.02, 0.42, NEAR);
  put(box(0.07, 0.015, 0.07), leg, 0.02, 0.466, NEAR);
  put(can(0.028, 0.024, 0.05), "#9fd0e0", -0.14, 0.4, NEAR - 0.07);
  put(can(0.028, 0.024, 0.05), "#f6ebd6", 0.16, 0.4, NEAR + 0.04);

  const geo = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  geo.applyMatrix4(new Matrix4().makeTranslation(mid, 0, door.z - 0.09));
  // only what is seen through the door: where the eye's line to it crosses the wall. Alpha 0: the room's lights leave it be
  // (the door's measures are uniforms, not part of the shader's text: a room of another size needs no new shader)
  const fall = { value: FALL }, wall = { value: door.z }, hole = { value: new Vector3(door.left, door.right, door.top) };
  const mesh = new Mesh(geo, new ShaderMaterial({
    vertexColors: true, uniforms: { fall, wall, hole },
    vertexShader: "uniform float fall,wall;varying vec3 c;varying vec3 p;void main(){c=color;p=(modelMatrix*vec4(position,1.)).xyz;p.y-=fall*(wall-.09-p.z);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
    fragmentShader: `uniform float wall;uniform vec3 hole;varying vec3 c;varying vec3 p;void main(){float t=(wall-cameraPosition.z)/(p.z-cameraPosition.z);vec2 h=mix(cameraPosition,p,t).xy;
      if(h.x<hole.x||h.x>hole.y||h.y<0.||h.y>hole.z)discard;gl_FragColor=vec4(c,0.);}`,
  }));
  mesh.frustumCulled = false;
  return { mesh, fall: (part) => { fall.value = FALL * part; } };
}

/** The evening sun on the floor inside the door: a patch of warm light that fades as it goes. */
export function doorSun(left: number, right: number, z: number): Mesh {
  const g = new PlaneGeometry(1, 1), far = 1.15;
  g.setAttribute("position", new Float32BufferAttribute([left, 0.012, z, right, 0.012, z, left + 0.25, 0.012, z + far, right + 0.55, 0.012, z + far], 3));
  g.setAttribute("color", new Float32BufferAttribute([0.24, 0.12, 0.08, 0.24, 0.12, 0.08, 0, 0, 0, 0, 0, 0], 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return new Mesh(g, new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false }));
}

/** Brick for the inside of a side wall at `x`, from the back wall forward: a small canvas, repeated. */
export function brickWall(long: number, high: number, x: number, back: number): Mesh {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = 64; canvas.height = 32;
  g.fillStyle = "#bfa193"; g.fillRect(0, 0, 64, 32);
  const tones = ["#aa7264", "#b47b6a", "#a86e62", "#b98372", "#ad7666"];
  for (let row = 0; row < 4; row++) for (let i = -1; i < 4; i++) {
    g.fillStyle = tones[(row * 3 + ((i + 4) % 4) * 2) % 5]!; // the piece over the edge is the same brick as the first
    g.fillRect(i * 16 + (row % 2) * 8 + 1, row * 8 + 1, 15, 7);
  }
  const map = new CanvasTexture(canvas);
  map.magFilter = map.minFilter = NearestFilter;
  map.generateMipmaps = false;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(long / 1.6, high / 0.52);
  const mesh = new Mesh(new PlaneGeometry(long, high).rotateY(Math.PI / 2), new MeshBasicMaterial({ map }));
  mesh.position.set(x, high / 2, back + long / 2);
  return mesh;
}
