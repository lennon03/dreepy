// @ts-nocheck
// The Ring look of the Spatial audio view: a dark room that only the music lights, first drawn as a prototype for the audit. The values are
// monitor.svelte.ts's; this file turns them into light and names. SpatialView.svelte mounts it.
import { theatre } from "../theatre/state.svelte";
import { Vector3 } from "three";
import { NB, NCH } from "../../../shared/spatial/levels";
import { player } from "../../core";
import { KIND_SIGNS } from "./colors";
import { PANS, SIGNS } from "./display";
import { hearPart, LONG } from "./isolate.svelte";
import { monitor } from "./monitor.svelte";
import { ARC, BANDS, FALL, LIGHTS, placeOf, RING, Room, SPEAKERS, STEPS, TICK, TINT, TUBE } from "./ringScene";
import { RING_FRESH, ringPaced } from "./sharpness";
import { SLOTS } from "./timeline";

const EAR = [[170, 120, 60, 0, 0], [130, 170, 150, 60, 0], [60, 150, 170, 130, 60], [60, 140, 170, 140, 100], [0, 20, 60, 120, 170], [140, 165, 160, 140, 140]]; // by kind
let kept = RING_FRESH.sharp; // where it was last: it starts there when opened again
export function mount(box, first, steer) {
const D = monitor.display, earBands = (s) => EAR[D.kind[s]];
box.innerHTML = '<canvas tabindex="0" aria-label="The room. Drag or use the arrow keys to look around."></canvas><div class="names"></div><div class="card"></div>';
const [canvas, names, card] = box.children, room = new Room(canvas), calm = matchMedia("(prefers-reduced-motion: reduce)");
let spot = first, playing = false, id = null, song = "spatial";
const pick = (kind, i, more) => { if (kind !== "part") { hearPart(kind === "object" ? "objects" : "speakers", i, more); wake(); } };
const RANGE = 50, clamp = (x) => Math.min(1, Math.max(0, x));
const power = new Float32Array(NCH * NB), { bars, level, loud, at: oat, stage: pow } = D;
const arc = new Float32Array(PANS), cuts = new Float32Array(PANS * 4), slow = new Float32Array(LIGHTS), glow = new Float32Array(LIGHTS);
const crown = new Float32Array(RING.length), share = new Float32Array(RING.length * 4), sum5 = new Float32Array(NB), rise = new Float32Array(16).fill(0.6), fade = new Float32Array(NCH);
const lit = new Float32Array(LIGHTS + PANS).fill(1);
const wants = (i) => (song === "stereo" || i >= LIGHTS ? 1 : (i < NCH ? D.lit[i] : D.objectLit[i - NCH]) === 1 ? 1 : 0);
const own = (p) => (p.kind === "part" ? 1 : wants(p.kind === "speaker" ? p.i : NCH + p.i));
const partOf = (n) => (n < PANS * 0.36 ? 0 : n > PANS * 0.64 - 1 ? 2 : 1);

const mixed = new Vector3();
/** Its colour, from how much each band holds. */
function tint(get) { let sum = 1e-6; mixed.set(0, 0, 0); for (let b = 0; b < NB; b++) { const w = get(b); mixed.addScaledVector(TINT[b], w); sum += w; } return mixed.multiplyScalar(1 / sum); }
const follow = (from, to, dt, up = 0.03, down = 0.22) => from + (to - from) * (1 - Math.exp(-dt / (calm.matches ? 1 : to > from ? up : down)));

let hush = 0, heard = false; // the song moved on
function light(i, l, dt, colour, x, y, z, len) {
  const hit = Math.max(0, l - glow[i]) / Math.max(dt, 0.004), fast = l ** 6 * 0.16 + Math.min(1.8, hit * 0.42) * l ** 6, e = slow[i] = follow(slow[i], l ** 4.5, dt, 0.2, 0.45);
  glow[i] = l;
  room.foot[i].set(x, y, z, len);
  room.now[i].copy(colour).multiplyScalar(e * 0.8 + l ** 6 * 0.8);
  room.on[i] = lit[i] * (1 + 1.4 * hush); // the eye gets used to the dark
  if (!heard) return;
  const row = i * STEPS * 4, a = room.pastData;
  a[row] = colour.x * fast; a[row + 1] = colour.y * fast; a[row + 2] = colour.z * fast;
}
let due = 0, peak = 0;
function hear(dt) {
  if (playing) for (due += dt; due >= TICK; due -= TICK) { const a = room.pastData; for (let i = 0; i < LIGHTS; i++) { const r = i * STEPS * 4; a.copyWithin(r + 4, r, r + (STEPS - 1) * 4); } }
  if (song === "spatial") { for (let i = 0; i < power.length; i++) power[i] = bars[i] > 0.001 ? 10 ** (((bars[i] - 1) * RANGE + 1) / 10) : 0; return; }
  if (!playing) return;
  let most = 0;
  for (let n = 0; n < PANS; n++) { let sum = 0; for (let b = 0; b < NB; b++) sum += pow[n * NB + b]; most = Math.max(most, sum); }
  peak = Math.max(most, peak * Math.exp(-dt / 12), 1e-7);
  for (let n = 0; n < PANS; n++) {
    let sum = 1e-12; for (let b = 0; b < NB; b++) sum += pow[n * NB + b];
    arc[n] = follow(arc[n], clamp(1 + (10 * Math.log10(sum / peak) - 1) / 36), dt);
    let part = 0; for (let b = 0; b < 4; b++) { part += pow[n * NB + b] / sum; cuts[n * 4 + b] = follow(cuts[n * 4 + b], part, dt, 0.12, 0.12); }
  }
}
function write(dt) {
  for (let i = 0; i < lit.length; i++) { const w = wants(i), was = lit[i]; lit[i] = Math.abs(w - was) < 0.004 ? w : was + (w - was) * (1 - Math.exp(-dt / 0.12)); }
  hush = 1 - Math.min(...lit);
  for (let c = 0; c < NCH; c++) rise[c] = follow(rise[c], level[c], dt, 0.5, 1.6);
  for (let i = 0; i < 3; i++) { let m = 0; for (let n = 0; n < PANS; n++) if (partOf(n) === i) m = Math.max(m, arc[n]); rise[12 + i] = follow(rise[12 + i], m, dt, 0.5, 1.6); }
  const { base, val, tone } = room; let n = 0;
  const tube = (x, y, z, len, on, bright, r, there, a, b = 0, c = 0, d = 0) => { base.setXYZW(n, x, y, z, len); val.setXYZW(n, on, bright, r, there); tone.setXYZW(n, a, b, c, d); n++; };
  const spatial = song === "spatial";
  for (let c = 0; c < NCH; c++) fade[c] = lit[c] ? 10 ** ((lit[c] - 1) * 5) : 0; // evenly in dB
  if (spatial) for (let c = 0; c < NCH; c++) light(c, level[c], dt, tint((b) => bars[c * NB + b] ** 4), SPEAKERS[c].x, SPEAKERS[c].y, SPEAKERS[c].z, SPEAKERS[c].len * Math.max(0.05, level[c]));
  RING.forEach((p, k) => {
    if (spatial) {
      sum5.fill(0); let sum = 1e-9;
      for (let c = 0; c < NCH; c++) if (p.of[c] > 1e-5) for (let b = 0; b < NB; b++) { const w = p.of[c] * fade[c] * power[c * NB + b]; sum5[b] += w; sum += w; }
      crown[k] = clamp(1 + (10 * Math.log10(sum) - 1) / RANGE);
      let part = 0; for (let b = 0; b < 4; b++) { part += sum5[b] / sum; share[k * 4 + b] = part; }
    }
    const v = crown[k];
    tube(p.x, p.y, p.z, p.len, v, 0.04 + 0.96 * v ** 3.5, 0.008 + 0.0105 * v * v, spatial ? 1 : 0, ...share.subarray(k * 4, k * 4 + 4));
  });
  room.sub.value = spatial ? level[3] ** 3 * lit[3] : 0;
  for (let s = 0; s < SLOTS; s++) {
    const i = NCH + s, free = spatial && D.home[s] < 0 && D.drawn[s] > 0.05, l = free ? loud[s] : 0, ear = earBands(s), [x, y, z] = placeOf(oat[s * 3], oat[s * 3 + 1], oat[s * 3 + 2]), len = l > 0.01 ? 0.06 + 0.5 * l * l : 0;
    let most = 0; for (let b = 1; b < NB; b++) if (ear[b] > ear[most]) most = b;
    tube(x, y - len / 2, z, len, len && lit[i] > 0.02 ? 1 : 0, (0.3 + 0.7 * l) * lit[i], 0.017, len ? 2 : 0, -1 - most);
    if (free) light(i, l * 0.9, dt, tint((b) => (ear[b] / 170) ** 3), x, y - len / 2, z, len || 0.001); else room.foot[i].w = 0;
  }
  const H = TUBE;
  ARC.forEach((p, k) => tube(p.x, 0.02, p.z, H, spatial ? 0 : arc[k] * lit[LIGHTS + k], 0.15 + 0.85 * arc[k] ** 3, 0.017, spatial ? 0 : 1, ...cuts.subarray(k * 4, k * 4 + 4)));
  if (!spatial) for (let i = 0; i < NCH; i++) {
    const a = Math.round((i * PANS) / NCH), z = Math.round(((i + 1) * PANS) / NCH), mid = ARC[Math.floor((a + z) / 2)], sums = [0, 0, 0, 0, 0]; let l = 0;
    for (let k = a; k < z; k++) { l = Math.max(l, arc[k]); for (let b = 0; b < NB; b++) sums[b] += pow[k * NB + b] / (peak || 1); }
    light(i, l * 0.93, dt, tint((b) => Math.sqrt(sums[b])), mid.x, 0.02, mid.z, H * Math.max(0.03, l));
  }
}

// ---- where it is seen from ----
const tall = () => box.clientWidth < box.clientHeight * 0.8;
const SPOTS = {
  room: () => ({ yaw: tall() ? 0.24 : 0.34, pitch: tall() ? 0.6 : 0.34, fov: 30, at: [0, 0.98, 0], in: 0 }),
  listener: () => ({ yaw: 0, pitch: -0.13, fov: tall() ? 96 : 76, at: [0, 1.0, 0.3], in: 1 }),
  above: () => ({ yaw: 0, pitch: 1.36, fov: 30, at: [0, 0.4, 0], in: 0 }),
};
const eye = { yaw: 0, pitch: 0, fov: 30, at: [0, 1, 0], in: 0 };
let from = null, to = null, way = 1, turnTo = 0, tiltTo = 0, drift = 0, held = false;
let head = null; // while the listener's head is turned by hand: the view from it looks the same way
const faced = (name) => (name === "listener" && head ? { ...SPOTS[name](), yaw: (-head.yaw * Math.PI) / 180, pitch: SPOTS[name]().pitch - (head.pitch * Math.PI) / 180 } : SPOTS[name]());
function face(pose) {
  if (!pose && !head) return;
  head = pose;
  if (spot !== "listener") return;
  if (way < 1) land();
  const at = faced(spot), off = at.yaw - turnTo;
  turnTo += Math.atan2(Math.sin(off), Math.cos(off)); tiltTo = at.pitch; wake();
}
function go(name, now = false) {
  spot = name; to = faced(name); from = { ...eye, at: [...eye.at] };
  from.yaw = Math.atan2(Math.sin(from.yaw), Math.cos(from.yaw)); way = now || calm.matches ? 1 : 0;
  if (way) land();
  wake();
}
function land() { Object.assign(eye, to, { at: [...to.at] }); turnTo = eye.yaw; tiltTo = eye.pitch; way = 1; }
const dir = new Vector3(), right = new Vector3(), up = new Vector3(), UP = new Vector3(0, 1, 0);
const EDGE = RING.map((p) => [p.x, p.len > 0 ? 1.15 : 2.5, p.z]).concat(RING.filter((p) => p.len > 0).map((p) => [p.x * 1.04, -0.3, p.z * 1.04]));
function aim(yaw, pitch) {
  const cam = room.camera, tan = Math.tan((eye.fov * Math.PI) / 360);
  dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  right.crossVectors(UP, dir).normalize(); up.crossVectors(dir, right);
  let far = 0; // as near as the speakers allow
  for (const p of EDGE) { const x = p[0] - eye.at[0], y = p[1] - eye.at[1], z = p[2] - eye.at[2], d = x * dir.x + y * dir.y + z * dir.z; far = Math.max(far, d + Math.abs(x * right.x + z * right.z) / (tan * cam.aspect * 0.94), d + Math.abs(x * up.x + y * up.y + z * up.z) / (tan * 0.88)); }
  const dist = far * (1 - eye.in) + 0.01;
  cam.position.set(eye.at[0] + dir.x * dist, eye.at[1] + dir.y * dist, eye.at[2] + dir.z * dist);
  cam.fov = eye.fov; cam.up.copy(UP); cam.lookAt(...eye.at); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
function look(dt) {
  let moving = false;
  if (way < 1) {
    way = Math.min(1, way + dt / 1.6); const k = way * way * way * (way * (6 * way - 15) + 10), m = (a, b) => a + (b - a) * k;
    eye.yaw = m(from.yaw, to.yaw); eye.pitch = m(from.pitch, to.pitch); eye.fov = m(from.fov, to.fov); eye.in = m(from.in, to.in); eye.at = from.at.map((a, i) => m(a, to.at[i]));
    if (way === 1) land(); moving = true;
  } else {
    const k = calm.matches ? 1 : 1 - Math.exp(-dt / 0.09), a = turnTo - eye.yaw, b = tiltTo - eye.pitch;
    eye.yaw += a * k; eye.pitch += b * k; moving = Math.abs(a) + Math.abs(b) > 5e-4;
  }
  if (playing && !held && !calm.matches) drift += dt;
  const sway = calm.matches ? 0 : 1 - eye.in * 0.6;
  aim(eye.yaw + 0.075 * Math.sin(drift * 0.16) * sway, eye.pitch + 0.02 * Math.sin(drift * 0.11) * sway);
  return moving;
}

// ---- names in place ----
const parts = [];
function label(kind, i, what, where) {
  const el = document.createElement("button"); el.className = `name ${kind}`;
  el.innerHTML = (what ? `<b>${what}</b>` : "") + (where ?? "");
  el.setAttribute("aria-label", `Hear only ${[what, where].filter(Boolean).join(", ")}`);
  names.append(el);
  const p = { kind, i, el, what, where, shown: false, w: 0, h: 0, x: 0, y: 0 };
  el.onclick = (e) => pick(kind, i, e.shiftKey || e.ctrlKey || e.metaKey);
  el.onpointerenter = el.onfocus = () => { over = p; wake(); };
  el.onpointerleave = el.onblur = () => { if (over === p) over = null; wake(); };
  parts.push(p);
}
let over = null;
function rename() {
  names.textContent = ""; parts.length = 0; over = null;
  if (song === "stereo") ["Left", "Middle", "Right"].forEach((n, i) => label("part", i, "", n));
  else { for (let s = 0; s < SLOTS; s++) label("object", s, "", ""); for (const c of [2, 0, 1, 8, 9, 6, 7, 4, 5, 3, 10, 11]) label("speaker", c, "", LONG[c]); }
}
/** What stands on a speaker, or what an object carries, changes with the song. */
function reword(p) {
  const what = p.kind === "object" ? KIND_SIGNS[D.kind[p.i]]?.name ?? `Object ${p.i}` : p.kind === "speaker" ? KIND_SIGNS.filter((_, k) => D.signs[p.i * SIGNS + k] > 0.5).map((k, i) => (i ? k.name.toLowerCase() : k.name)).join(", ") : "";
  if (what === p.what) return;
  p.what = what; p.w = p.h = 0; shownFor = null;
  p.el.innerHTML = (what ? `<b>${what}</b>` : "") + p.where;
  p.el.setAttribute("aria-label", `Hear only ${[what, p.where].filter(Boolean).join(", ")}`);
}
const at = new Vector3();
function anchor(p) {
  const above = spot === "above";
  if (p.kind === "part") { const q = ARC[[7, 24, 41][p.i]]; return at.set(q.x, above ? 0 : TUBE * rise[p.i + 12] + 0.2, q.z); }
  if (p.kind === "object") { const [x, y, z] = placeOf(oat[p.i * 3], oat[p.i * 3 + 1], oat[p.i * 3 + 2]), l = loud[p.i]; return at.set(x, y + (0.06 + 0.5 * l * l) / 2 + 0.14, z); }
  const q = SPEAKERS[p.i]; if (p.i === 3) return at.set(0, 0, 0.52);
  const near = eye.in > 0.5 || above ? 0 : (q.x * Math.sin(eye.yaw) + q.z * Math.cos(eye.yaw)) / 2.35, side = eye.in > 0.5 || above ? 0 : (q.x * Math.cos(eye.yaw) - q.z * Math.sin(eye.yaw)) / 2.35;
  if (p.i < 8 && near > 0.45) return at.set(q.x * 1.1, -0.2, q.z * 1.1);
  const out = above ? 0.8 : 1 + 0.2 * Math.max(0, Math.abs(side) - 0.75) * 4 * (near > -0.45 ? 1 : 0);
  return p.i < 8 ? at.set(q.x * out, above ? 0 : TUBE * rise[p.i] + 0.24, q.z * out) : at.set(q.x, eye.in > 0.5 ? q.y - FALL - 0.12 : above ? 1.6 : q.y + 0.2, q.z);
}
const heardOf = (p) => (p.kind === "object" ? (D.home[p.i] < 0 && D.drawn[p.i] > 0.05 ? loud[p.i] : 0) : p.kind === "speaker" ? level[p.i] : 1);
const ASIDE = [[0, 0], [26, 0], [-26, 0], [0, -24]];
function place() {
  const W = box.clientWidth, H = box.clientHeight, taken = [];
  const solo = lit.some((v) => v < 1);
  for (const p of parts) {
    reword(p); anchor(p); const back = at.clone().applyMatrix4(room.camera.matrixWorldInverse).z > -0.1; at.project(room.camera);
    p.w ||= p.el.offsetWidth; p.h ||= p.el.offsetHeight;
    let X = ((at.x + 1) / 2) * W; const Y = ((1 - at.y) / 2) * H, slack = p.shown ? -3 : 2, chosen = solo && own(p) === 1;
    // from outside, a name at the ring's left or right end stands beyond it, not half on its lines, as far as the picture has room
    if (p.kind === "speaker" && p.i < 8 && eye.in < 0.5 && spot !== "above") {
      const q = SPEAKERS[p.i], near = (q.x * Math.sin(eye.yaw) + q.z * Math.cos(eye.yaw)) / 2.35, side = (q.x * Math.cos(eye.yaw) - q.z * Math.sin(eye.yaw)) / 2.35;
      if (near <= 0.45 && Math.abs(side) > 0.75) X = Math.min(W - p.w / 2 - 3, Math.max(p.w / 2 + 3, X + Math.sign(X - W / 2) * (p.w / 2 + 8)));
    }
    let x = X, y = Y, l = 0, u = 0, fits = false;
    if (!back && heardOf(p) > 0.02) for (const k of [p.way ?? 0, 0, 1, 2, 3]) { // a little aside when something else is there
      const [dx, dy] = ASIDE[k]; x = X + dx; y = Y + dy; l = x - p.w / 2; u = y - p.h / 2;
      fits = l > 2 && l + p.w < W - 2 && u > 2 && u + p.h < H - 2 && !taken.some((q) => l < q.r + slack && l + p.w > q.l - slack && u < q.b + slack && u + p.h > q.u - slack);
      if (fits) { p.way = k; break; }
    }
    if (!fits) { x = X; y = Y; l = x - p.w / 2; u = y - p.h / 2; }
    if (fits || p === over) taken.push({ l, r: l + p.w, u, b: u + p.h });
    p.shown = fits || p === over; p.x = x; p.y = y;
    p.el.classList.toggle("on", p.shown); p.el.classList.toggle("dim", p.shown && !!solo && !chosen); p.el.classList.toggle("only", !!chosen);
    p.px = p.px === undefined || !p.was ? l : p.px + (l - p.px) * 0.25; p.was = p.shown;
    if (!playing && !held && way === 1) p.px = l;
    p.el.style.transform = `translate(${p.px.toFixed(1)}px,${u.toFixed(1)}px)`;
  }
  card.classList.toggle("on", !!over && !held);
  if (over) detail(over, W, H);
}
let shownFor = null;
function detail(p, W, H) {
  if (shownFor !== p) {
    shownFor = p;
    card.innerHTML = `<strong>${p.what || p.where}</strong>${p.what && p.where ? `<span>${p.where}</span>` : ""}<div class="meter">${BANDS.map((c) => `<i style="background:${c}"></i>`).join("")}</div><div class="ends"><span>Low</span><span>High</span></div>`;
  }
  const m = card.querySelectorAll(".meter i"), v = (b) => {
    if (p.kind === "speaker") return bars[p.i * NB + b];
    if (p.kind === "object") return clamp((earBands(p.i)[b] / 170) * loud[p.i]);
    let s = 1e-9; for (let n = 0; n < PANS; n++) if (partOf(n) === p.i) s = Math.max(s, pow[n * NB + b]); return clamp(1 + (10 * Math.log10(s) - 3) / 36);
  };
  m.forEach((e, b) => { e.style.height = `${v(b) * 100}%`; });
  const w = card.offsetWidth, h = card.offsetHeight, below = p.y - p.h / 2 - 8 - h < 4;
  card.style.transform = `translate(${Math.min(W - w - 8, Math.max(8, p.x - w / 2))}px,${below ? p.y + p.h / 2 + 8 : p.y - p.h / 2 - 8 - h}px)`;
}

const turn = (dx, dy) => {
  if (way < 1) land();
  const inside = eye.in > 0.5, s = inside ? -0.0032 : 0.0062;
  if (spot === "listener" && steer?.(-dx * s, dy * s)) return; // the head turns, and the view follows it
  turnTo -= dx * s; tiltTo = Math.min(inside ? 1.1 : 1.45, Math.max(inside ? -1.1 : 0.06, tiltTo + dy * s)); wake();
};
let last = null, moved = 0;
canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; moved = 0; held = true; canvas.classList.add("held"); };
canvas.onpointermove = (e) => { if (!last) return; const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY]; turn(dx, dy); };
canvas.onpointerup = canvas.onpointercancel = (e) => {
  if (last && moved < 5 && e.type === "pointerup") { // a click on the light itself does what its name does
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, near = 34;
    for (const p of parts) { const a = anchor(p).clone(), b = a.clone(); b.y += p.i === 3 && p.kind === "speaker" ? 0 : p.kind === "speaker" && p.i > 7 ? 0.5 : p.kind === "object" ? -0.35 : -1.1; a.project(room.camera); b.project(room.camera); if (a.z > 1) continue;
      const W = box.clientWidth, H = box.clientHeight, ax = ((a.x + 1) / 2) * W, ay = ((1 - a.y) / 2) * H, ux = ((b.x + 1) / 2) * W - ax, uy = ((1 - b.y) / 2) * H - ay, k = clamp(((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1)), d = Math.hypot(x - ax - ux * k, y - ay - uy * k); if (d < near) { near = d; best = p; } }
    if (best) best.el.click();
  }
  last = null; held = false; canvas.classList.remove("held");
};
canvas.onkeydown = (e) => { const k = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key]; if (k) { e.preventDefault(); turn(...k); } };

let raf = 0, before = 0, frames = 0, paced = { ...RING_FRESH, sharp: kept };
const ratio = () => Math.min(paced.sharp, devicePixelRatio || 1);
/** A slow graphics card gets fewer pixels, not fewer pictures. */
function pace(gap) {
  const was = paced.sharp;
  paced = ringPaced(paced, gap, devicePixelRatio || 1);
  if (paced.sharp !== was) { kept = paced.sharp; room.resize(box.clientWidth, box.clientHeight, ratio()); }
}
let warm = false; // nothing is drawn until the shaders are there
function wake() { if (warm) raf ||= requestAnimationFrame(frame); }
function tune() {
  const t = player.current; playing = player.playing;
  if (id === (t?.id ?? -1)) return;
  id = t?.id ?? -1; song = t && !t.spatial ? "stereo" : "spatial";
  room.pastData.fill(0); slow.fill(0); arc.fill(0); crown.fill(0); peak = 0; for (const f of room.foot) f.w = 0;
  rename();
}
function frame(now) {
  raf = 0;
  if (theatre.open) { before = 0; return wake(); } // covered by theatre mode
  const gap = before ? now - before : 0, dt = gap ? Math.min(0.1, gap / 1000) : TICK; before = now;
  tune(); heard = playing; hear(dt); write(dt); pace(gap);
  const moving = look(dt), settling = lit.some((v, i) => v !== wants(i));
  room.draw(); place();
  if (moving || settling || held) wake(); else if (!playing) before = 0;
}
const size = new ResizeObserver(() => { if (!box.clientWidth || !box.clientHeight) return; room.resize(box.clientWidth, box.clientHeight, ratio()); for (const p of parts) p.w = 0; if (way === 1 && !held) go(spot, true); wake(); });
tune(); size.observe(box); go(spot, true);
const leave = monitor.look(wake);
const warmed = room.warm().catch(() => {}).then(() => { warm = true; wake(); });
return { go, face, wake, stop() { leave(); size.disconnect(); cancelAnimationFrame(raf); raf = 1; void warmed.then(() => room.dispose()); box.textContent = ""; } };
}
