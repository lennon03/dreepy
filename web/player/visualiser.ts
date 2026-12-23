// The five looks of the visualiser, drawn on a canvas from a spectrum and a wave, in the bands' colours of the Spatial audio view, low
// to high. The sidebar (Visualizer.svelte) and the previews in the settings (VisPicker.svelte) draw with this.
import type { SidebarVis } from "./nav.svelte";
import { BAND_COLORS } from "./spatial/colors";

export type Look = Exclude<SidebarVis, "gain">;

const rgb = BAND_COLORS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
/** The bands' colours from low (0) to high (1), 32 steps. */
const STEPS = 32, RAMP = Array.from({ length: STEPS }, (_, s) => {
  const x = (s / (STEPS - 1)) * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(x));
  return `rgb(${rgb[i]!.map((v, k) => Math.round(v + (rgb[i + 1]![k]! - v) * (x - i))).join(" ")})`;
});
const tint = (x: number) => RAMP[Math.round(Math.min(1, Math.max(0, x)) * (STEPS - 1))]!;

/** What is drawn now: eased towards the sound. */
export const newShown = () => ({ now: new Float32Array(512), line: new Float32Array(256), level: 0, turn: 0 });
export type Shown = ReturnType<typeof newShown>;

/**
 * Eases `s` towards a spectrum (512 bytes) and a wave (1024 bytes, 128 = silence). `calm`: reduced motion, slow and nothing turns.
 * Returns the largest change.
 */
export function ease(s: Shown, dt: number, freq: Uint8Array, wave: Uint8Array, { calm = false, live = false, turning = false } = {}): number {
  const up = 1 - Math.exp(-dt / (calm ? 0.6 : 0.02)), down = 1 - Math.exp(-dt / (calm ? 0.9 : 0.14));
  let sum = 0, change = 0;
  for (let i = 0; i < 256; i++) {
    const d = freq[i]! / 255 - s.now[i]!;
    s.now[i] = s.now[i]! + d * (d > 0 ? up : down);
    change = Math.max(change, Math.abs(d));
    if (i < 128) sum += s.now[i]!;
    const e = ((wave[i * 2]! - 128) / 128) * (calm ? 0.35 : 1) - s.line[i]!;
    s.line[i] = s.line[i]! + e * (live && !calm ? 1 : down);
    change = Math.max(change, Math.abs(e));
  }
  s.level += (Math.min(1, (sum / 128) * 1.8) - s.level) * (1 - Math.exp(-dt / 0.1));
  if (!calm && turning) s.turn += dt * 0.35;
  return change;
}

export function paint(g: CanvasRenderingContext2D, look: Look, w: number, h: number, s: Shown) {
  const { now, line, level, turn } = s;
  g.clearRect(0, 0, w, h);
  g.lineCap = g.lineJoin = "round";
  const least = Math.min(w, h), cx = w / 2, cy = h / 2;
  if (look === "bars" || look === "mirror") {
    const n = look === "bars" ? 28 : 32, bw = w / n, gap = look === "bars" ? 1.5 : 1, mid = look === "mirror";
    for (let i = 0; i < n; i++) {
      const v = now[Math.floor(Math.pow(i / n, 1.7) * 220) + 1]!, bh = Math.max(mid ? 1 : 2, v * (mid ? cy : h) * 0.95);
      g.fillStyle = tint(i / (n - 1)); g.globalAlpha = 0.35 + 0.65 * Math.min(1, v * 1.6);
      g.beginPath(); g.roundRect(i * bw + gap, mid ? cy - bh : h - bh, bw - gap * 2, mid ? bh * 2 : bh, 2); g.fill();
    }
  } else if (look === "wave") {
    const along = g.createLinearGradient(0, 0, w, 0);
    BAND_COLORS.forEach((k, i) => along.addColorStop(i / (BAND_COLORS.length - 1), k));
    g.strokeStyle = along;
    for (const [lw, a] of [[5, 0.14], [1.5, 1]] as const) {
      g.beginPath(); g.lineWidth = lw; g.globalAlpha = a;
      for (let i = 0; i < 256; i++) { const x = (i / 255) * w, y = cy + line[i]! * h * 0.45; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
  } else if (look === "rings") {
    const r0 = least * 0.18;
    for (let k = 0; k < 4; k++) {
      const v = now[4 + k * 16]!;
      g.beginPath(); g.arc(cx, cy, r0 + k * least * 0.08 + v * least * 0.12, 0, Math.PI * 2);
      g.lineWidth = 1 + v * 3; g.strokeStyle = tint((k + 1) / 4); g.globalAlpha = 0.25 + v * 0.75; g.stroke();
    }
    g.beginPath(); g.arc(cx, cy, r0 * (0.5 + level * 0.6), 0, Math.PI * 2); g.fillStyle = tint(0); g.globalAlpha = 0.5 + level * 0.5; g.fill();
  } else {
    const R = least * 0.34, n = 64;
    for (let i = 0; i < n; i++) {
      // low sounds at the bottom, up both sides to the high ones, so that the circle has no seam
      const up = 1 - Math.abs(1 - (2 * i) / n), v = now[Math.floor(up * 150) + 2]!, a = Math.PI / 2 + (i / n) * Math.PI * 2 + turn * 0.3, r = R + v * R * 0.45;
      g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.2 + v * 2.4, 0, Math.PI * 2);
      g.fillStyle = tint(up); g.globalAlpha = 0.4 + 0.6 * v; g.fill();
    }
  }
  g.globalAlpha = 1;
}

/** Sizes a canvas to its box, sharp on dense screens. Returns the size to draw in. */
export function fit(c: HTMLCanvasElement, g: CanvasRenderingContext2D): [number, number] {
  const r = c.getBoundingClientRect(), d = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = Math.max(1, r.width * d); c.height = Math.max(1, r.height * d);
  g.setTransform(d, 0, 0, d, 0, 0);
  return [w, h];
}
