<script lang="ts">
  // The sidebar's visualiser: five looks drawn on one canvas from the output (after the EQ), switched with the pills.
  // Motion (motion.dev) does the movement that is not per frame: the pill that slides to the chosen mode, the canvas
  // fading between looks, and the spring that eases the overall level so the glow breathes instead of flickering.
  import { animate } from "motion";
  import { getAnalyser, player } from "../core";
  import { reduced } from "../motion";
  import GainBars from "./GainBars.svelte";

  // the two tabs: the visualiser, or the same space as draggable gain bars for the volume groups' filters
  const TABS = ["Visualiser", "Gain"] as const;
  const savedTab = (() => { try { return localStorage.getItem("dreepy-vis-tab"); } catch { return null; } })();
  let tab = $state<(typeof TABS)[number]>(savedTab === "Gain" ? "Gain" : "Visualiser");
  const setTab = (t: (typeof TABS)[number]) => { tab = t; try { localStorage.setItem("dreepy-vis-tab", t); } catch {} };

  const MODES = ["Bars", "Wave", "Rings", "Orbit", "Mirror"] as const;
  type Mode = (typeof MODES)[number];
  const saved = (() => { try { return localStorage.getItem("dreepy-vis"); } catch { return null; } })();
  let mode = $state<Mode>((MODES as readonly string[]).includes(saved ?? "") ? (saved as Mode) : "Bars");
  let canvas = $state<HTMLCanvasElement>();
  let pill = $state<HTMLElement>();
  let pills = $state<HTMLElement[]>([]);
  let level = { v: 0 }; // eased loudness, 0..1

  function pick(m: Mode) {
    if (m === mode) return;
    mode = m;
    try { localStorage.setItem("dreepy-vis", m); } catch {}
    if (canvas && !reduced()) animate(canvas, { opacity: [0, 1], scale: [0.96, 1] }, { duration: 0.35, ease: [0.22, 1, 0.36, 1] });
  }
  // the pill slides (a spring) to the chosen mode
  $effect(() => {
    const el = pills[MODES.indexOf(mode)];
    if (!pill || !el) return;
    const to = { x: el.offsetLeft, width: el.offsetWidth };
    if (reduced()) { pill.style.transform = `translateX(${to.x}px)`; pill.style.width = to.width + "px"; }
    else animate(pill, to, { type: "spring", stiffness: 520, damping: 38 });
  });

  const freq = new Uint8Array(512), wave = new Uint8Array(1024);
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#4a80d4";
  let hue = 0;

  $effect(() => {
    const c = tab === "Visualiser" ? canvas : undefined, g = c?.getContext("2d");
    if (!c || !g) return;
    let raf = 0, easing: { stop(): void } | null = null, tick = 0;
    const size = () => { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; c.width = Math.max(1, r.width * d); c.height = Math.max(1, r.height * d); g.setTransform(d, 0, 0, d, 0, 0); };
    const ro = new ResizeObserver(size); ro.observe(c); size();
    const col = accent();
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = c.clientWidth, h = c.clientHeight, an = getAnalyser(), live = !!an && player.playing;
      g.clearRect(0, 0, w, h);
      if (an) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave); }
      if (!live) { freq.fill(0); wave.fill(128); }
      let sum = 0; for (let i = 0; i < 128; i++) sum += freq[i]; const loud = sum / (128 * 255);
      if (++tick % 3 === 0) { easing?.stop(); easing = animate(level.v, Math.min(1, loud * 1.8), { type: "spring", stiffness: 160, damping: 18, onUpdate: (v) => (level.v = v) }); }
      hue = (hue + 0.3) % 360;
      g.lineCap = "round"; g.lineJoin = "round";
      if (mode === "Bars") {
        const n = 28, bw = w / n;
        for (let i = 0; i < n; i++) {
          const v = freq[Math.floor(Math.pow(i / n, 1.7) * 220) + 1] / 255, bh = Math.max(2, v * h * 0.95);
          g.fillStyle = `hsl(${215 + v * 60} 80% ${45 + v * 25}%)`;
          g.beginPath(); g.roundRect(i * bw + 1.5, h - bh, bw - 3, bh, 2); g.fill();
        }
      } else if (mode === "Wave") {
        for (const [lw, a, off] of [[6, 0.15, 0], [3, 0.35, 0], [1.5, 1, 0]] as const) {
          g.beginPath(); g.lineWidth = lw; g.strokeStyle = col; g.globalAlpha = a;
          for (let i = 0; i < 256; i++) { const x = (i / 255) * w, y = h / 2 + ((wave[i * 2] - 128) / 128) * h * 0.45 + off; i ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke();
        }
        g.globalAlpha = 1;
      } else if (mode === "Rings") {
        const cx = w / 2, cy = h / 2, r0 = Math.min(w, h) * 0.18;
        for (let k = 0; k < 4; k++) {
          const v = freq[4 + k * 16] / 255, r = r0 + k * Math.min(w, h) * 0.08 + v * Math.min(w, h) * 0.12;
          g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.lineWidth = 1 + v * 4; g.strokeStyle = `hsl(${hue + k * 40} 80% 62%)`; g.globalAlpha = 0.25 + v * 0.75; g.stroke();
        }
        g.globalAlpha = 1;
        g.beginPath(); g.arc(cx, cy, r0 * (0.5 + level.v * 0.6), 0, Math.PI * 2); g.fillStyle = col; g.globalAlpha = 0.5 + level.v * 0.5; g.fill(); g.globalAlpha = 1;
      } else if (mode === "Orbit") {
        const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.34, n = 64;
        for (let i = 0; i < n; i++) {
          const v = freq[Math.floor((i / n) * 160) + 2] / 255, a = (i / n) * Math.PI * 2 + hue * 0.02, r = R + v * R * 0.7;
          g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.2 + v * 2.8, 0, Math.PI * 2);
          g.fillStyle = `hsl(${(i / n) * 300 + hue} 85% 65%)`; g.fill();
        }
      } else {
        const n = 32, bw = w / n, mid = h / 2;
        for (let i = 0; i < n; i++) {
          const v = freq[Math.floor(Math.pow(i / n, 1.6) * 200) + 1] / 255, bh = Math.max(1, v * mid * 0.95);
          g.fillStyle = `hsl(${280 - v * 80} 80% ${50 + v * 20}%)`;
          g.beginPath(); g.roundRect(i * bw + 1, mid - bh, bw - 2, bh * 2, 2); g.fill();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); easing?.stop(); ro.disconnect(); };
  });
</script>
<div class="vis">
  <div class="tabs" role="tablist" aria-label="Sidebar panel">
    {#each TABS as t}<button role="tab" aria-selected={t === tab} class:on={t === tab} onclick={() => setTab(t)}>{t}</button>{/each}
  </div>
  {#if tab === "Visualiser"}
    <canvas bind:this={canvas} aria-hidden="true" onclick={() => pick(MODES[(MODES.indexOf(mode) + 1) % MODES.length])}></canvas>
    <div class="pills" role="radiogroup" aria-label="Visualiser">
      <span class="pill" bind:this={pill}></span>
      {#each MODES as m, i}<button role="radio" aria-checked={m === mode} class:on={m === mode} bind:this={pills[i]} onclick={() => pick(m)}>{m}</button>{/each}
    </div>
  {:else}
    <GainBars />
  {/if}
</div>
<style>
  .vis { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
  canvas { flex: 1; min-height: 60px; width: 100%; border-radius: 8px; background: var(--bg2); cursor: pointer; }
  .tabs { flex: none; display: flex; gap: 2px; }
  .tabs button { flex: 1; padding: 3px 0; border-radius: 5px; font-size: 11px; color: var(--text2); }
  .tabs button.on { background: var(--nav-active); color: var(--text); }
  .pills { position: relative; flex: none; display: flex; padding: 2px; border-radius: 6px; background: var(--bg2); }
  .pill { position: absolute; top: 2px; bottom: 2px; left: 0; border-radius: 4px; background: var(--nav-active); }
  button { position: relative; flex: 1; padding: 3px 0; font-size: 11px; color: var(--text2); }
  button.on { color: var(--text); }
</style>
