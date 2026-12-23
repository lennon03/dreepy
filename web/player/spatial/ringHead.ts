// @ts-nocheck: the prototype as it was drawn, kept beside the other looks; see ring.ts
// The listener: a measuring head, shaped from a distance field once at start and turned into a mesh (surface nets).
import { BufferGeometry, Float32BufferAttribute } from "three";
const len = Math.hypot, mix = (a, b, t) => a + (b - a) * t, sat = (x) => Math.min(1, Math.max(0, x));
const ell = (x, y, z, cx, cy, cz, a, b, c) => { const X = x - cx, Y = y - cy, Z = z - cz, k0 = len(X / a, Y / b, Z / c), k1 = len(X / (a * a), Y / (b * b), Z / (c * c)); return k1 < 1e-9 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1; };
const cone = (x, y, z, A, B, ra, rb) => { const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], h = sat(((x - A[0]) * bx + (y - A[1]) * by + (z - A[2]) * bz) / (bx * bx + by * by + bz * bz)); return len(x - A[0] - bx * h, y - A[1] - by * h, z - A[2] - bz * h) - mix(ra, rb, h); };
const join = (a, b, k) => { const h = sat(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
const cut = (a, b, k) => -join(-a, b, k);
function sdf(x, y, z) { // about 1 tall, looking to -z
  const m = Math.abs(x);
  let d = ell(m, y, z, 0, 0.13, 0.05, 0.325, 0.36, 0.41);
  d = join(d, ell(m, y, z, 0, -0.14, -0.11, 0.235, 0.33, 0.27), 0.13);
  d = join(d, ell(m, y, z, 0, -0.375, -0.235, 0.1, 0.075, 0.09), 0.1);
  d = join(d, ell(m, y, z, 0.1, 0.075, -0.3, 0.13, 0.035, 0.06), 0.07);
  d = cut(d, ell(m, y, z, 0.115, -0.005, -0.41, 0.07, 0.05, 0.075), 0.07);
  d = join(d, cone(m, y, z, [0, 0.05, -0.335], [0, -0.115, -0.43], 0.022, 0.042), 0.045);
  d = join(d, ell(m, y, z, 0, -0.225, -0.345, 0.075, 0.032, 0.04), 0.035);
  d = join(d, cone(m, y, z, [0, -0.3, 0.09], [0, -0.9, 0.13], 0.175, 0.2), 0.09);
  const ez = z - 0.06 - (y + 0.02) * 0.2; // the ear leans back
  let e = ell(m, y, ez, 0.335, -0.02, 0, 0.04, 0.125, 0.075);
  e = cut(e, ell(m, y, ez, 0.375, -0.025, -0.012, 0.035, 0.075, 0.042), 0.02);
  d = join(d, e, 0.035);
  return Math.max(d, -0.66 - y);
}
const shaped = new Map(); // shaped once for the session: that takes a good part of a second on a slow machine
export function headGeometry(n = 84) {
  if (!shaped.has(n)) shaped.set(n, shape(n));
  const { pos, nor, idx } = shaped.get(n), g = new BufferGeometry(); // each room its own, to dispose
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
function shape(n) {
  const lo = [-0.44, -0.72, -0.54], step = 1.28 / n, N = [Math.ceil(0.88 / step), n, Math.ceil(1.06 / step)];
  const [nx, ny, nz] = N, at = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k), v = new Float32Array((nx + 1) * (ny + 1) * (nz + 1)), id = new Int32Array(v.length).fill(-1);
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v[at(i, j, k)] = sdf(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
  const pos = [], nor = [], idx = [], E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = []; for (let q = 0; q < 8; q++) c.push(v[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
    let s = 0, x = 0, y = 0, z = 0;
    for (const [a, b] of E) if (c[a] < 0 !== c[b] < 0) { const t = c[a] / (c[a] - c[b]); x += mix(a & 1, b & 1, t); y += mix((a >> 1) & 1, (b >> 1) & 1, t); z += mix(a >> 2, b >> 2, t); s++; }
    if (!s) continue;
    x = lo[0] + (i + x / s) * step; y = lo[1] + (j + y / s) * step; z = lo[2] + (k + z / s) * step;
    const e = 0.004, gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e), l = len(gx, gy, gz) || 1;
    id[at(i, j, k)] = pos.length / 3; pos.push(x, y, z); nor.push(gx / l, gy / l, gz / l);
  }
  const quad = (a, b, c, d, f) => { if (f) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const o = v[at(i, j, k)] < 0;
    if (o !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], o);
    if (o !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], o);
    if (o !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], o);
  }
  return { pos, nor, idx };
}
