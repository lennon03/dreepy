<script lang="ts">
  // The sidebar's visualiser: five looks drawn on one canvas from the output (after the EQ), in the bands' colours of the Spatial audio
  // view, low to high. Settings, Advanced picks the look (nav.ui.sidebarVis). It draws while a song plays, comes to rest after a pause and
  // then draws nothing. With reduced motion it moves slowly and nothing turns.
  import { animate } from "motion";
  import { getAnalyser, player } from "../core";
  import { reduced } from "../motion";
  import type { SidebarVis } from "./nav.svelte";
  import { BAND_COLORS } from "./spatial/colors";

  let { mode }: { mode: Exclude<SidebarVis, "gain"> } = $props();
  let canvas = $state<HTMLCanvasElement>();

  $effect(() => {
    void mode;
    if (canvas && !reduced()) animate(canvas, { opacity: [0, 1], scale: [0.96, 1] }, { duration: 0.35, ease: [0.22, 1, 0.36, 1] });
  });

  const freq = new Uint8Array(512), wave = new Uint8Array(1024), now = new Float32Array(512), line = new Float32Array(256);
  const rgb = BAND_COLORS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  /** The bands' colours from low (0) to high (1), 32 steps. */
  const STEPS = 32, RAMP = Array.from({ length: STEPS }, (_, s) => {
    const x = (s / (STEPS - 1)) * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(x));
    return `rgb(${rgb[i]!.map((v, k) => Math.round(v + (rgb[i + 1]![k]! - v) * (x - i))).join(" ")})`;
  });
  const tint = (x: number) => RAMP[Math.round(Math.min(1, Math.max(0, x)) * (STEPS - 1))]!;
  const REST = 0.004;

  $effect(() => {
    const c = canvas, g = c?.getContext("2d"), playing = player.playing, look = mode;
    if (!c || !g) return;
    let raf = 0, last = 0, turn = 0, level = 0, w = 0, h = 0;
    const size = () => { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; w = c.clientWidth; h = c.clientHeight; c.width = Math.max(1, r.width * d); c.height = Math.max(1, r.height * d); g.setTransform(d, 0, 0, d, 0, 0); };
    /** Eases what is drawn towards the sound. Returns the largest change. */
    const listen = (dt: number): number => {
      const an = playing ? getAnalyser() : null, calm = reduced(), up = 1 - Math.exp(-dt / (calm ? 0.6 : 0.02)), down = 1 - Math.exp(-dt / (calm ? 0.9 : 0.14));
      if (an) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave); } else { freq.fill(0); wave.fill(128); }
      let sum = 0, change = 0;
      for (let i = 0; i < 256; i++) {
        const d = freq[i]! / 255 - now[i]!;
        now[i] = now[i]! + d * (d > 0 ? up : down);
        change = Math.max(change, Math.abs(d));
        if (i < 128) sum += now[i]!;
        const e = ((wave[i * 2]! - 128) / 128) * (calm ? 0.35 : 1) - line[i]!;
        line[i] = line[i]! + e * (an && !calm ? 1 : down);
        change = Math.max(change, Math.abs(e));
      }
      level += (Math.min(1, (sum / 128) * 1.8) - level) * (1 - Math.exp(-dt / 0.1));
      if (!calm && playing) turn += dt * 0.35;
      return change;
    };
    const paint = () => {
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
    };
    const draw = (t: number) => {
      const change = listen(last ? Math.min(0.1, (t - last) / 1000) : 0.016);
      last = t;
      paint();
      raf = playing || change > REST ? requestAnimationFrame(draw) : 0;
    };
    const ro = new ResizeObserver(() => { size(); paint(); });
    size();
    ro.observe(c);
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  });
</script>
<canvas bind:this={canvas} aria-hidden="true"></canvas>
<style>
  canvas { flex: none; width: 100%; height: clamp(90px, 28vh, 200px); margin-top: 6px; }
</style>
