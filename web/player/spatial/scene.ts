// The three.js room of the Spatial audio view. Loaded with import() when the view opens, so three is in no other chunk.
// What moves is instanced, there are no lights and no post-processing: the glow is soft quads.
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, ColorManagement, ConeGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  InstancedBufferAttribute, InstancedBufferGeometry, LinearSRGBColorSpace, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PerspectiveCamera,
  Scene, ShaderMaterial, SphereGeometry, WebGLRenderer, type BufferAttribute, type Material, type Object3D,
} from "three";
import { NB, NCH } from "../../../shared/spatial/levels";
import { BAND_COLORS } from "./colors";
import { type Display, TRAIL } from "./display";
import { barsOf, DISTANCE, EYE, LABEL, METER, NAMES, ROOM, SPEAKERS, TARGET, TOP, view } from "./layout";
import { SLOTS } from "./timeline";

ColorManagement.enabled = false; // colours are the page's, mixed as the page mixes them

const BG = "#121213", EDGE = "#46464e", GRID = "#303035", DIM = "#8f8f9b", OBJECT = "#f1f2f4", HEAD = "#686871";
const NEAR = 1, FAR = 40;
const vec = (c: string) => { const { r, g, b } = new Color(c); return `vec3(${r.toFixed(4)},${g.toFixed(4)},${b.toFixed(4)})`; };
/** Puts a flat thing at a place in the room, facing the camera, with one size wherever it stands. `o`: its offset in room units. */
const STAND = `vec4 stand(vec3 at,vec2 o){vec4 v=viewMatrix*vec4(at,1.);v.xy+=o*(-v.z/${DISTANCE.toFixed(1)});return projectionMatrix*v;}`;

class Lines {
  private pos: number[] = [];
  private col: number[] = [];
  add(a: readonly number[], b: readonly number[], color: string, k: number): void {
    const c = new Color(color);
    this.pos.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!);
    this.col.push(c.r, c.g, c.b, k, c.r, c.g, c.b, k);
  }
  build(): LineSegments {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 4));
    return new LineSegments(g, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  }
}
function room(): LineSegments {
  const l = new Lines(), { w, d, h } = ROOM, at = (x: number, y: number, z: number) => [(x * w) / 2, y * h, (z * d) / 2];
  for (let i = 1; i < 8; i++) {
    const a = i / 4 - 1;
    l.add(at(a, 0, -1), at(a, 0, 1), GRID, 0.6);
    l.add(at(-1, 0, a), at(1, 0, a), GRID, 0.6);
  }
  for (const y of [0, 1]) for (const s of [-1, 1]) { l.add(at(-1, y, s), at(1, y, s), EDGE, 0.8); l.add(at(s, y, -1), at(s, y, 1), EDGE, 0.8); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) l.add(at(x, 0, z), at(x, 1, z), EDGE, 0.8);
  for (let c = TOP; c < NCH; c++) { const [x, y, z] = SPEAKERS[c]!; l.add([x, y, z], [x, 0, z], EDGE, 0.45); }
  return l.build();
}

const quad = (n: number): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.instanceCount = n;
  return g;
};
const fixed = (g: InstancedBufferGeometry, name: string, values: number[], size: number): void => { g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), size)); };

/** Names, drawn once at the screen's sharpness and kept at one size on it. */
const CELL = { w: 40, h: 18 };
function nameTexture(dpr: number): CanvasTexture {
  const c = document.createElement("canvas"), k = Math.max(1, Math.min(3, dpr));
  c.width = CELL.w * 4 * k; c.height = CELL.h * 3 * k;
  const g = c.getContext("2d")!;
  g.scale(k, k);
  g.font = '600 11px "Inter", sans-serif';
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
  NAMES.forEach((n, i) => g.fillText(n, (i % 4) * CELL.w + CELL.w / 2, Math.floor(i / 4) * CELL.h + CELL.h / 2 + 0.5));
  const t = new CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = t.magFilter;
  return t;
}

const HOPS = 12; // pieces of a jump's streak
export class Room {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera();
  private moved: BufferAttribute[] = [];
  private px = { value: 0.01 }; // room units per pixel of a name
  private colors = BAND_COLORS.map((c) => new Color(c));
  private pools: Float32Array; private bars: Float32Array; private names: Float32Array; private spots: Float32Array; private glows: Float32Array; private tints: Float32Array; private streak = new Float32Array((HOPS + 1) * 3);
  private rings: Float32Array; private wides: Float32Array; private poles: Float32Array; private trails: Float32Array; private trailNext: Float32Array; private trailMesh: Mesh;

  constructor(canvas: HTMLCanvasElement, dpr: number) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(BG, 1);
    this.camera.position.set(...EYE);
    this.camera.lookAt(...TARGET);
    this.put(room(), 1);

    // the light under each speaker: on the floor, or at the ceiling for those up there
    const pool = quad(NCH);
    fixed(pool, "spot", SPEAKERS.flatMap(([x, y, z]) => [x, y + 0.004, z]), 3);
    this.pools = this.live(pool, "tint", NCH, 4);
    this.put(new Mesh(pool, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: `attribute vec3 spot;attribute vec4 tint;varying vec2 q;varying vec4 c;void main(){q=position.xy;c=tint;float up=step(.1,spot.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(spot+vec3(q.x,0.,q.y)*mix(.5+1.*tint.a,.3+.7*tint.a,up),1.);}`,
      fragmentShader: "varying vec2 q;varying vec4 c;void main(){float d=max(0.,1.-length(q));gl_FragColor=vec4(c.rgb*c.a*d*d*.66,1.);}",
    })), 0);

    const spot: number[] = [], tint: number[] = [];
    SPEAKERS.forEach((p, c) => { for (let b = 0, n = barsOf(c); b < n; b++) { spot.push(...p, (b - (n - 1) / 2) * METER.step); tint.push(...this.colors[b]!.toArray()); } });
    const count = spot.length / 4, bar = quad(count);
    fixed(bar, "spot", spot, 4);
    fixed(bar, "tint", tint, 3);
    this.bars = this.live(bar, "value", count, 2);
    this.put(new Mesh(bar, new ShaderMaterial({ // never shorter than the thin grey foot that marks its place
      transparent: true,
      vertexShader: `${STAND}attribute vec4 spot;attribute vec3 tint;attribute vec2 value;varying vec4 c;varying float h;void main(){
        float len=max(.012,value.x*${METER.h.toFixed(3)});h=position.y*.5+.5;c=vec4(mix(${vec(EDGE)},tint,smoothstep(.0,.03,value.x)),value.y);
        gl_Position=stand(spot.xyz,vec2(spot.w+position.x*${(METER.bar / 2).toFixed(4)},h*len));}`,
      fragmentShader: "varying vec4 c;varying float h;void main(){gl_FragColor=vec4(c.rgb*(.82+.22*h),c.a);}",
    })), 4);

    const name = quad(NCH);
    fixed(name, "spot", SPEAKERS.flat(), 3);
    fixed(name, "cell", NAMES.flatMap((_, c) => [c % 4, Math.floor(c / 4)]), 2);
    this.names = this.live(name, "value", NCH, 1);
    this.put(new Mesh(name, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { map: { value: nameTexture(dpr) }, px: this.px },
      vertexShader: `${STAND}attribute vec3 spot;attribute vec2 cell;attribute float value;uniform float px;varying vec2 u;varying float a;void main(){a=value;
        u=vec2((cell.x+position.x*.5+.5)/4.,1.-(cell.y+.5-position.y*.5)/3.);
        gl_Position=stand(spot,vec2(position.x*${(CELL.w / 2).toFixed(1)}*px,min(${LABEL.y.toFixed(3)},-11.*px)+position.y*${(CELL.h / 2).toFixed(1)}*px));}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a;void main(){gl_FragColor=vec4(${vec(DIM)},texture2D(map,u).a*a);}`,
    })), 7);

    // the listener
    const skull = new Mesh(new SphereGeometry(0.13, 24, 16), new MeshBasicMaterial({ color: HEAD })), nose = new Mesh(new ConeGeometry(0.035, 0.09, 12), new MeshBasicMaterial({ color: HEAD }));
    skull.scale.set(0.85, 1.1, 1);
    skull.position.y = nose.position.y = 0.15;
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -0.15;
    this.put(skull, 2);
    this.put(nose, 2);

    // objects: a ring on the floor, a line up, a trail, a diamond
    const ring = quad(SLOTS);
    this.rings = this.live(ring, "spot", SLOTS, 4);
    this.wides = this.live(ring, "wide", SLOTS, 1); // its radius: a mark, or the size the file gives the object
    this.put(new Mesh(ring, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      vertexShader: "attribute vec4 spot;attribute float wide;varying vec2 q;varying float a,r;void main(){q=position.xy;a=spot.w;r=wide;gl_Position=projectionMatrix*viewMatrix*vec4(spot.x+q.x*r,.006,spot.z+q.y*r,1.);}",
      fragmentShader: `varying vec2 q;varying float a,r;void main(){float d=length(q),w=fwidth(d),i=1.-.023/r;float k=smoothstep(1.,1.-w*1.5,d)*smoothstep(i-w,i+w*.5,d);gl_FragColor=vec4(${vec(DIM)},a*k*.9);}`,
    })), 3);
    const pole = new BufferGeometry(), shade = new Color(DIM);
    pole.setAttribute("position", new Float32BufferAttribute(new Float32Array(SLOTS * 6), 3).setUsage(DynamicDrawUsage));
    pole.setAttribute("color", new Float32BufferAttribute(Array.from({ length: SLOTS * 2 }, () => [shade.r, shade.g, shade.b, 0.45]).flat(), 4));
    this.poles = pole.getAttribute("position").array as Float32Array;
    this.moved.push(pole.getAttribute("position") as BufferAttribute);
    this.put(new LineSegments(pole, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })), 3);
    const trail = new BufferGeometry();
    trail.setAttribute("position", new Float32BufferAttribute(new Float32Array(SLOTS * (TRAIL - 1 + HOPS) * 6 * 3), 3).setUsage(DynamicDrawUsage));
    trail.setAttribute("next", new Float32BufferAttribute(new Float32Array(SLOTS * (TRAIL - 1 + HOPS) * 6 * 4), 4).setUsage(DynamicDrawUsage));
    this.trails = trail.getAttribute("position").array as Float32Array;
    this.trailNext = trail.getAttribute("next").array as Float32Array;
    this.moved.push(trail.getAttribute("position") as BufferAttribute, trail.getAttribute("next") as BufferAttribute);
    this.trailMesh = new Mesh(trail, new ShaderMaterial({ // a ribbon: each corner is pushed to its side of the line towards the next point
      transparent: true, depthWrite: false, side: DoubleSide,
      vertexShader: `attribute vec4 next;varying float a;void main(){a=abs(next.w);vec4 p=viewMatrix*vec4(position,1.),n=viewMatrix*vec4(next.xyz,1.);vec2 d=n.xy-p.xy;
        p.xy+=vec2(-d.y,d.x)/max(length(d),1e-5)*sign(next.w)*(.004+.012*a);gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying float a;void main(){gl_FragColor=vec4(${vec(OBJECT)},a*.6);}`,
    }));
    this.put(this.trailMesh, 5);
    const gem = quad(SLOTS);
    this.spots = this.live(gem, "spot", SLOTS, 4);
    this.glows = this.live(gem, "glow", SLOTS, 2); // how loud it is, how much it moves
    this.tints = this.live(gem, "tint", SLOTS, 3); // the colour of its loudest band
    this.put(new Mesh(gem, new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `${STAND}attribute vec4 spot;attribute vec2 glow;attribute vec3 tint;varying vec2 q;varying float a;varying vec2 g;varying vec3 c;void main(){q=position.xy*.24;a=spot.w;g=glow;c=tint;gl_Position=stand(spot.xyz,q);}`,
      fragmentShader: `varying vec2 q;varying float a;varying vec2 g;varying vec3 c;void main(){float d=abs(q.x)+abs(q.y),w=fwidth(d),s=.02+.076*pow(g.x,1.6),core=smoothstep(s+w*.5,s-w*.5,d)*(.45+.55*smoothstep(0.,.35,g.x));
        float halo=pow(max(0.,1.-length(q)/.24),2.)*min(.6,.4*g.x*g.x+.35*g.y);vec3 k=mix(${vec(DIM)},c,smoothstep(.0,.15,g.x))*(q.y<0.?.82:1.12);gl_FragColor=vec4(k,a*max(core,halo));}`,
    })), 6);
  }

  private live(g: InstancedBufferGeometry, name: string, n: number, size: number): Float32Array {
    const a = new InstancedBufferAttribute(new Float32Array(n * size), size);
    a.setUsage(DynamicDrawUsage);
    g.setAttribute(name, a);
    this.moved.push(a);
    return a.array as Float32Array;
  }
  private put(o: Object3D, order: number): void {
    o.renderOrder = order;
    o.frustumCulled = false;
    this.scene.add(o);
  }

  /** Fits the room into a picture of this size (css pixels). */
  resize(w: number, h: number, dpr: number): void {
    this.renderer.setPixelRatio(Math.min(2, dpr));
    this.renderer.setSize(w, h, false);
    const { k, x, y } = view(w, h), n = NEAR / DISTANCE;
    const p = this.camera.projectionMatrix.makePerspective((x - (w * k) / 2) * n, (x + (w * k) / 2) * n, (y + (h * k) / 2) * n, (y - (h * k) / 2) * n, NEAR, FAR);
    this.camera.projectionMatrixInverse.copy(p).invert();
    this.px.value = k * Math.min(1, Math.max(0.8, 1 / k / 75)); // names are a little smaller in a small picture
  }

  draw(d: Display): void {
    const { pools, bars, names, spots, rings, poles } = this;
    for (let c = 0, n = 0; c < NCH; c++) {
      const lit = d.lit[c]!, alive = d.alive[c]! * lit, level = d.level[c]!, at = c * 4;
      let r = 0, g = 0, b = 0, sum = 1e-6;
      for (let i = 0, k = barsOf(c); i < k; i++, n++) {
        const v = d.bars[c * NB + i]!, w = d.tone[c * NB + i]!, col = this.colors[i]!;
        bars[n * 2] = v; bars[n * 2 + 1] = alive;
        r += col.r * w; g += col.g * w; b += col.b * w; sum += w;
      }
      pools[at] = r / sum; pools[at + 1] = g / sum; pools[at + 2] = b / sum; pools[at + 3] = level * level * lit;
      names[c] = alive;
    }
    for (let s = 0; s < SLOTS; s++) {
      const x = d.place[s * 3]!, y = d.place[s * 3 + 1]! + 0.05, z = d.place[s * 3 + 2]!, a = d.shown[s]! * d.objectLit[s]!, i = s * 4, p = s * 6;
      spots[i] = rings[i] = x; spots[i + 1] = y; spots[i + 2] = rings[i + 2] = z; spots[i + 3] = rings[i + 3] = a;
      this.glows[s * 2] = d.loud[s]!; this.glows[s * 2 + 1] = d.moving[s]!;
      for (let q = 0; q < 3; q++) this.tints[s * 3 + q] = 0;
      for (let b = 0; b < NB; b++) { const t = d.objectTone[s * NB + b]!, col = this.colors[b]!; this.tints[s * 3]! += col.r * t; this.tints[s * 3 + 1]! += col.g * t; this.tints[s * 3 + 2]! += col.b * t; }
      this.wides[s] = Math.max(0.06, (d.extent[s]! * ROOM.w * 0.8) / 2);
      poles[p] = poles[p + 3] = x; poles[p + 1] = 0; poles[p + 4] = d.shown[s]! > 0.5 ? y : 0; poles[p + 2] = poles[p + 5] = z;
    }
    this.drawTrails(d);
    for (const a of this.moved) a.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }

  private drawTrails(d: Display): void {
    const t = this.trails, next = this.trailNext;
    let o = 0;
    /** One piece from the newer place `a` to the older `b`, `x` and `y` their strengths. */
    const piece = (from: Float32Array, a: number, b: number, x: number, y: number) => {
      for (let q = 0; q < 6; q++, o++) {
        // corners new-left, new-right, old-right, new-left, old-right, old-left; an old corner looks back, so its side is turned round
        const old = q === 2 || q > 3, p = old ? b : a, n = old ? a : b, left = q === 0 || q === 3 || q === 5;
        for (let k = 0; k < 3; k++) { const lift = k === 1 ? 0.05 : 0; t[o * 3 + k] = from[p + k]! + lift; next[o * 4 + k] = from[n + k]! + lift; }
        next[o * 4 + 3] = (left !== old ? 1 : -1) * Math.max(1e-3, old ? y : x);
      }
    };
    for (let s = 0; s < SLOTS; s++) {
      const len = d.trailLength[s]!, m = d.moving[s]!, h = d.hop[s]!;
      if (d.objectLit[s]! < 1) continue;
      if (h > 0) { // a jump: a straight streak, strongest at the new place, that fades from the old one
        for (let i = 0; i <= HOPS; i++) for (let k = 0; k < 3; k++) this.streak[i * 3 + k] = d.place[s * 3 + k]! + (d.hopFrom[s * 3 + k]! - d.place[s * 3 + k]!) * (i / HOPS);
        const at = (i: number) => 0.8 * h * h * (1 - i / HOPS);
        for (let i = 0; i < HOPS; i++) piece(this.streak, i * 3, (i + 1) * 3, at(i), at(i + 1));
      }
      if (m < 0.02) continue;
      for (let i = 0; i + 1 < len; i++) {
        const a = (s * TRAIL + ((d.trailHead - i + TRAIL) % TRAIL)) * 3, b = (s * TRAIL + ((d.trailHead - i - 1 + TRAIL) % TRAIL)) * 3;
        piece(d.trail, a, b, m * (1 - i / (len - 1)), m * (1 - (i + 1) / (len - 1)));
      }
    }
    this.trailMesh.geometry.setDrawRange(0, o);
    this.trailMesh.visible = o > 0;
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose();
      const x = m.material as Material | undefined;
      (x as ShaderMaterial | undefined)?.uniforms?.map?.value.dispose();
      x?.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
