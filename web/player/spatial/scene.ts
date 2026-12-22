// The three.js room of the Spatial audio view. Loaded with import() when the view opens, so three is in no other chunk.
// What moves is instanced, there are no lights and no post-processing: the glow is soft quads.
import {
  AdditiveBlending, type BufferAttribute, BufferGeometry, CanvasTexture, Color, ColorManagement, ConeGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LinearSRGBColorSpace, LineBasicMaterial, LineSegments, type Material, Mesh, MeshBasicMaterial, NearestFilter, NormalBlending, type Object3D, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { NB, NCH } from "../../../shared/spatial/levels";
import { icons } from "../ui/icons";
import { BAND_COLORS, KIND_SIGNS } from "./colors";
import { type Display, TRAIL } from "./display";
import { barsOf, below, DISTANCE, EYE, LABEL, LOGO, METER, NAMES, RAISE, ROOM, SPEAKERS, TALL, TARGET, TOP, view } from "./layout";
import { SLOTS } from "./timeline";

ColorManagement.enabled = false; // colours are the page's, mixed as the page mixes them

/** The colours of the room, and what stands in it. The camera, the places and what is measured are the same in every look. */
/** What of the furnished room is shown. */
export interface Parts { walls: boolean; speakers: boolean }
export interface Look { light: boolean; bg: string; edge: string; grid: string; dim: string; object: string; head: string; /** Of the five bands. */ colors: readonly string[]; /** Of the objects' logos. */ logo: string; /** Bars, diamonds and logos are drawn flat with a line of this colour around them. */ ink?: string; /** Things in the room, drawn in pixels of `texel` room units. */ furnish?: (scene: Scene, renderer: WebGLRenderer, texel: { value: number }) => (parts: Parts) => void }
export const STUDIO: Look = { light: false, bg: "#121213", edge: "#46464e", grid: "#303035", dim: "#8f8f9b", object: "#f1f2f4", head: "#686871", logo: "#a3a3ad", colors: BAND_COLORS };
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
function room({ edge: EDGE, grid: GRID, light }: Look): LineSegments {
  const l = new Lines(), { w, d, h } = ROOM, at = (x: number, y: number, z: number) => [(x * w) / 2, y * h, (z * d) / 2];
  if (!light) for (let i = 1; i < 8; i++) {
    const a = i / 4 - 1;
    l.add(at(a, 0, -1), at(a, 0, 1), GRID, 0.6);
    l.add(at(-1, 0, a), at(1, 0, a), GRID, 0.6);
  }
  if (!light) for (const y of [0, 1]) for (const s of [-1, 1]) { l.add(at(-1, y, s), at(1, y, s), EDGE, 0.8); l.add(at(s, y, -1), at(s, y, 1), EDGE, 0.8); }
  if (!light) for (const x of [-1, 1]) for (const z of [-1, 1]) l.add(at(x, 0, z), at(x, 1, z), EDGE, 0.8);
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

/** The logos of the kinds, side by side, in the strokes of the app's icons (24 to a side). Red is the logo, the rest its outline. */
const SIGN = { cell: 24, n: KIND_SIGNS.length };
function logoTexture(dpr: number, outline: boolean): CanvasTexture {
  const c = document.createElement("canvas"), k = Math.max(1, Math.min(3, dpr)), g = c.getContext("2d")!;
  c.width = SIGN.cell * SIGN.n * k; c.height = SIGN.cell * k;
  g.lineCap = g.lineJoin = "round";
  KIND_SIGNS.forEach(({ icon }, i) => {
    const unit = (LOGO.px * k) / 24, edge = ((SIGN.cell - LOGO.px) / 2) * k, path = new Path2D([...icons[icon].matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]).join(""));
    g.setTransform(unit, 0, 0, unit, i * SIGN.cell * k + edge, edge);
    if (outline) { g.strokeStyle = "#000"; g.lineWidth = 6; g.stroke(path); }
    g.strokeStyle = "#f00"; g.lineWidth = 2; g.stroke(path);
  });
  const t = new CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = t.magFilter;
  return t;
}

export class Room {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera();
  private moved: BufferAttribute[] = [];
  private px = { value: 0.01 }; // room units per pixel of a name or a logo
  private colors: Color[];
  private decor: { scene: Scene; camera: PerspectiveCamera; target: WebGLRenderTarget; texel: { value: number }; size: { value: number }; show: (parts: Parts) => void; stale: boolean } | null = null;
  /** 1: no wall behind the front ceiling speakers, so their names are pale. */
  private open = { value: 0 };
  private up = { value: 0 }; // 1: the bars stand on their loudspeakers
  private pools: Float32Array; private bars: Float32Array; private names: Float32Array; private spots: Float32Array; private glows: Float32Array; private logos: Float32Array; private signs: Float32Array;
  private rings: Float32Array; private wides: Float32Array; private poles: Float32Array; private poleTints: Float32Array; private trails: Float32Array; private trailNext: Float32Array; private trailMesh: Mesh;

  constructor(canvas: HTMLCanvasElement, dpr: number, look: Look = STUDIO) {
    const { bg: BG, edge: EDGE, dim: DIM, object: OBJECT, head: HEAD, light } = look;
    this.colors = look.colors.map((c) => new Color(c));
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(BG, 1);
    this.camera.position.set(...EYE);
    this.camera.lookAt(...TARGET);
    this.put(room(look), 1);
    if (look.furnish) {
      const scene = new Scene(), texel = { value: 0.02 }, size = { value: 2 }, target = new WebGLRenderTarget(1, 1, { minFilter: NearestFilter, magFilter: NearestFilter });
      scene.background = new Color(BG);
      const show = look.furnish(scene, this.renderer, texel);
      this.decor = { scene, camera: this.camera.clone(), target, texel, size, show, stale: true };
      const back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { map: { value: target.texture }, size },
        vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: "uniform sampler2D map;uniform float size;void main(){gl_FragColor=vec4(texelFetch(map,ivec2(gl_FragCoord.xy/size),0).rgb,1.);}",
      }));
      this.put(back, -1);
    }

    // the light under each speaker: on the floor, or at the ceiling for those up there
    const pool = quad(NCH);
    fixed(pool, "spot", SPEAKERS.flatMap(([x, y, z]) => [x, y + 0.004, z]), 3);
    this.pools = this.live(pool, "tint", NCH, 4);
    this.put(new Mesh(pool, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: light ? NormalBlending : AdditiveBlending,
      vertexShader: `attribute vec3 spot;attribute vec4 tint;varying vec2 q;varying vec3 o;varying vec4 c;void main(){q=position.xy;c=tint;float up=step(.1,spot.y);
        o=spot+vec3(q.x,0.,q.y)*mix(.5+1.*tint.a,.3+.7*tint.a,up);gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);}`,
      fragmentShader: "varying vec2 q;varying vec3 o;varying vec4 c;void main(){float d=max(0.,1.-length(q));" + (light ? `if(o.y>.1||abs(o.x)>${(ROOM.w / 2 + 0.07).toFixed(2)}||o.z<${(-ROOM.d / 2 - 0.14).toFixed(2)}||o.z>${(ROOM.d / 2 + 0.36).toFixed(2)})discard;gl_FragColor=vec4(c.rgb,c.a*d*d*.42);}` : "gl_FragColor=vec4(c.rgb*c.a*d*d*.66,1.);}"),
    })), 0);

    const spot: number[] = [], tint: number[] = [], raise: number[] = [];
    SPEAKERS.forEach((p, c) => { for (let b = 0, n = barsOf(c); b < n; b++) { spot.push(...p, (b - (n - 1) / 2) * METER.step); raise.push(RAISE[c]!); tint.push(...this.colors[b]!.toArray()); } });
    const count = spot.length / 4, bar = quad(count);
    fixed(bar, "spot", spot, 4);
    fixed(bar, "tint", tint, 3);
    fixed(bar, "raise", raise, 1);
    this.bars = this.live(bar, "value", count, 2);
    this.put(new Mesh(bar, new ShaderMaterial({ // never shorter than the thin grey foot that marks its place
      transparent: true, depthTest: !light, uniforms: { up: this.up },
      vertexShader: `${STAND}uniform float up;attribute float raise;attribute vec4 spot;attribute vec3 tint;attribute vec2 value;varying vec4 c;varying float h;varying vec4 e;void main(){
        float len=max(.012,value.x*${METER.h.toFixed(3)});h=position.y*.5+.5;e=vec4(position.x,position.y*.5+.5,${(METER.bar / 2).toFixed(4)},len);c=vec4(mix(${vec(EDGE)},tint,smoothstep(.0,.03,value.x)),value.y);
        gl_Position=stand(spot.xyz+vec3(0.,raise*up,0.),vec2(spot.w+position.x*${(METER.bar / 2).toFixed(4)},h*len));}`,
      fragmentShader: look.ink // `e`: across -1..1, up 0..1, half the width, the length
        ? `varying vec4 c;varying float h;varying vec4 e;void main(){float d=min((1.-abs(e.x))*e.z,min(e.y,1.-e.y)*e.w),w=fwidth(e.x)*e.z;gl_FragColor=vec4(mix(${vec(look.ink)},c.rgb,smoothstep(.007-w*.5,.007+w*.5,d)),c.a);}`
        : "varying vec4 c;varying float h;void main(){gl_FragColor=vec4(c.rgb*(.82+.22*h),c.a);}",
    })), 4);

    const name = quad(NCH);
    fixed(name, "spot", SPEAKERS.flat(), 3);
    fixed(name, "cell", NAMES.flatMap((_, c) => [c % 4, Math.floor(c / 4)]), 2);
    this.names = this.live(name, "value", NCH, 1);
    this.put(new Mesh(name, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { open: this.open, map: { value: nameTexture(dpr) }, px: this.px },
      vertexShader: `${STAND}attribute vec3 spot;attribute vec2 cell;attribute float value;uniform float px;varying vec2 u;varying float a;varying float air;uniform float open;void main(){air=open*step(1.,spot.y)*step(spot.z,0.);a=value;
        u=vec2((cell.x+position.x*.5+.5)/4.,1.-(cell.y+.5-position.y*.5)/3.);
        gl_Position=stand(spot,vec2(position.x*${(CELL.w / 2).toFixed(1)}*px,min(${LABEL.y.toFixed(3)},${LABEL.px.toFixed(1)}*px)+position.y*${(CELL.h / 2).toFixed(1)}*px));}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a,air;void main(){gl_FragColor=vec4(mix(${vec(DIM)},vec3(.92,.94,.98),air),texture2D(map,u).a*a);}`,
    })), 7);

    if (!look.furnish) { // the listener
      const skull = new Mesh(new SphereGeometry(0.13, 24, 16), new MeshBasicMaterial({ color: HEAD })), nose = new Mesh(new ConeGeometry(0.035, 0.09, 12), new MeshBasicMaterial({ color: HEAD }));
      skull.scale.set(0.85, 1.1, 1);
      skull.position.y = nose.position.y = 0.15;
      nose.rotation.x = -Math.PI / 2;
      nose.position.z = -0.15;
      this.put(skull, 2);
      this.put(nose, 2);
    }

    // objects: a ring on the floor, a line up, a trail, a diamond
    const ring = quad(SLOTS);
    this.rings = this.live(ring, "spot", SLOTS, 4);
    this.wides = this.live(ring, "wide", SLOTS, 1); // its radius: a mark, or the size the file gives the object
    this.put(new Mesh(ring, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !light, side: DoubleSide,
      vertexShader: "attribute vec4 spot;attribute float wide;varying vec2 q;varying float a,r;void main(){q=position.xy;a=spot.w;r=wide;gl_Position=projectionMatrix*viewMatrix*vec4(spot.x+q.x*r,.006,spot.z+q.y*r,1.);}",
      fragmentShader: `varying vec2 q;varying float a,r;void main(){float d=length(q),w=fwidth(d),i=1.-.023/r;float k=smoothstep(1.,1.-w*1.5,d)*smoothstep(i-w,i+w*.5,d);gl_FragColor=vec4(${vec(DIM)},a*k*.9);}`,
    })), 3);
    const pole = new BufferGeometry(), shade = new Color(DIM);
    pole.setAttribute("position", new Float32BufferAttribute(new Float32Array(SLOTS * 6), 3).setUsage(DynamicDrawUsage));
    pole.setAttribute("color", new Float32BufferAttribute(Array.from({ length: SLOTS * 2 }, () => [shade.r, shade.g, shade.b, 0]).flat(), 4).setUsage(DynamicDrawUsage));
    this.poles = pole.getAttribute("position").array as Float32Array;
    this.poleTints = pole.getAttribute("color").array as Float32Array;
    this.moved.push(pole.getAttribute("position") as BufferAttribute, pole.getAttribute("color") as BufferAttribute);
    this.put(new LineSegments(pole, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: !light })), 3);
    const trail = new BufferGeometry();
    trail.setAttribute("position", new Float32BufferAttribute(new Float32Array(SLOTS * (TRAIL - 1) * 6 * 3), 3).setUsage(DynamicDrawUsage));
    trail.setAttribute("next", new Float32BufferAttribute(new Float32Array(SLOTS * (TRAIL - 1) * 6 * 4), 4).setUsage(DynamicDrawUsage));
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
    const sign = quad(SLOTS);
    this.logos = this.live(sign, "spot", SLOTS, 4);
    this.signs = this.live(sign, "sign", SLOTS, 1);
    this.put(new Mesh(sign, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { map: { value: logoTexture(dpr, !!look.ink) }, px: this.px },
      vertexShader: `${STAND}attribute vec4 spot;attribute float sign;uniform float px;varying vec2 u;varying float a;void main(){a=spot.w;u=vec2((sign+position.x*.5+.5)/${SIGN.n}.,position.y*.5+.5);
        gl_Position=stand(spot.xyz,vec2(0.,${LOGO.y.toFixed(3)}-${LOGO.gap.toFixed(1)}*px)+position.xy*${(SIGN.cell / 2).toFixed(1)}*px);}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a;void main(){vec4 t=texture2D(map,u);gl_FragColor=vec4(mix(${vec(look.ink ?? look.logo)},${vec(look.logo)},t.r),t.a*a);}`,
    })), 5);
    const gem = quad(SLOTS);
    this.spots = this.live(gem, "spot", SLOTS, 4);
    this.glows = this.live(gem, "glow", SLOTS, 2); // how loud it is, how much it moves
    this.put(new Mesh(gem, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !light, // never behind the furniture
      vertexShader: `${STAND}attribute vec4 spot;attribute vec2 glow;varying vec2 q;varying float a;varying vec2 g;void main(){q=position.xy*.24;a=spot.w;g=glow;gl_Position=stand(spot.xyz,q);}`,
      fragmentShader: `varying vec2 q;varying float a;varying vec2 g;void main(){float d=abs(q.x)+abs(q.y),w=fwidth(d),s=.02+.076*pow(g.x,1.6),core=smoothstep(s+w*.5,s-w*.5,d)*(.45+.55*smoothstep(0.,.35,g.x));
        float halo=pow(max(0.,1.-length(q)/.24),2.)*min(.6,.4*g.x*g.x+.35*g.y);vec3 k=mix(${vec(DIM)},${vec(OBJECT)},smoothstep(.0,.15,g.x))*(q.y<0.?.82:1.12);${light ? `float rim=smoothstep(s+.01+w*.5,s+.01-w*.5,d)*smoothstep(0.,.15,g.x);k=mix(${vec(look.ink ?? OBJECT)},k,max(core,step(rim,.001)));halo=max(halo,rim);` : ""}gl_FragColor=vec4(k,a*max(core,halo));}`,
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

  /** Shows or hides parts of the furnished room, from the next picture on. */
  show(parts: Parts): void { if (this.decor) { this.decor.show(parts); this.decor.stale = true; this.renderer.shadowMap.needsUpdate = true; this.open.value = parts.walls ? 0 : 1; this.up.value = parts.speakers ? 1 : 0; } }
  /** Fits the room into a picture of this size (css pixels). Returns what a logo takes there, in room units. */
  resize(w: number, h: number, dpr: number): number {
    this.renderer.setPixelRatio(Math.min(2, dpr));
    this.renderer.setSize(w, h, false);
    const { k, x, y } = view(w, h, this.decor ? TALL : undefined), n = NEAR / DISTANCE;
    const p = this.camera.projectionMatrix.makePerspective((x - (w * k) / 2) * n, (x + (w * k) / 2) * n, (y + (h * k) / 2) * n, (y - (h * k) / 2) * n, NEAR, FAR);
    this.camera.projectionMatrixInverse.copy(p).invert();
    if (this.decor) { // whole screen pixels each, about as large in the room at every size of the picture
      const { decor } = this, r = this.renderer.getPixelRatio(), size = Math.max(1, Math.round((0.0175 / k) * r)), cols = Math.ceil((w * r) / size), rows = Math.ceil((h * r) / size), t = (size * k) / r;
      decor.size.value = size;
      decor.texel.value = t;
      decor.target.setSize(cols, rows);
      const left = x - (w * k) / 2, foot = y - (h * k) / 2;
      decor.camera.projectionMatrix.makePerspective(left * n, (left + cols * t) * n, (foot + rows * t) * n, foot * n, NEAR, FAR);
      decor.camera.projectionMatrixInverse.copy(decor.camera.projectionMatrix).invert();
      decor.stale = true;
    }
    this.px.value = k * Math.min(1, Math.max(0.8, 1 / k / 75)); // names and logos are a little smaller in a small picture
    return LOGO.px * this.px.value;
  }

  draw(d: Display): void {
    const { pools, bars, names, spots, rings, poles, logos } = this;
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
      this.poleTints[s * 8 + 3] = this.poleTints[s * 8 + 7] = 0.45 * a;
      logos[i] = x; logos[i + 1] = y; logos[i + 2] = z; logos[i + 3] = a * d.logo[s]! * d.strength[s]!;
      this.signs[s] = Math.min(SIGN.n - 1, d.sign[s]!);
      this.wides[s] = Math.max(0.06, (d.extent[s]! * ROOM.w * 0.8) / 2);
      poles[p] = poles[p + 3] = x; poles[p + 4] = Math.max(0, y - below(y, z, (-LOGO.y + (LOGO.gap + LOGO.px / 2 + 2) * this.px.value) * d.logo[s]!)); poles[p + 2] = poles[p + 5] = z;
    }
    if (this.decor?.stale) {
      this.decor.stale = false;
      this.renderer.setRenderTarget(this.decor.target);
      this.renderer.render(this.decor.scene, this.decor.camera);
      this.renderer.setRenderTarget(null);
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
      const len = d.trailLength[s]!, m = d.moving[s]!;
      if (d.objectLit[s]! < 1) continue;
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
    this.decor?.target.dispose();
    for (const scene of [this.scene, this.decor?.scene]) scene?.traverse((o) => {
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
