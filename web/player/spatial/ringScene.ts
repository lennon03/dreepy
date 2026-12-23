// @ts-nocheck: the prototype as it was drawn, kept beside the other looks; see ring.ts
// A dark room that only the music lights. Every sound is a line of light: longer is louder, warm is low, cool is high.
// Each line lights the floor, the walls and the listener's head, and what it did a moment ago is still on its way across the room.
import {
  AddEquation, BufferGeometry, Color, ColorManagement, CustomBlending, CylinderGeometry, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, FloatType, FrontSide, HalfFloatType, InstancedBufferAttribute,
  InstancedBufferGeometry, LatheGeometry, LinearFilter, LinearSRGBColorSpace, Mesh, NearestFilter, OneFactor, OneMinusSrcColorFactor, PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { NCH } from "../../../shared/spatial/levels";
import { PANS } from "./display";
import { SLOTS } from "./timeline";
import { headGeometry } from "./ringHead";
ColorManagement.enabled = false;

export const ROOM = { w: 6.9, h: 2.5, d: 6.3 }, EAR = 0.98;
export const LIGHTS = NCH + SLOTS, STEPS = 160, TICK = 1 / 62.5, SPEED = 3.4; // room units a second: sound, slowed down until it can be seen
export const TUBE = 1.5, FALL = 0.62; // a line's full length on the floor and from the ceiling
const rad = (d) => (d * Math.PI) / 180;
const on = (deg, r) => ({ x: Math.sin(rad(deg)) * r * 1.06, z: -Math.cos(rad(deg)) * r });
/** Where each speaker is, in degrees from the front, and how wide its sound is drawn. The sub has no direction: it glows at the listener's feet. */
export const DIRS = [[-37, 11], [37, 11], [0, 9.5], null, [-146, 15], [146, 15], [-92, 15], [92, 15], [-46, 15], [46, 15], [-134, 15], [134, 15]];
const FLOOR = 2.35, TOP = 1.3;
export const SPEAKERS = DIRS.map((d, c) => (d ? { ...on(d[0], c < 8 ? FLOOR : TOP), y: c < 8 ? 0.02 : ROOM.h, len: c < 8 ? TUBE : -FALL } : { x: 0, z: 0, y: 0.012, len: 0.05 }));
/** The two rings of lines around the listener: at ear level and from the ceiling. `of`: how much of each speaker's power falls there. */
const ring = (n, r, from, to) => Array.from({ length: n }, (_, k) => { const a = -180 + ((k + 0.5) * 360) / n; return { ...on(a, r), y: from < 8 ? 0.02 : ROOM.h, len: from < 8 ? TUBE : -FALL, of: DIRS.map((d, c) => { if (!d || c < from || c >= to) return 0; const q = Math.abs(((a - d[0] + 540) % 360) - 180) / d[1]; return Math.exp(-0.5 * q * q); }) }; });
export const RING = [...ring(100, FLOOR, 0, 8), ...ring(48, TOP, 8, 12)];
export const ARC = Array.from({ length: PANS }, (_, n) => on((n / (PANS - 1) - 0.5) * 100, 2.5));
/** A place in the song's own room (x right, y back, z up from the ears) to ours. */
export const placeOf = (x, y, z) => [(x - 0.5) * ROOM.w * 0.78, EAR + z * (ROOM.h - EAR) * 0.8, (y - 0.5) * ROOM.d * 0.74];

const lin = (c) => { const k = new Color(c); return new Vector3(k.r ** 2.2, k.g ** 2.2, k.b ** 2.2); };
export const BANDS = ["#dc8f4a", "#e8b47c", "#f4ebde", "#c3d8df", "#93bccb"];
export const TINT = BANDS.map(lin);
const BG = lin("#121213"), f = (n) => n.toFixed(5), v3 = (v) => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`;
const COMMON = `
const vec3 BG=${v3(BG)};
float grain(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 show(vec3 c){c=c/(1.+c*.55);return pow(c,vec3(1./2.2))+(grain(gl_FragCoord.xy)-.5)/255.;}
vec3 band(float k){vec3 a=mix(${v3(TINT[0])},${v3(TINT[1])},clamp(k,0.,1.));a=mix(a,${v3(TINT[2])},clamp(k-1.,0.,1.));a=mix(a,${v3(TINT[3])},clamp(k-2.,0.,1.));return mix(a,${v3(TINT[4])},clamp(k-3.,0.,1.));}`;
// the light that reaches a point: from the nearest part of each line, shaded by the head, as the line was when it set out
const LIT = `
#define N ${LIGHTS}
uniform vec4 foot[N];uniform vec3 now[N];uniform float on[N];uniform sampler2D past;
const vec3 HEAD=vec3(0.,${f(EAR + 0.02)},0.);
float shade(vec3 p,vec3 d,float far){vec3 o=p-HEAD;float b=dot(o,d);if(b>0.||-b>far)return 1.;return mix(1.,smoothstep(-.09,.16,length(o-d*b)-.2),.93);}
vec3 light(vec3 p,vec3 n,bool shadow,float wrap,float ring){
  vec3 sum=vec3(0.);
  for(int i=0;i<N;i++){
    vec4 e=foot[i];float len=e.w;if(len==0.||on[i]==0.)continue;
    float y=clamp(p.y,min(e.y,e.y+len),max(e.y,e.y+len));vec3 a=vec3(e.x,mix(y,e.y+len*.5,.35),e.z)-p;
    float d=length(a),q=max(0.,(dot(n,a)/d+wrap)/(1.+wrap));
    vec3 then=texture2D(past,vec2((d/${f(SPEED * TICK)}+.5)/${f(STEPS)},(float(i)+.5)/float(N))).rgb;
    float s=shadow?shade(p,a/d,d):1.;
    sum+=(now[i]*.30/(.16+d*d)+then*ring/(.7+d*d*.34))*q*s*on[i];
  }
  return sum;}`;
const FULL = "varying vec2 u;void main(){u=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}";
const CELL = 128; // the light is soft: no more points are needed
const add = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor };

export class Room {
  constructor(canvas) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.debug.checkShaderErrors = typeof DREEPY_BUILT === "undefined"; // see scene.ts
    this.renderer.setClearColor("#121213", 1);
    this.renderer.info.autoReset = false;
    this.camera = new PerspectiveCamera(34, 1, 0.05, 60);
    this.scene = new Scene();
    this.pastData = new Float32Array(STEPS * LIGHTS * 4); // what each light was, tick by tick: x is how long ago
    this.past = new DataTexture(this.pastData, STEPS, LIGHTS, RGBAFormat, FloatType);
    this.past.magFilter = this.past.minFilter = this.renderer.getContext().getExtension("OES_texture_float_linear") ? LinearFilter : NearestFilter;
    this.foot = Array.from({ length: LIGHTS }, () => new Vector4());
    this.now = Array.from({ length: LIGHTS }, () => new Vector3());
    this.on = new Float32Array(LIGHTS).fill(1); // all of it, or less while others are heard alone
    this.lit = { foot: { value: this.foot }, now: { value: this.now }, on: { value: this.on }, past: { value: this.past } };
    this.sub = { value: 0 };
    this.lamp(); this.shell(); this.listener(); this.tubes();
  }
  put(m, order) { m.renderOrder = order; m.frustumCulled = false; this.scene.add(m); return m; }

  /** The light on the six faces of the room, in one small picture. */
  lamp() {
    this.map = new WebGLRenderTarget(CELL * 3, CELL * 2, { type: HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.mapScene = new Scene();
    const m = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.lit, depthTest: false, depthWrite: false, vertexShader: FULL,
      fragmentShader: `varying vec2 u;${LIT}
      void main(){vec2 g=u*vec2(3.,2.),c=floor(g),q=((fract(g)*${f(CELL)}-.5)/${f(CELL - 1)})*2.-1.;int i=int(c.x+c.y*3.);vec3 r=vec3(${f(ROOM.w / 2)},${f(ROOM.h)},${f(ROOM.d / 2)}),p,n;float h=(q.y*.5+.5)*r.y;
        if(i==0){p=vec3(q.x*r.x,0.,q.y*r.z);n=vec3(0.,1.,0.);}else if(i==1){p=vec3(q.x*r.x,r.y,q.y*r.z);n=vec3(0.,-1.,0.);}
        else if(i==2){p=vec3(q.x*r.x,h,-r.z);n=vec3(0.,0.,1.);}else if(i==3){p=vec3(q.x*r.x,h,r.z);n=vec3(0.,0.,-1.);}
        else if(i==4){p=vec3(-r.x,h,q.x*r.z);n=vec3(1.,0.,0.);}else{p=vec3(r.x,h,q.x*r.z);n=vec3(-1.,0.,0.);}
        if(dot(cameraPosition-p,n)<=0.){gl_FragColor=vec4(0.);return;} // the shell does not show this face from here
        vec3 l=light(p,n,true,.12,1.);
        if(i==0)l*=mix(.25,1.,smoothstep(.12,.5,length(p.xz)));
        vec2 e=(1.-abs(q))*(i<2?r.xz:i<4?r.xy*vec2(1.,.5):r.zy*vec2(1.,.5));l*=(1.-.45*exp(-e.x*5.))*(1.-.45*exp(-e.y*5.));
        gl_FragColor=vec4(l,1.);}`,
    }));
    m.frustumCulled = false;
    this.mapScene.add(m);
  }
  shell() {
    const { w, h, d } = ROOM, x = w / 2, z = d / 2, pos = [], uv = [], nor = [];
    const face = (i, a, b, c, e, n) => { for (const [p, s, t] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [e, 0, 1]]) { pos.push(...p); uv.push(i % 3, Math.floor(i / 3), s, t); nor.push(...n); } };
    face(0, [-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [0, 1, 0]);
    face(1, [-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z], [0, -1, 0]);
    face(2, [-x, 0, -z], [x, 0, -z], [x, h, -z], [-x, h, -z], [0, 0, 1]);
    face(3, [-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z], [0, 0, -1]);
    face(4, [-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z], [1, 0, 0]);
    face(5, [x, 0, -z], [x, 0, z], [x, h, z], [x, h, -z], [-1, 0, 0]);
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("at", new Float32BufferAttribute(uv, 4)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
    this.put(new Mesh(g, new ShaderMaterial({
      side: DoubleSide, depthWrite: false, uniforms: { map: { value: this.map.texture }, sub: this.sub }, // `sub`: how loud it is
      // a face seen from behind is not drawn at all, rather than thrown away pixel by pixel
      vertexShader: "attribute vec4 at;varying vec4 a;varying vec3 p,n;void main(){a=at;p=position;n=normal;gl_Position=dot(cameraPosition-position,normal)>0.?projectionMatrix*viewMatrix*vec4(position,1.):vec4(2.,2.,2.,1.);}",
      fragmentShader: `uniform sampler2D map;uniform float sub;varying vec4 a;varying vec3 p,n;${COMMON}
      void main(){vec3 v=normalize(cameraPosition-p);float s=dot(v,n);
        float edge=n.y>.5?1.-smoothstep(.76,1.,length(p.xz/vec2(${f(ROOM.w / 2)},${f(ROOM.d / 2)}))):n.y<-.5?1.:(1.-smoothstep(1.7,3.2,abs(n.x)>.5?abs(p.z):abs(p.x)))*(1.-smoothstep(.25,.98,p.y/${f(ROOM.h)}));
        vec3 l=texture2D(map,(a.xy+(a.zw*${f(CELL - 1)}+.5)/${f(CELL)})/vec2(3.,2.)).rgb;
        float k=step(.5,n.y)*.62+(1.-abs(n.y))*.5+step(n.y,-.5)*.3;
        if(n.y>.5){float r=length(p.xz)-.36,w=.006+.012*sub;l+=band(0.)*sub*(2.6*exp(-r*r/(w*w))+.5*exp(-abs(r)*9.));}
        float in_=step(cameraPosition.y,1.2)*step(length(cameraPosition),2.);k*=1.-.62*in_;
        gl_FragColor=vec4(show(BG+l*k*mix(1.,edge,1.-in_)*mix(1.-smoothstep(-2.4,.9,dot(p.xz,normalize(cameraPosition.xz+1e-4)))*.97,1.,max(in_,step(.5,n.y)))*smoothstep(0.,.3,s)),1.);}`,
    })), 0);
  }
  listener() {
    const size = 0.62;
    const mat = (head) => new ShaderMaterial({
      uniforms: this.lit, side: head ? FrontSide : DoubleSide, // the head is closed: its far side is not worth working out
      vertexShader: "varying vec3 p,n;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;n=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}",
      fragmentShader: `varying vec3 p,n;${COMMON}${LIT}
      void main(){if(smoothstep(.8,1.5,distance(cameraPosition,p))<=grain(gl_FragCoord.xy))discard;vec3 m=normalize(n),v=normalize(cameraPosition-p);${head ? "" : "if(dot(m,v)<0.)m=-m;"}
        vec3 l=light(p,m,false,${head ? ".08" : ".05"},1.6),r=reflect(-v,m),s=vec3(0.);float rim=pow(1.-max(0.,dot(m,v)),3.5);
        for(int i=0;i<N;i++){vec4 e=foot[i];if(e.w==0.)continue;vec3 a=vec3(e.x,clamp(p.y+r.y*length(e.xz-p.xz),min(e.y,e.y+e.w),max(e.y,e.y+e.w)),e.z)-p;float d=length(a);s+=now[i]*on[i]*(rim*.75*max(0.,dot(-v,a/d)+.1)+.16*pow(max(0.,dot(r,a/d)),${head ? "26." : "60."}))/(.5+d*d*.3);}
        gl_FragColor=vec4(show(BG*${head ? "1." : "1."}+l*${head ? ".95" : ".3"}+s),1.);}`,
    });
    const head = this.put(new Mesh(headGeometry(56), mat(true)), 1); // a few pixels a triangle
    head.scale.setScalar(size); head.position.y = EAR + 0.02 * size;
    const y = head.position.y - 0.66 * size;
    [[[0, 0.018], [0.27, 0.018], [0.275, 0.012], [0.275, 0]], [[0.018, 0.02], [0.018, y - 0.045], [0.12, y - 0.03], [0.128, y - 0.02], [0.128, y + 0.004], [0, y + 0.004]]]
      .map((q) => this.put(new Mesh(new LatheGeometry(q.map((a) => new Vector2(...a)), 48), mat(false)), 1));
  }
  /** Lines of light: two rings for the speakers, one per object, 49 across the stage of a stereo song. Drawn as tubes, their glow, and their reflection. */
  tubes() {
    const n = (this.count = RING.length + SLOTS + PANS), attr = () => new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage);
    this.base = attr(); // foot, signed full length
    this.val = attr(); // how much of it is lit, brightness, radius, 0: not there, 2: hangs in the air
    this.tone = attr(); // where the bands end up the line; x < 0: one band all the way, -1 - band
    const from = (src) => { const g = new InstancedBufferGeometry(); g.index = src.index; for (const k of ["position", "normal"]) g.setAttribute(k, src.attributes[k]); g.setAttribute("base", this.base); g.setAttribute("val", this.val); g.setAttribute("tone", this.tone); g.instanceCount = n; return g; };
    const VARY = "attribute vec4 base,val,tone;varying vec4 t;varying vec3 k;varying float h;float near(vec2 c){return 1.-.6*smoothstep(-.2,.9,dot(base.xz,c)/2.35)*smoothstep(3.,5.,length(cameraPosition))*step(val.w,1.5);}"; // the near side steps back
    const COLOR = `varying vec4 t;varying vec3 k;varying float h;${COMMON}
      vec3 hue(float y){if(t.x<0.)return band(-1.-t.x);vec4 s=smoothstep(t-.09,t+.09,vec4(clamp(y,0.,1.)));return band(s.x+s.y+s.z+s.w);}`;
    this.put(new Mesh(from(new CylinderGeometry(1, 1, 1, 14, 1).translate(0, 0.5, 0)), new ShaderMaterial({
      vertexShader: `${VARY}varying vec3 n,v;varying float away;void main(){vec2 c=normalize(cameraPosition.xz+1e-4);away=near(c);t=tone;k=val.xyz;h=position.y;n=normal;float r=val.z*min(1.,val.w);vec3 p=base.xyz+vec3(position.x*r,position.y*base.w,position.z*r);v=cameraPosition-p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      side: DoubleSide,
      fragmentShader: `${COLOR}varying vec3 n,v;varying float away;void main(){if(abs(n.y)>.5&&h>k.x)discard;float s=abs(dot(normalize(n.xz+1e-5),normalize(v.xz))),w=fwidth(h)+.004,on=smoothstep(k.x+w,k.x-w,h)*step(.004,k.x);
        vec3 c=hue(h/max(k.x,.001)),lamp=mix(c,vec3(1.,.98,.95),.06+.6*pow(s,3.)*k.y)*mix(.26,2.9,k.y)*(.35+.65*s)*away;float edge=pow(1.-s,3.);
        gl_FragColor=vec4(show(mix(vec3(.16),lamp,on)),mix(.16*smoothstep(.93,.99,s)+.05*edge,1.,on));}`, transparent: true, depthWrite: false,
    })), 2);
    // around the line, and its picture in the floor: a soft shape along the line, seen flat
    const soft = (mirror) => new ShaderMaterial({
      ...add,
      vertexShader: `${VARY}varying vec2 q;varying float len,R;varying vec3 w;varying float away;void main(){away=near(normalize(cameraPosition.xz+1e-4));t=tone;k=val.xyz;float up=${mirror ? "-1." : "1."};vec3 a=vec3(base.x,base.y*up,base.z),b=a+vec3(0.,base.w*val.x*up,0.);
        vec4 A=viewMatrix*vec4(a,1.),B=viewMatrix*vec4(b,1.);vec2 d=B.xy-A.xy;len=length(d);vec2 y=len>1e-4?d/len:vec2(0.,1.),x=vec2(y.y,-y.x);R=${mirror ? ".13" : ".17"}*step(.004,val.x)*min(1.,val.w)${mirror ? "*step(0.,base.w)*step(val.w,1.5)" : ""};
        q=vec2(position.x*R,mix(-R,len+R,position.y*.5+.5));vec4 p=mix(A,B,clamp(q.y/max(len,1e-4),0.,1.));p.xy=A.xy+x*q.x+y*q.y;h=0.;
        w=cameraPosition+transpose(mat3(viewMatrix))*p.xyz;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `${COLOR}varying vec2 q;varying float len,R;varying vec3 w;varying float away;void main(){float y=clamp(q.y,0.,len),a;
        ${mirror
          ? `vec3 r=w-cameraPosition;float s=-cameraPosition.y/r.y;vec3 g=cameraPosition+r*s;if(r.y>=0.||s>1.||abs(g.x)>${f(ROOM.w / 2)}||abs(g.z)>${f(ROOM.d / 2)})discard;
             float up=max(0.,q.y)/max(len,1e-3)*k.x,b=.018+.055*up,d=q.x/b;a=exp(-d*d)*smoothstep(-.03,.03,q.y)*smoothstep(len+.05,len-.05,q.y)*(1.-up*.75)/(1.+up*3.)*(.12+.4*pow(1.-abs(normalize(r).y),4.))*(1.-smoothstep(.76,1.,length(g.xz/vec2(${f(ROOM.w / 2)},${f(ROOM.d / 2)}))));`
          : "float d=length(vec2(q.x,q.y-y));a=pow(max(0.,1.-d/R),2.2)*.5;"}
        gl_FragColor=vec4(pow(hue(y/max(len,1e-3)),vec3(1./2.2))*a*away*away*mix(.25,1.,k.y)*step(.02,k.y)+(grain(gl_FragCoord.xy)-.5)/400.*step(.002,a),0.);}`,
    });
    this.put(new Mesh(from(new PlaneGeometry(2, 2)), soft(true)), 3);
    this.put(new Mesh(from(new PlaneGeometry(2, 2)), soft(false)), 4);
    // a hairline from a sound in the air down to the floor
    this.put(new Mesh(from(new CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0)), new ShaderMaterial({
      ...add, vertexShader: "attribute vec4 base,val;varying float a,y;void main(){float on=step(1.5,val.w)*.0035;a=val.y;y=position.y;gl_Position=projectionMatrix*viewMatrix*vec4(base.x+position.x*on,base.y*position.y*step(.001,on),base.z+position.z*on,1.);}",
      fragmentShader: "varying float a,y;void main(){gl_FragColor=vec4(vec3(.17+.16*y)*min(1.,a*2.),0.);}",
    })), 3);
  }

  /** Has the shaders compiled before the first picture, as the other looks do. */
  warm() { return Promise.all([this.renderer.compileAsync(this.scene, this.camera), this.renderer.compileAsync(this.mapScene, this.camera)]); }
  resize(w, h, dpr) { this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; }
  draw() {
    for (const a of [this.base, this.val, this.tone, this.past]) a.needsUpdate = true;
    this.renderer.info.reset();
    this.renderer.setRenderTarget(this.map); this.renderer.render(this.mapScene, this.camera);
    this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.mapScene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.map.dispose(); this.past.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
