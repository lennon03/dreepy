// What a furnished room is built with: things in flat tones with a dark rim one pixel wide, their colour kept with each mesh and painted onto
// its corners when the meshes are joined. So a room of some hundred things is a handful of draw calls, however many colours it has.
import {
  BackSide, BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, DataTexture, Group, type Material, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, type Object3D, RedFormat, ShaderMaterial,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** `texel`: the size of a pixel in room units (`inside` 1: at each unit of distance). Things added to `scene` itself cast no shadow. */
export function kit(scene: Object3D, texel: { value: number }, inside: { value: number }) {
  const steps = new DataTexture(new Uint8Array([0, 0, 150, 255]), 4, 1, RedFormat); // three tones: shadow, side, light
  steps.minFilter = steps.magFilter = NearestFilter;
  steps.needsUpdate = true;
  const paint = new MeshToonMaterial({ vertexColors: true, gradientMap: steps });
  /** What gives its own light, or takes none. */
  const bare = new MeshBasicMaterial({ vertexColors: true });
  /** One pixel of a darker shade of the thing's own colour around it: the thing itself, that much larger and seen from inside. */
  const rim = new ShaderMaterial({
    side: BackSide, vertexColors: true, uniforms: { texel, inside },
    vertexShader: "uniform float texel,inside;varying vec3 c;void main(){c=mix(color*.42,vec3(.231,.149,.188),.35);vec3 n=normalize(normalMatrix*normal);vec4 v=modelViewMatrix*vec4(position,1.);v.xy+=n.xy*texel*mix(1.,-v.z/11.,inside);gl_Position=projectionMatrix*v;}",
    fragmentShader: "varying vec3 c;void main(){gl_FragColor=vec4(c,1.);}",
  });
  const hull = (geo: BufferGeometry) => {
    let h = geo.clone();
    h.deleteAttribute("uv"); h.deleteAttribute("normal"); h = mergeVertices(h, 1e-4); h.computeVertexNormals();
    return h;
  };
  const make = (geo: BufferGeometry, material: Material, c: string, x: number, y: number, z: number, to: Object3D): Mesh => {
    const m = new Mesh(geo, material);
    m.userData.color = c;
    m.position.set(x, y, z);
    to.add(m);
    return m;
  };
  /** A thing in the light, outlined unless `line` is false. */
  const add = (geo: BufferGeometry, c: string, x: number, y: number, z: number, to: Object3D = scene, line = true): Mesh => {
    const m = make(geo, paint, c, x, y, z, to);
    m.castShadow = to !== scene;
    m.receiveShadow = true;
    if (line) make(hull(geo), rim, c, 0, 0, 0, m);
    return m;
  };
  /** A thing in one flat colour. */
  const flat = (geo: BufferGeometry, c: string, x: number, y: number, z: number, to: Object3D = scene): Mesh => make(geo, bare, c, x, y, z, to);
  const group = (x: number, y: number, z: number, to: Object3D = scene): Group => { const o = new Group(); o.position.set(x, y, z); to.add(o); return o; };
  const box = (w: number, h: number, d: number, r = 0): BufferGeometry => (r ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d));
  const can = (top: number, bottom: number, h: number): BufferGeometry => new CylinderGeometry(top, bottom, h, 14);
  return { add, flat, group, box, can };
}

/** Paints every corner of a geometry one colour. */
export function tint(geo: BufferGeometry, c: string): BufferGeometry {
  const { r, g, b } = new Color(c), n = geo.getAttribute("position").count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([r, g, b], i * 3);
  return geo.setAttribute("color", new BufferAttribute(a, 3));
}

/** Joins everything in a group that is drawn the same way. */
export function bake(g: Object3D): void {
  g.updateMatrixWorld(true);
  const back = g.matrixWorld.clone().invert(), sets = new Map<string, { of: Mesh; geos: BufferGeometry[] }>();
  g.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const n of Object.keys(geo.attributes)) if (n !== "position" && n !== "normal") geo.deleteAttribute(n);
    tint(geo, m.userData.color as string).applyMatrix4(m.matrixWorld).applyMatrix4(back);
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
