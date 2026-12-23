// The three.js room of the Spatial audio view. Loaded with import() when the view opens, so three is in no other chunk.
// The speakers' bars are its lamps: twelve lights worked out in the shaders, per corner in the studio, whose floor and walls are finely
// divided for it, and per pixel of the living room's small picture. Nothing blooms. What moves is instanced.
import {
  AdditiveBlending, BackSide, BoxGeometry, type BufferAttribute, BufferGeometry, CanvasTexture, Color, ColorManagement, ConeGeometry, CylinderGeometry, DepthTexture, type DirectionalLight, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LatheGeometry, LinearSRGBColorSpace, LineBasicMaterial, LineSegments, type Material, Matrix4, Mesh, NearestFilter, type Object3D, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, type Texture, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NB, NCH } from "../../../shared/spatial/levels";
import { icons } from "../ui/icons";
import { BAND_COLORS, KIND_SIGNS } from "./colors";
import { type Display, SIGNS, TRAIL } from "./display";
import { barsOf, DISTANCE, EAR, Eye, LABEL, LOGO, METER, NAMES, plateOf, ROW, type Shape, TOP } from "./layout";
import { FRESH, paced, resized, STEPS } from "./sharpness";
import { SLOTS } from "./timeline";

ColorManagement.enabled = false; // colours are the page's, mixed as the page mixes them

/** What of the furnished room is shown. */
export interface Parts { walls: boolean; speakers: boolean }
/** Things in a room, and how they follow: what is shown, a stereo song's two speakers (0..1), and walls that would stand before the eye. */
export interface Furniture { show(parts: Parts): void; pair(t: number): void; look(from: Vector3, inside: number, aspect: number): void }
/** The colours of the room, and what stands in it. The places and what is measured are the same in every look. */
export interface Look {
  bg: string; dim: string; object: string; /** Of the names and the objects' logos. */ name: string; /** Of the five bands. */ colors: readonly string[];
  /** Bars, diamonds, names and logos are drawn flat with a line of this colour around them. */ ink?: string;
  /** Things in the room, drawn in pixels of `texel` room units. `inside`: how far the eye is in, 1 at the listener's head. */ furnish?: (scene: Scene, renderer: WebGLRenderer, texel: { value: number }, shape: Shape, inside: { value: number }) => Furniture;
}
export const STUDIO: Look = { bg: "#121213", dim: "#8f8f9b", object: "#f1f2f4", name: "#b1b3b9", colors: BAND_COLORS };
/** The built app does not ask after each shader's errors: asking waits for the compiler. */
const BUILT = typeof DREEPY_BUILT !== "undefined";
const NEAR = 1, FAR = 40;
const num = (v: number) => v.toFixed(4);
const vec = (c: string) => { const { r, g, b } = new Color(c); return `vec3(${num(r)},${num(g)},${num(b)})`; };
/** Puts a flat thing at a place in the room, facing the eye, with one size wherever it stands. `o`: its offset in room units. */
const STAND = `vec4 stand(vec3 at,vec2 o){vec4 v=viewMatrix*vec4(at,1.);v.xy+=o*(-v.z/${DISTANCE.toFixed(1)});return projectionMatrix*v;}`;
/** The light of the speakers at a place that faces `n`. */
const GLOW = `uniform vec4 lamp[${NCH}];uniform vec3 hue[${NCH}];
vec3 glow(vec3 p,vec3 n){vec3 s=vec3(0.);for(int i=0;i<${NCH};i++){vec3 d=lamp[i].xyz-p;float r=dot(d,d);s+=hue[i]*(lamp[i].w*max(0.,.12+.88*dot(n,d)/sqrt(r+1e-4))/(.28+r+.32*r*r));}return s;}`;
/** Turns a thing from its own directions to the room's: its x along the line `r` of a speaker's bars, its z across it. */
const TURN = "vec3 turn(vec3 v,vec2 r){return vec3(v.x*r.x-v.z*r.y,v.y,v.x*r.y+v.z*r.x);}";
/** Half a step of a screen's 256, scattered, so that slow gradients show no bands. */
const GRAIN = "vec3 grain(vec3 c){return c+(fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5)/255.;}";

/** Flat pieces of a room, divided as asked: finely, light worked out at their corners looks smooth. */
function plane(out: { p: number[]; n: number[]; i: number[] }, at: Vector3, u: Vector3, v: Vector3, nu: number, nv: number): void {
  const from = out.p.length / 3, n = new Vector3().crossVectors(u, v).normalize();
  for (let b = 0; b <= nv; b++) for (let a = 0; a <= nu; a++) { out.p.push(at.x + (u.x * a) / nu + (v.x * b) / nv, at.y + (u.y * a) / nu + (v.y * b) / nv, at.z + (u.z * a) / nu + (v.z * b) / nv); out.n.push(n.x, n.y, n.z); }
  for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) { const q = from + b * (nu + 1) + a, w = q + nu + 1; out.i.push(q, q + 1, w, w, q + 1, w + 1); }
}
const ROOMY = 0.42; // from a side speaker to its wall
const FRONT = 3.4, RISE = 1.9; // how far the floor comes towards us and the walls go up, fading
/** `fine`: for the light; without it each face is one piece, enough for what is worked out per pixel. */
function shell({ w, d, h }: Shape, fine = false): BufferGeometry {
  const o = { p: [] as number[], n: [] as number[], i: [] as number[] }, x = w / 2 + ROOMY, back = -d / 2 - 0.3, deep = d / 2 + FRONT - back, high = h + RISE;
  // the walls take only the speakers' smooth glow; the floor also their shadows, which need it twice as fine
  const cut = (n: number) => (fine ? n : 1);
  plane(o, new Vector3(-x, 0, back + deep), new Vector3(2 * x, 0, 0), new Vector3(0, 0, -deep), cut(72), cut(84));
  plane(o, new Vector3(-x, 0, back), new Vector3(2 * x, 0, 0), new Vector3(0, high, 0), cut(36), cut(17));
  plane(o, new Vector3(-x, 0, back + deep), new Vector3(0, 0, -deep), new Vector3(0, high, 0), cut(36), cut(15));
  plane(o, new Vector3(x, 0, back), new Vector3(0, 0, deep), new Vector3(0, high, 0), cut(36), cut(15));
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(o.p, 3));
  g.setAttribute("normal", new Float32BufferAttribute(o.n, 3));
  g.setIndex(o.i);
  return g;
}
/** Someone who listens: a head on shoulders, no more. */
function listener(): BufferGeometry {
  const body = new LatheGeometry([[0.145, 0], [0.155, 0.05], [0.17, 0.2], [0.168, 0.29], [0.15, 0.36], [0.11, 0.405], [0.07, 0.43], [0.046, 0.45], [0.042, 0.52]].map(([x, y]) => new Vector2(x, y)), 32);
  const head = new SphereGeometry(0.105, 28, 20).scale(0.86, 1.12, 0.98).translate(0, EAR, 0), nose = new ConeGeometry(0.02, 0.05, 10).rotateX(-Math.PI / 2).translate(0, EAR - 0.01, -0.115);
  const ears = [-1, 1].map((s) => new SphereGeometry(0.026, 10, 8).scale(0.5, 1.2, 0.9).translate(s * 0.093, EAR, 0.005));
  return mergeGeometries([body.scale(1, 1, 0.8), head, nose, ...ears])!;
}

const instanced = (from: BufferGeometry, n: number): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", from.getAttribute("position"));
  if (from.getAttribute("normal")) g.setAttribute("normal", from.getAttribute("normal"));
  g.setIndex(from.getIndex());
  g.instanceCount = n;
  return g;
};
const quad = (n: number): InstancedBufferGeometry => {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  return instanced(g, n);
};
const box = (n: number) => instanced(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), n);
const fixed = (g: InstancedBufferGeometry, name: string, values: number[], size: number): void => { g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), size)); };

/** Names, drawn once at the screen's sharpness and kept at one size on it. Red is the name, the rest its outline. */
const CELL = { w: 92, h: 20, cols: 3, rows: 4 };
function sheet(w: number, h: number, dpr: number, draw: (g: CanvasRenderingContext2D, k: number) => void): CanvasTexture {
  const c = document.createElement("canvas"), k = Math.max(1, Math.min(3, dpr)), g = c.getContext("2d")!;
  c.width = w * k; c.height = h * k;
  g.lineCap = g.lineJoin = "round";
  draw(g, k);
  const t = new CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = t.magFilter;
  return t;
}
const nameTexture = (dpr: number, outline: boolean) => sheet(CELL.w * CELL.cols, CELL.h * CELL.rows, dpr, (g, k) => {
  g.scale(k, k);
  g.font = '500 11.5px "Inter", sans-serif';
  g.textAlign = "center"; g.textBaseline = "middle";
  NAMES.forEach((n, i) => {
    const x = ((i % CELL.cols) + 0.5) * CELL.w, y = (Math.floor(i / CELL.cols) + 0.5) * CELL.h + 0.5;
    if (outline) { g.strokeStyle = "#000"; g.lineWidth = 3.5; g.strokeText(n, x, y); }
    g.fillStyle = "#f00"; g.fillText(n, x, y);
  });
});
/** The logos of the kinds, side by side, in the strokes of the app's icons (24 to a side). */
const SIGN = { cell: 24, n: KIND_SIGNS.length };
const logoTexture = (dpr: number, outline: boolean) => sheet(SIGN.cell * SIGN.n, SIGN.cell, dpr, (g, k) => KIND_SIGNS.forEach(({ icon }, i) => {
  const unit = (LOGO.px * k) / 24, edge = ((SIGN.cell - LOGO.px) / 2) * k, path = new Path2D([...icons[icon].matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]).join(""));
  g.setTransform(unit, 0, 0, unit, i * SIGN.cell * k + edge, edge);
  if (outline) { g.strokeStyle = "#000"; g.lineWidth = 6; g.stroke(path); }
  g.strokeStyle = "#f00"; g.lineWidth = 2; g.stroke(path);
}));

/** The lines down to the floor: of the objects, and of the four ceiling speakers. */
const LINES = SLOTS + NCH - TOP;
export class Room {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera();
  private moved: BufferAttribute[] = [];
  private px = { value: 0.01 }; // room units per pixel of a name or a logo
  private out = { value: 1 }; // 0 at the listener's head, where one does not see oneself
  private inside = { value: 0 };
  private rows = { value: new Float32Array(ROW.flat()) };
  private head: Mesh | null = null;
  private hidden = new Uint8Array(NCH); // names that would lie on others
  private spk = { value: new Float32Array(NCH * 4) }; // where each speaker's bars stand, and their size
  private lamp = { value: new Float32Array(NCH * 4) };
  private hue = { value: new Float32Array(NCH * 3) };
  private size = { value: new Vector3() }; // of the room
  private colors: Color[];
  /** The studio's floor and walls: what stays as it is until the view changes, the speakers' light on them (small, it is soft), and the two put together. */
  private walls: { mesh: Mesh; base: Mesh; light: Mesh; still: WebGLRenderTarget; glow: WebGLRenderTarget; stale: boolean } | null = null;
  private decor: { scene: Scene; camera: PerspectiveCamera; plain: WebGLRenderTarget; lit: WebGLRenderTarget; light: { scene: Scene; back: Matrix4; near: Vector2 }; texel: { value: number }; size: { value: number }; things: Furniture; stale: boolean } | null = null;
  private parts: Parts = { walls: true, speakers: true };
  private shaped = "";
  private bars: Float32Array; private names: Float32Array; private spots: Float32Array; private glows: Float32Array; private logos: Float32Array; private signs: Float32Array; private marks: Float32Array; private markPlace: Float32Array;
  private rings: Float32Array; private wides: Float32Array; private poles: Float32Array; private poleTints: Float32Array; private trails: Float32Array; private trailNext: Float32Array; private trailMesh: Mesh;
  private sharp = FRESH; private dpr = 1; private last = 0;

  constructor(canvas: HTMLCanvasElement, dpr: number, private look: Look = STUDIO) {
    const { dim: DIM, object: OBJECT, ink } = look, { px, spk, rows: row } = this, light = { lamp: this.lamp, hue: this.hue };
    this.colors = look.colors.map((c) => new Color(c));
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.debug.checkShaderErrors = !BUILT;
    this.renderer.setClearColor(look.bg, 1);
    this.renderer.info.autoReset = false;
    canvas.addEventListener("webglcontextrestored", this.restored); // after the renderer's own

    const SPK = `uniform vec4 spk[${NCH}];uniform vec2 row[${NCH}];${TURN}`;
    if (!look.furnish) {
      const { size } = this;
      // floor and walls: a soft light from above, the speakers' light, and the dark along the edges. Past the room they fade into the page.
      // A pixel is `still.rgb + light * still.a`, so only the light is worked out for every picture
      const still = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
      const glow = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
      const light3 = new Mesh(new BufferGeometry(), new ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { ...light },
      vertexShader: `${GLOW}varying vec3 o;varying vec3 l;varying vec3 f;void main(){o=position;f=normal;l=glow(o,f);
          if(f.y>.5){vec3 s=vec3(0.);for(int i=0;i<${NCH};i++){vec3 d=lamp[i].xyz-o;float r=dot(d,d),v=1.;
            if(lamp[i].y<1.2){vec2 a=lamp[i].xz,b=o.xz-a;float t=clamp(-dot(a,b)/dot(b,b),0.,1.),q=length(a+b*t),k=length(o.xz);v=mix(1.,smoothstep(.1,.24+.16*k,q),(1.-smoothstep(.3,2.6,k))*step(t,.999));}
            s+=hue[i]*(lamp[i].w*v*max(0.,.12+.88*d.y/sqrt(r+1e-4))/(.28+r+.32*r*r));}l=s;}
          gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);}`,
        fragmentShader: "varying vec3 l;void main(){gl_FragColor=vec4(l,1.);}",
      }));
      const base = new Mesh(new BufferGeometry(), new ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { size },
        vertexShader: "varying vec3 o;varying vec3 f;void main(){o=position;f=normal;gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);}",
        fragmentShader: `uniform vec3 size;varying vec3 o;varying vec3 f;
          float seam(float x){float d=abs(fract(x+.5)-.5)/fwidth(x);return 1.-clamp(d,0.,1.);}
          void main(){float x=size.x*.5+${num(ROOMY)},b=-size.z*.5-.3,z=1.-smoothstep(size.z*.5+.1,size.z*.5+${FRONT.toFixed(1)}-.2,o.z),wall=x-abs(o.x),back=o.z-b,k,line,ao;
            if(f.y>.5){k=.62+.5*exp(-dot(o.xz,o.xz)*.13);ao=(1.-.42*exp(-wall*3.6))*(1.-.42*exp(-back*3.6));line=max(seam(o.x/.9),seam((o.z-b)/.9));}
            else{float side=step(.5,abs(f.x));k=mix(.6,.46,side);ao=(1.-.45*exp(-o.y*3.))*(1.-.3*exp(-mix(wall,back,side)*3.6));z*=1.-smoothstep(size.y*.35,size.y+${RISE.toFixed(1)}-.25,o.y);line=seam(mix(o.x/1.8+.5,(o.z-b)/1.8,side))*.8;}
            gl_FragColor=vec4(mix(${vec(look.bg)},vec3(.158,.16,.17)*k*ao*(1.-.2*line),z),ao*(f.y>.5?.38:.24)*(1.-.2*line)*z);}`,
      }));
      const mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
        uniforms: { still: { value: still.texture }, glow: { value: glow.texture } },
        vertexShader: "void main(){gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
        fragmentShader: `${GRAIN}uniform sampler2D still,glow;void main(){vec4 s=texelFetch(still,ivec2(gl_FragCoord.xy),0);
          gl_FragColor=vec4(grain(s.rgb+texture2D(glow,gl_FragCoord.xy/vec2(textureSize(still,0))).rgb*s.a),1.);}`,
      }));
      for (const m of [light3, base]) m.frustumCulled = false;
      this.walls = { mesh, base, light: light3, still, glow, stale: true };
      this.put(mesh, 0);
      // the shade where something stands on the floor
      const shade = quad(TOP + 5);
      fixed(shade, "who", Array.from({ length: TOP + 5 }, (_, i) => (i < TOP ? [i, plateOf(i) / 2, METER.deep / 2] : i < TOP + 4 ? [i, 0.03, 0.03] : [-1, 0.15, 0.13])).flat(), 3);
      this.put(new Mesh(shade, new ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { spk, row, self: this.out },
        vertexShader: `uniform float self;uniform vec4 spk[${NCH}];uniform vec2 row[${NCH}];${TURN}attribute vec3 who;varying vec2 q;varying vec2 r;varying float a;void main(){int i=int(who.x);vec4 s=i<0?vec4(0.,0.,0.,1.):spk[i];a=i<8?s.w:s.w*.5;r=who.yz*(i<0?self:s.w);q=position.xy*(r+.2)*(i<0?self:step(.001,s.w));
          vec3 o=turn(vec3(q.x,0.,q.y),i<0?vec2(1.,0.):row[i]);gl_Position=projectionMatrix*viewMatrix*vec4(s.x+o.x,.004,s.z+o.z,1.);}`,
        fragmentShader: "varying vec2 q;varying vec2 r;varying float a;void main(){vec2 d=max(abs(q)-r+.03,0.);float k=1.-smoothstep(0.,.21,length(d));gl_FragColor=vec4(0.,0.,0.,.62*k*k*min(1.,a));}",
      })), 1);
    } else {
      const scene = new Scene(), texel = { value: 0.02 }, target = () => new WebGLRenderTarget(1, 1, { minFilter: NearestFilter, magFilter: NearestFilter }), plain = target(), lit = target(), pixels = { value: 2 }, back = new Matrix4(), near = new Vector2();
      plain.depthTexture = new DepthTexture(1, 1, FloatType);
      // the speakers' light on the furniture: each pixel of the small picture knows its place in the room by its depth
      const lights = new Scene(), full = new PlaneGeometry(2, 2);
      lights.add(new Mesh(full, new ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { ...light, map: { value: plain.texture }, depth: { value: plain.depthTexture }, back: { value: back } },
        vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: `${GLOW}uniform sampler2D map,depth;uniform mat4 back;ivec2 top;
          vec3 at(ivec2 q){q=clamp(q,ivec2(0),top);vec4 p=back*vec4((vec2(q)+.5)/vec2(top+1)*2.-1.,texelFetch(depth,q,0).r*2.-1.,1.);return p.xyz/p.w;}
          vec3 less(vec3 a,vec3 b){return dot(a,a)<dot(b,b)?a:b;}
          void main(){ivec2 q=ivec2(gl_FragCoord.xy);top=textureSize(map,0)-1;vec4 m=texelFetch(map,q,0);vec3 c=m.rgb;
            if(m.a>.5&&texelFetch(depth,q,0).r<1.){ /* what is outside (alpha 0) has its own light */vec3 p=at(q),x=less(at(q+ivec2(1,0))-p,p-at(q-ivec2(1,0))),y=less(at(q+ivec2(0,1))-p,p-at(q-ivec2(0,1)));
              vec3 n=cross(x,y);n/=max(length(n),1e-9);vec3 l=glow(p,n);vec3 b=vec3(1.14,.62,.55)-p;float r=dot(b,b);l+=vec3(1.,.72,.42)*(.2+.8*max(0.,dot(n,b)/sqrt(r+1e-4)))*.5/(.1+r);
              l=1.-exp(-l*.55);c=c*(${vec("#a29cb0")}+l*.85);}
            gl_FragColor=vec4(c,1.);}`,
      })));
      const show = new Mesh(full, new ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { map: { value: lit.texture }, size: pixels },
        vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: "uniform sampler2D map;uniform float size;void main(){gl_FragColor=vec4(texelFetch(map,ivec2(gl_FragCoord.xy/size),0).rgb,1.);}",
      }));
      this.put(show, -1);
      this.decor = { scene, camera: new PerspectiveCamera(), plain, lit, light: { scene: lights, back, near }, texel, size: pixels, things: null as unknown as Furniture, stale: true };
    }

    // the bars: solid, lit from within, brighter on top. Never shorter than the thin grey foot that marks its place
    const who: number[] = [], tint: number[] = [];
    for (let c = 0; c < NCH; c++) for (let b = 0, n = barsOf(c); b < n; b++) { who.push(c, (b - (n - 1) / 2) * METER.step); tint.push(...this.colors[b]!.toArray()); }
    const count = who.length / 2, bar = box(count);
    fixed(bar, "who", who, 2);
    fixed(bar, "tint", tint, 3);
    this.bars = this.live(bar, "value", count, 2);
    const BAR = `${SPK}attribute vec2 who;attribute vec2 value;attribute vec3 tint;varying vec3 c;varying vec3 f;varying vec3 e;varying float len;varying float on;
      vec3 bar(){int i=int(who.x);vec4 s=spk[i];vec2 r=row[i];len=max(.012,value.x*${num(METER.h)})*s.w;f=turn(normal,r);e=position;on=smoothstep(0.,.03,value.x)*value.y;c=mix(${vec(ink ? "#6d5d5a" : "#34343a")},tint,smoothstep(0.,.03,value.x)*(.12+.88*value.y));
        return s.xyz+turn(vec3((who.y+position.x*${num(METER.bar)})*s.w,${num(METER.plate)}*s.w+position.y*len,position.z*${num(METER.bar)}*s.w),r);}`;
    if (!ink) this.put(new Mesh(bar, new ShaderMaterial({ // on the polished floor
      transparent: true, depthWrite: false, depthTest: false, side: BackSide, uniforms: { spk, row },
      vertexShader: `${BAR}varying float y;void main(){vec3 p=bar();y=p.y;float up=step(.5,p.y-position.y*len);p.y=-p.y;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);if(up>.5)gl_Position=vec4(2.,2.,2.,1.);}`,
      fragmentShader: "varying vec3 c;varying vec3 f;varying vec3 e;varying float len;varying float y;void main(){if(f.y!=0.)discard;gl_FragColor=vec4(c,.2*exp(-y*5.5)*smoothstep(.012,.05,len));}",
    })), 2);
    if (ink) this.put(new Mesh(bar, new ShaderMaterial({ side: BackSide, uniforms: { spk, row, px },
      vertexShader: `${BAR}uniform float px;void main(){vec3 p=bar();vec4 v=viewMatrix*vec4(p,1.);vec3 n=mat3(viewMatrix)*turn(normalize(vec3(sign(position.x),position.y>.5?1.:-1.,sign(position.z))),row[int(who.x)]);v.xy+=n.xy*px*2.2*step(.001,spk[int(who.x)].w);v.z-=.02;gl_Position=projectionMatrix*v;}`,
      fragmentShader: `void main(){gl_FragColor=vec4(${vec(ink)},1.);}`,
    })), 4);
    this.put(new Mesh(bar, new ShaderMaterial({ uniforms: { spk, row },
      vertexShader: `${BAR}void main(){gl_Position=projectionMatrix*viewMatrix*vec4(bar(),1.);}`,
      fragmentShader: ink
        ? "varying vec3 c;varying vec3 f;varying float on;void main(){gl_FragColor=vec4(f.y>.5?mix(c,vec3(1.),.38*on):f.z>.5?c:c*.72,1.);}"
        : `${GRAIN}varying vec3 c;varying vec3 f;varying vec3 e;varying float len;varying float on;void main(){float edge=smoothstep(.36,.47,abs(e.x)),h=e.y*len;
          vec3 k=f.y>.5?mix(c,vec3(1.),.42*on):f.z>.5?c*(.66+.34*smoothstep(0.,.5,h)+.1*edge*smoothstep(0.,.1,h))*(1.-.4*exp(-h*26.)):c*(.4+.16*e.y);gl_FragColor=vec4(grain(k),1.);}`,
    })), 5);

    // the plate each speaker's bars stand on, turned as the speaker is; in a furnished room it is the meter's brass bed on the cabinet
    const solid = box(NCH);
    fixed(solid, "who", NAMES.flatMap((_, c) => [c, plateOf(c)]), 2);
    const DULL = `${GLOW}varying vec3 l;varying vec3 f;varying float y;`, dull = `${GRAIN}varying vec3 l;varying vec3 f;varying float y;uniform float base;void main(){vec3 n=normalize(f);gl_FragColor=vec4(grain(vec3(base)*(.62+.5*n.y+.16*n.z)+l*.26*(base/.24)),1.);}`;
    const PLATE = `uniform vec4 spk[${NCH}];uniform vec2 row[${NCH}];${TURN}attribute vec2 who;vec3 plate(){vec4 s=spk[int(who.x)];return s.xyz+turn(position*vec3(who.y,${num(METER.plate)},${num(METER.deep)})*s.w,row[int(who.x)]);}`;
    this.put(new Mesh(solid, new ShaderMaterial(ink ? {
      uniforms: { spk, row },
      vertexShader: `${PLATE}varying float k;void main(){vec3 n=turn(normal,row[int(who.x)]);k=n.y>.5?1.:n.z>.5?.72:.55;gl_Position=projectionMatrix*viewMatrix*vec4(plate(),1.);}`,
      fragmentShader: `varying float k;void main(){gl_FragColor=vec4(mix(${vec(ink)},vec3(.66,.5,.36),k),1.);}`,
    } : {
      uniforms: { ...light, spk, row, base: { value: 0.2 } },
      vertexShader: `${PLATE}${DULL}void main(){vec3 p=plate();y=p.y;f=turn(normal,row[int(who.x)]);l=glow(p,f);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: dull,
    })), 3);
    if (!ink) { // the listener: a dull thing that takes the light
      this.head = new Mesh(listener(), new ShaderMaterial({ uniforms: { ...light, base: { value: 0.28 } }, vertexShader: `${DULL}void main(){y=position.y;f=normal;l=glow(position,normalize(normal+vec3(0.,.15,0.)))*1.25;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`, fragmentShader: dull }));
      this.put(this.head, 3);
    }

    const name = quad(NCH), FILL = `gl_FragColor=vec4(mix(${vec(ink ?? look.name)},mix(${vec(look.name)},vec3(1.),w),t.r),t.a*a);`;
    fixed(name, "who", NAMES.map((_, c) => c), 1);
    this.names = this.live(name, "value", NCH, 4); // its place on the floor or in the air, and 0..1, 2 under the pointer
    const nameMap = { value: nameTexture(dpr, !!ink) }, logoMap = { value: logoTexture(dpr, !!ink) };
    const HANG = `min(${num(LABEL.y)}*max(1.,spk[int(who)].w),${LABEL.px.toFixed(1)}*px)`;
    this.put(new Mesh(name, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { spk, map: nameMap, px },
      vertexShader: `${STAND}uniform vec4 spk[${NCH}];attribute float who;attribute vec4 value;uniform float px;varying vec2 u;varying float a;varying float w;void main(){a=min(1.,value.w)*(who<2.?1.:spk[int(who)].w);w=max(0.,value.w-1.);
        u=vec2((mod(who,${CELL.cols}.)+position.x*.5+.5)/${CELL.cols}.,1.-(floor(who/${CELL.cols}.)+.5-position.y*.5)/${CELL.rows}.);
        gl_Position=stand(value.xyz,vec2(position.x*${CELL.w / 2}.*px,${HANG}+position.y*${CELL.h / 2}.*px));}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a;varying float w;void main(){vec4 t=texture2D(map,u);${FILL}}`,
    })), 9);
    const mark = quad(NCH * SIGNS);
    fixed(mark, "who", Array.from({ length: NCH * SIGNS }, (_, i) => Math.floor(i / SIGNS)), 1);
    this.marks = this.live(mark, "value", NCH * SIGNS, 3); // which one, how far aside, how much
    this.markPlace = this.live(mark, "place", NCH * SIGNS, 3);
    this.put(new Mesh(mark, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { spk, map: logoMap, px },
      vertexShader: `${STAND}uniform vec4 spk[${NCH}];attribute float who;attribute vec3 value;attribute vec3 place;uniform float px;varying vec2 u;varying float a;void main(){a=value.z;u=vec2((value.x+position.x*.5+.5)/${SIGN.n}.,position.y*.5+.5);
        gl_Position=stand(place,vec2(value.y*px,${HANG}-17.*px)+position.xy*${num(SIGN.cell * 0.44)}*px);}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a;void main(){float w=0.;vec4 t=texture2D(map,u);${FILL}}`,
    })), 9);

    // objects: a ring on the floor, a line up, a trail, a diamond, its logo
    const ring = quad(SLOTS);
    this.rings = this.live(ring, "spot", SLOTS, 4);
    this.wides = this.live(ring, "wide", SLOTS, 1); // its radius: a mark, or the size the file gives the object
    this.put(new Mesh(ring, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !ink, side: DoubleSide,
      vertexShader: "attribute vec4 spot;attribute float wide;varying vec2 q;varying float a,r;void main(){q=position.xy;a=spot.w;r=wide;gl_Position=projectionMatrix*viewMatrix*vec4(spot.x+q.x*r,.008,spot.z+q.y*r,1.);}",
      fragmentShader: `varying vec2 q;varying float a,r;void main(){float d=length(q),w=fwidth(d),i=1.-.018/r;float k=smoothstep(1.,1.-w*1.5,d)*smoothstep(i-w,i+w*.5,d);gl_FragColor=vec4(${vec(ink ?? DIM)},a*max(k*.75,.16*step(d,1.)));}`,
    })), 3);
    const pole = new BufferGeometry(), shade = new Color(ink ?? DIM);
    pole.setAttribute("position", new Float32BufferAttribute(new Float32Array(LINES * 6), 3).setUsage(DynamicDrawUsage));
    pole.setAttribute("color", new Float32BufferAttribute(Array.from({ length: LINES * 2 }, () => [shade.r, shade.g, shade.b, 0]).flat(), 4).setUsage(DynamicDrawUsage));
    this.poles = pole.getAttribute("position").array as Float32Array;
    this.poleTints = pole.getAttribute("color").array as Float32Array;
    this.moved.push(pole.getAttribute("position") as BufferAttribute, pole.getAttribute("color") as BufferAttribute);
    this.put(new LineSegments(pole, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: !ink })), 6);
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
    this.put(this.trailMesh, 6);
    const sign = quad(SLOTS);
    this.logos = this.live(sign, "spot", SLOTS, 4);
    this.signs = this.live(sign, "sign", SLOTS, 1);
    this.put(new Mesh(sign, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { map: logoMap, px },
      vertexShader: `${STAND}attribute vec4 spot;attribute float sign;uniform float px;varying vec2 u;varying float a;void main(){a=spot.w;u=vec2((sign+position.x*.5+.5)/${SIGN.n}.,position.y*.5+.5);
        gl_Position=stand(spot.xyz,vec2(0.,${num(LOGO.y)}-${LOGO.gap.toFixed(1)}*px)+position.xy*${(SIGN.cell / 2).toFixed(1)}*px);}`,
      fragmentShader: `uniform sampler2D map;varying vec2 u;varying float a;void main(){float w=0.;vec4 t=texture2D(map,u);${FILL}}`,
    })), 8);
    const halo = quad(SLOTS), gem = instanced(new OctahedronGeometry(1), SLOTS);
    this.spots = this.live(gem, "spot", SLOTS, 4);
    this.glows = this.live(gem, "glow", SLOTS, 2); // how loud it is, how much it moves
    halo.setAttribute("spot", gem.getAttribute("spot")); halo.setAttribute("glow", gem.getAttribute("glow"));
    this.put(new Mesh(halo, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !ink, blending: AdditiveBlending,
      vertexShader: `${STAND}attribute vec4 spot;attribute vec2 glow;varying vec2 q;varying float a;void main(){q=position.xy;a=spot.w*min(.3,.2*glow.x*glow.x+.18*glow.y);gl_Position=stand(spot.xyz,q*.26);}`,
      fragmentShader: `varying vec2 q;varying float a;void main(){float d=max(0.,1.-length(q));gl_FragColor=vec4(${vec(OBJECT)}*a*d*d,1.);}`,
    })), 6);
    const GEM = "attribute vec4 spot;attribute vec2 glow;float big(){return spot.w*(.028+.082*pow(glow.x,1.6))*smoothstep(.1,1.6,distance(cameraPosition,spot.xyz));}";
    if (ink) this.put(new Mesh(gem, new ShaderMaterial({ side: BackSide, uniforms: { px },
      vertexShader: `${GEM}uniform float px;void main(){vec4 v=viewMatrix*vec4(spot.xyz+position*vec3(1.,1.15,1.)*big(),1.);v.xy+=normalize((mat3(viewMatrix)*position).xy+1e-4)*px*2.6*spot.w;v.z-=.02;gl_Position=projectionMatrix*v;}`,
      fragmentShader: `void main(){gl_FragColor=vec4(${vec(ink)},1.);}`,
    })), 6);
    this.put(new Mesh(gem, new ShaderMaterial({
      vertexShader: `${GEM}varying float k;varying float a;void main(){k=.5+.5*dot(normalize(normal),vec3(-.36,.8,.48));a=spot.w*(.5+.5*smoothstep(0.,.3,glow.x));gl_Position=projectionMatrix*viewMatrix*vec4(spot.xyz+position*vec3(1.,1.15,1.)*big(),1.);}`,
      fragmentShader: `varying float k;varying float a;void main(){gl_FragColor=vec4(mix(${vec(DIM)}*.7,${vec(OBJECT)},a)*(.5+.55*k),1.);}`,
    })), 7);
    this.setSharpness(dpr);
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
  private setSharpness(dpr: number): void { this.dpr = dpr; this.renderer.setPixelRatio(Math.min(2, dpr) * STEPS[this.sharp.step]!); }

  /** Has the shaders compiled, where the browser can do that without holding the page, before the first picture needs them. */
  async warm(): Promise<void> {
    const { renderer, scene, camera, walls, decor } = this, all = [renderer.compileAsync(scene, camera)];
    if (walls) for (const m of [walls.base, walls.light]) all.push(renderer.compileAsync(m, camera, scene));
    if (decor) for (const s of [decor.scene, decor.light.scene]) all.push(renderer.compileAsync(s, decor.camera));
    await Promise.all(all);
  }

  /** Shows or hides parts of the furnished room, from the next picture on. */
  show(parts: Parts): void {
    if (parts.walls === this.parts.walls && parts.speakers === this.parts.speakers) return;
    this.parts = parts;
    if (this.decor?.things) { this.decor.things.show(parts); this.restage(); this.renderer.shadowMap.needsUpdate = true; }
  }
  /** Draws what stays still anew, with the next picture. Not the shadows: they change only with what casts them. */
  private restage(): void { if (this.walls) this.walls.stale = true; if (this.decor) this.decor.stale = true; }
  /** The browser gave the graphics back after taking them: all that was drawn once is gone, the shadows too. */
  private restored = (): void => { this.restage(); this.renderer.shadowMap.needsUpdate = true; };

  /** Fits a picture of this size (css pixels). Returns what a logo takes there, in room units. */
  resize(eye: Eye, w: number, h: number, dpr: number, reshape = true): number {
    this.sharp = resized(this.sharp, w * h * Math.min(2, dpr) ** 2);
    this.setSharpness(dpr);
    this.renderer.setSize(w, h, false);
    eye.resize(w, h, reshape);
    const { shape } = eye, key = `${shape.w} ${shape.d} ${shape.h}`;
    if (key !== this.shaped) {
      this.shaped = key;
      this.size.value.set(shape.w, shape.h, shape.d);
      if (this.walls) {
        const { mesh, base, light } = this.walls;
        for (const m of [mesh, base, light]) m.geometry.dispose();
        mesh.geometry = base.geometry = shell(shape);
        light.geometry = shell(shape, true);
      }
      if (this.decor) {
        const { decor, renderer } = this, old: Material[] = [];
        free(decor.scene, old);
        decor.scene.clear();
        decor.scene.background = new Color(this.look.bg);
        decor.things = this.look.furnish!(decor.scene, renderer, decor.texel, shape, this.inside);
        decor.things.show(this.parts);
        if (old.length) { // the new room's materials take the old ones' shaders before those are let go: nothing is compiled again
          renderer.setRenderTarget(decor.plain);
          renderer.compile(decor.scene, decor.camera);
          renderer.setRenderTarget(null);
          old.forEach(drop);
        }
        this.paired = -1; // the new things stand apart until they are told
      }
      this.seenFrom = "";
    }
    this.restage();
    const k = eye.k * eye.now.zoom;
    return LOGO.px * k * scaleOf(k);
  }
  private seenFrom = "";
  /** Points the cameras as the eye looks. */
  private aim(eye: Eye): void {
    const { width: w, height: h, k, mx, my, now, size } = eye, key = `${k} ${mx} ${my} ${now.az} ${now.pitch} ${now.pair} ${now.inside} ${w} ${h} ${this.renderer.getPixelRatio()} ${eye.raised}`;
    if (key === this.seenFrom) return;
    this.seenFrom = key;
    const near = NEAR + (0.05 - NEAR) * now.inside, n = near / DISTANCE, { camera, decor } = this, [x, y, z] = eye.place, f = eye.ahead;
    camera.position.set(x, y, z);
    camera.lookAt(x + f[0], y + f[1], z + f[2]);
    camera.updateMatrixWorld();
    const p = camera.projectionMatrix.makePerspective((mx - (w * k) / 2) * n, (mx + (w * k) / 2) * n, (my + (h * k) / 2) * n, (my - (h * k) / 2) * n, near, FAR);
    camera.projectionMatrixInverse.copy(p).invert();
    this.px.value = k * scaleOf(eye.outside * now.zoom);
    this.inside.value = now.inside;
    this.out.value = now.inside > 0.3 ? 0 : 1;
    if (this.head) this.head.visible = !!this.out.value;
    this.rows.value.set(eye.rows);
    for (let c = 0; c < NCH; c++) this.spk.value.set([eye.at[c * 3]!, eye.at[c * 3 + 1]!, eye.at[c * 3 + 2]!, size[c]!], c * 4);
    if (this.walls) this.walls.stale = true;
    if (!decor) return;
    // whole screen pixels each, about as large in the room at every size of the picture
    const r = this.renderer.getPixelRatio(), step = Math.max(1, Math.round((0.0175 / (eye.outside * now.zoom)) * r)), cols = Math.ceil((w * r) / step), rows = Math.ceil((h * r) / step), t = (step * k) / r, left = mx - (w * k) / 2, foot = my - (h * k) / 2;
    decor.size.value = step;
    decor.texel.value = t;
    if (decor.plain.width !== cols || decor.plain.height !== rows) { decor.plain.setSize(cols, rows); decor.lit.setSize(cols, rows); }
    const o = decor.camera;
    o.position.copy(camera.position); o.quaternion.copy(camera.quaternion); o.updateMatrixWorld();
    o.projectionMatrix.makePerspective(left * n, (left + cols * t) * n, (foot + rows * t) * n, foot * n, near, FAR);
    o.projectionMatrixInverse.copy(o.projectionMatrix).invert();
    decor.light.back.multiplyMatrices(o.matrixWorld, o.projectionMatrixInverse);
    if (this.paired !== now.pair) { this.paired = now.pair; this.renderer.shadowMap.needsUpdate = true; decor.things.pair(now.pair); }
    decor.things.look(camera.position, now.inside, w / h);
    decor.stale = true;
  }
  private paired = -1;

  draw(d: Display): void {
    this.watch();
    const { bars, names, spots, rings, poles, logos, marks, lamp, hue } = this, { eye, hot } = d;
    this.aim(eye);
    d.logoSize = LOGO.px * this.px.value;
    this.declutter(d);
    for (let c = 0, n = 0; c < NCH; c++) {
      const lit = d.lit[c]!, alive = d.alive[c]! * lit, level = d.level[c]!, at = c * 4, i3 = c * 3, big = eye.size[c]!;
      let r = 0, g = 0, b = 0, sum = 1e-6;
      for (let i = 0, k = barsOf(c); i < k; i++, n++) {
        const w = d.tone[c * NB + i]!, col = this.colors[i]!;
        bars[n * 2] = d.bars[c * NB + i]!; bars[n * 2 + 1] = alive;
        r += col.r * w; g += col.g * w; b += col.b * w; sum += w;
      }
      hue.value[i3] = r / sum; hue.value[i3 + 1] = g / sum; hue.value[i3 + 2] = b / sum;
      lamp.value[at] = eye.at[i3]!; lamp.value[at + 1] = eye.at[i3 + 1]! + 0.14 + 0.3 * level * big; lamp.value[at + 2] = eye.at[i3 + 2]! + 0.1; lamp.value[at + 3] = level * level * lit * (c < 2 ? 1 : big);
      names[at] = eye.at[i3]!; names[at + 1] = eye.foot(c); names[at + 2] = eye.at[i3 + 2]!;
      names[at + 3] = this.hidden[c] ? 0 : hot?.kind === "speakers" && hot.index === c ? 2 : 0.25 + 0.75 * alive;
      // its logos in a row
      let row = 0, x = 0;
      for (let k = 0; k < SIGNS; k++) row += d.signs[c * SIGNS + k]!;
      for (let k = 0, m = c * SIGNS; k < SIGNS; k++, m++) {
        const a = d.signs[m]!;
        marks[m * 3] = k; marks[m * 3 + 1] = (x + (a - row) / 2) * 18; marks[m * 3 + 2] = this.hidden[c] ? 0 : a * (0.25 + 0.6 * alive) * (c < 2 ? 1 : big);
        x += a;
        for (let q = 0; q < 3; q++) this.markPlace[m * 3 + q] = names[at + q]!;
      }
    }
    for (let s = 0; s < SLOTS; s++) {
      const x = d.place[s * 3]!, y = d.place[s * 3 + 1]!, z = d.place[s * 3 + 2]!, a = d.drawn[s]! * d.objectLit[s]!, i = s * 4, p = s * 6;
      spots[i] = rings[i] = x; spots[i + 1] = y; spots[i + 2] = rings[i + 2] = z; spots[i + 3] = rings[i + 3] = a;
      this.glows[s * 2] = d.loud[s]!; this.glows[s * 2 + 1] = d.moving[s]!;
      this.poleTints[s * 8 + 3] = this.poleTints[s * 8 + 7] = 0.45 * a;
      logos[i] = x; logos[i + 1] = y; logos[i + 2] = z; logos[i + 3] = a * d.logo[s]! * (hot?.kind === "objects" && hot.index === s ? 1.3 : d.strength[s]!);
      this.signs[s] = Math.min(SIGN.n - 1, d.sign[s]!);
      this.wides[s] = Math.max(0.055, (d.extent[s]! * eye.shape.w * 0.8) / 2);
      poles[p] = poles[p + 3] = x; poles[p + 4] = Math.max(0, y - eye.below(x, y, z, (-LOGO.y + (LOGO.gap + LOGO.px / 2 + 2) * this.px.value) * d.logo[s]!)); poles[p + 2] = poles[p + 5] = z;
    }
    for (let c = TOP, p = SLOTS * 6, q = SLOTS * 8; c < NCH; c++, p += 6, q += 8) { // from under its name, fading on the way
      const x = eye.at[c * 3]!, y = eye.foot(c), z = eye.at[c * 3 + 2]!;
      poles[p] = poles[p + 3] = x; poles[p + 1] = 0; poles[p + 4] = Math.max(0, y - eye.below(x, y, z, 0.13 + 32 * this.px.value)); poles[p + 2] = poles[p + 5] = z;
      this.poleTints[q + 3] = 0.12 * eye.size[c]!; this.poleTints[q + 7] = 0.34 * eye.size[c]!;
    }
    this.drawTrails(d);
    for (const a of this.moved) a.needsUpdate = true;
    this.renderer.info.reset();
    this.drawWalls();
    if (this.decor) {
      const { decor, renderer } = this;
      if (decor.stale) { decor.stale = false; renderer.setRenderTarget(decor.plain); renderer.render(decor.scene, decor.camera); }
      renderer.setRenderTarget(decor.lit);
      renderer.render(decor.light.scene, decor.camera);
      renderer.setRenderTarget(null);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * From the listener's head the speakers are all round, and two names can fall in one place: the one nearer the middle of the picture stays.
   * The controls over the picture keep their places too.
   */
  private declutter(d: Display): void {
    const { eye } = d, { hidden } = this;
    hidden.fill(0);
    if (eye.now.inside < 0.5) return;
    const { width: w, height: h, k } = eye, p = [0, 0], px = this.px.value;
    const at = NAMES.map((n, c) => { eye.name(c, px, p); return { c, x: w / 2 + (p[0]! - eye.mx) / k, y: h / 2 - (p[1]! - eye.my) / k, half: n.length * 3.3 + 5 }; });
    at.sort((a, b) => Math.hypot(a.x - w / 2, a.y - h / 2) - Math.hypot(b.x - w / 2, b.y - h / 2));
    const taken = [[0, 0, 210, 52], [w / 2 - 125, h - 80, w / 2 + 125, h]];
    for (const { c, x, y, half } of at) {
      if (eye.size[c]! < 0.5) continue;
      const box = [x - half, y - 8, x + half, y + (d.signs.subarray(c * SIGNS, c * SIGNS + SIGNS).some((v) => v > 0.1) ? 26 : 8)];
      if (taken.some((q) => box[0]! < q[2]! && box[2]! > q[0]! && box[1]! < q[3]! && box[3]! > q[1]!)) hidden[c] = 1;
      else taken.push(box);
    }
  }
  private drawn = new Vector2();
  private drawWalls(): void {
    const { walls, renderer, camera, drawn } = this;
    if (!walls) return;
    const { still, glow, base, light } = walls, { x: w, y: h } = renderer.getDrawingBufferSize(drawn);
    renderer.setClearColor(this.look.bg, 0); // where there is no wall, the page's colour takes no light
    if (walls.stale) {
      walls.stale = false;
      still.setSize(w, h);
      glow.setSize(Math.ceil(w / 3), Math.ceil(h / 3));
      renderer.setRenderTarget(still);
      renderer.render(base, camera);
    }
    renderer.setRenderTarget(glow);
    renderer.render(light, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(this.look.bg, 1);
  }

  /** Counts the time between pictures, and lowers the sharpness when they are slow and that helps. */
  private watch(): void {
    const now = performance.now(), { step } = this.sharp;
    this.sharp = paced(this.sharp, now - this.last);
    this.last = now;
    if (this.sharp.step !== step) this.setSharpness(this.dpr);
  }

  private drawTrails(d: Display): void {
    const t = this.trails, next = this.trailNext;
    let o = 0;
    /** One piece from the newer place `a` to the older `b`, `x` and `y` their strengths. */
    const piece = (from: Float32Array, a: number, b: number, x: number, y: number) => {
      for (let q = 0; q < 6; q++, o++) {
        // corners new-left, new-right, old-right, new-left, old-right, old-left; an old corner looks back, so its side is turned round
        const old = q === 2 || q > 3, p = old ? b : a, n = old ? a : b, left = q === 0 || q === 3 || q === 5;
        for (let k = 0; k < 3; k++) { t[o * 3 + k] = from[p + k]!; next[o * 4 + k] = from[n + k]!; }
        next[o * 4 + 3] = (left !== old ? 1 : -1) * Math.max(1e-3, old ? y : x);
      }
    };
    for (let s = 0; s < SLOTS; s++) {
      const len = d.trailLength[s]!, m = d.moving[s]! * d.drawn[s]!;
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
    if (this.walls) { const { base, light, still, glow } = this.walls; for (const m of [base, light]) { m.geometry.dispose(); (m.material as Material).dispose(); } still.dispose(); glow.dispose(); }
    if (this.decor) { this.decor.plain.depthTexture?.dispose(); this.decor.plain.dispose(); this.decor.lit.dispose(); free(this.decor.scene); free(this.decor.light.scene); }
    free(this.scene);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.restored);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
/** Names and logos are a little smaller in a small picture. `k`: room units per css pixel, without zoom. */
const scaleOf = (k: number): number => Math.min(1, Math.max(0.82, 1 / k / 95));
/** Frees what a scene holds. With `kept`, the materials are put there instead, for the caller to drop. */
function free(scene: Scene, kept?: Material[]): void {
  scene.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    (o as DirectionalLight).shadow?.dispose();
    const x = m.material as Material | undefined;
    if (x) { if (kept) kept.push(x); else drop(x); }
  });
}
function drop(material: Material): void {
  const x = material as Material & { map?: Texture | null; gradientMap?: Texture | null };
  (material as ShaderMaterial).uniforms?.map?.value?.dispose?.();
  x.map?.dispose(); x.gradientMap?.dispose();
  x.dispose();
}
