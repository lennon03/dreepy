<script lang="ts">
  // The sidebar's visualiser: one canvas with the chosen look (visualiser.ts), from the output (after the EQ). Settings, Advanced picks
  // the look (nav.ui.sidebarVis). It draws while a song plays, comes to rest after a pause and then draws nothing. With reduced motion
  // it moves slowly and nothing turns.
  import { animate } from "motion";
  import { getAnalyser, player } from "../core";
  import { reduced } from "../motion";
  import { theatre } from "./theatre/state.svelte";
  import { ease, fit, newShown, paint, type Look } from "./visualiser";

  let { mode }: { mode: Look } = $props();
  let canvas = $state<HTMLCanvasElement>();

  $effect(() => {
    void mode;
    if (canvas && !reduced()) animate(canvas, { opacity: [0, 1], scale: [0.96, 1] }, { duration: 0.35, ease: [0.22, 1, 0.36, 1] });
  });

  const freq = new Uint8Array(512), wave = new Uint8Array(1024), shown = newShown();
  const REST = 0.004;

  $effect(() => {
    const c = canvas, g = c?.getContext("2d"), playing = player.playing, look = mode;
    if (!c || !g) return;
    let raf = 0, last = 0, w = 0, h = 0;
    const draw = (t: number) => {
      if (theatre.open) { last = 0; raf = requestAnimationFrame(draw); return; } // covered
      const an = playing ? getAnalyser() : null;
      if (an) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave); } else { freq.fill(0); wave.fill(128); }
      const change = ease(shown, last ? Math.min(0.1, (t - last) / 1000) : 0.016, freq, wave, { calm: reduced(), live: !!an, turning: playing });
      last = t;
      paint(g, look, w, h, shown);
      raf = playing || change > REST ? requestAnimationFrame(draw) : 0;
    };
    const resize = () => { [w, h] = fit(c, g); paint(g, look, w, h, shown); };
    const ro = new ResizeObserver(resize);
    resize();
    ro.observe(c);
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  });
</script>
<canvas bind:this={canvas} aria-hidden="true"></canvas>
<style>
  canvas { display: block; width: 100%; height: clamp(90px, 28vh, 200px); }
</style>
