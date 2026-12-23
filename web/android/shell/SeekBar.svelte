<script lang="ts">
  // The big seek area: the song's loudness as bars that scroll under a playhead fixed in the middle. A drag anywhere on it moves
  // through the song and seeks when the finger lets go. Without levels yet (or ever) it is a plain track, never made-up bars.
  import type { Snippet } from "svelte";
  import { api, player } from "../../core";
  import { barsOf, WAVE_SEC } from "../../core/web/wave";
  import { fmtTime } from "../../player/nav.svelte";
  import { reduced } from "../../motion";

  /** `shown`: it is on screen; nothing is drawn otherwise. */
  let { shown, children }: { shown: boolean; children: Snippet } = $props();
  const PITCH = 8, BAR = 5, MOST = 140; // bars of a long song stand for more seconds
  const PLAYED = "#507fc480", AHEAD = "#f1f2f4b3", HEAD = "#f1f2f4"; // theme.css --toggled and --text

  const t = $derived(player.current!);
  const dur = $derived(player.durationSec || t.durationSec || 0);
  const per = $derived(Math.max(WAVE_SEC, dur / MOST));
  let scrub = $state<number | null>(null);
  const at = $derived(Math.min(scrub ?? player.timeSec, dur || Infinity));

  // ---------- the levels ----------
  let got = $state.raw<{ id: number; wave: Uint8Array } | null>(null);
  const measured = $derived(player.measured[t.id] === undefined); // an Atmos song's levels come with its measure
  const id = $derived(t.id);
  $effect(() => {
    const want = id;
    measured; player.gaining;
    if (got?.id === want) return;
    // not at once: skipping through songs decodes none of them, and playback starts first
    const timer = setTimeout(() => void api.waveform(want).then((wave) => { if (wave && id === want) got = { id: want, wave }; }), 600);
    return () => clearTimeout(timer);
  });
  const bars = $derived(got?.id === t.id && dur ? barsOf(got.wave, Math.max(1, Math.ceil(dur / per))) : null);

  // ---------- drawing ----------
  let canvas: HTMLCanvasElement;
  let width = $state(0), height = $state(0);
  /** The position last reported, and when: between two reports the bars move on by the clock. */
  let anchor = { t: 0, at: 0 };
  function draw(sec: number) {
    const g = canvas.getContext("2d");
    if (!g || !width) return;
    const dpr = devicePixelRatio, mid = width / 2, px = PITCH / per, middle = height / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const bar = (x: number, h: number, w: number) => { g.beginPath(); if (g.roundRect) g.roundRect(x, middle - h / 2, w, h, w / 2); else g.rect(x, middle - h / 2, w, h); g.fill(); };
    if (bars) {
      for (let i = Math.max(0, Math.floor((sec - mid / px) / per)); i < bars.length; i++) {
        const x = mid + (i * per - sec) * px;
        if (x > width) break;
        g.fillStyle = x + BAR / 2 < mid ? PLAYED : AHEAD;
        bar(x, bars[i]! * (height - 8), BAR);
      }
    } else {
      const from = mid - sec * px, to = mid + (dur - sec) * px;
      g.fillStyle = PLAYED;
      g.fillRect(Math.max(0, from), middle - 3, mid - Math.max(0, from), 6);
      g.fillStyle = AHEAD;
      g.fillRect(mid, middle - 3, Math.max(0, Math.min(width, to) - mid), 6);
    }
    g.fillStyle = HEAD;
    g.fillRect(mid - 1, 0, 2, height);
  }
  $effect(() => {
    if (!width) return;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
  });
  $effect(() => { anchor = { t: player.timeSec, at: performance.now() }; });
  $effect(() => {
    if (!shown) return;
    width; height; bars; dur;
    // while it plays the loop below draws; this draws every other change
    draw(at);
  });
  $effect(() => {
    if (!shown || !player.playing || scrub !== null || reduced()) return;
    let frame = requestAnimationFrame(function step(now) {
      draw(Math.min(dur || Infinity, anchor.t + Math.min(0.25, Math.max(0, now - anchor.at) / 1000)));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  });

  // ---------- the finger ----------
  let finger: { id: number; x: number; y: number; from: number; on: boolean } | null = null;
  function down(e: PointerEvent) {
    if (e.isPrimary && e.button === 0 && dur) finger = { id: e.pointerId, x: e.clientX, y: e.clientY, from: at, on: false };
  }
  function move(e: PointerEvent) {
    const f = finger;
    if (!f || e.pointerId !== f.id) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (!f.on) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { finger = null; return; } // a swipe for the sheet
      if (Math.abs(dx) < 8) return;
      f.on = true;
      f.x = e.clientX;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    // the bars go with the finger
    scrub = Math.max(0, Math.min(dur, f.from - ((e.clientX - f.x) * per) / PITCH));
  }
  function up(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.id) return;
    finger = null;
    if (scrub === null) return;
    if (e.type === "pointerup") { player.seek(scrub); anchor = { t: scrub, at: performance.now() }; }
    scrub = null;
  }
  function key(e: KeyboardEvent) {
    const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    player.seek(player.timeSec + d);
  }
</script>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="area" class:plain={!bars} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
  <canvas bind:this={canvas} bind:clientWidth={width} bind:clientHeight={height} aria-hidden="true"></canvas>
  <span class="key" role="slider" tabindex="0" aria-label="Position" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={at} aria-valuetext={fmtTime(at)} onkeydown={key}></span>
  <div class="over" class:away={scrub !== null}>{@render children()}</div>
  <span class="time start">{fmtTime(at)}</span>
  <span class="time end">{fmtTime(dur)}</span>
  {#if scrub !== null}<span class="seeking">{fmtTime(scrub)}</span>{/if}
</div>
<style>
  .area { position: relative; touch-action: none; user-select: none; }
  canvas { display: block; width: 100%; height: 100%; }
  .key { position: absolute; inset: 0; pointer-events: none; }
  .key:focus-visible { outline: 2px solid var(--toggled); outline-offset: -2px; }
  .over { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 20px; transition: opacity .15s; }
  .over.away { opacity: .2; }
  .time, .seeking { position: absolute; padding: 3px 9px; border-radius: 12px; background: #000000b8; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; pointer-events: none; }
  .time { bottom: 2px; }
  .start { left: 10px; }
  .end { right: 10px; }
  .seeking { left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 8px 18px; border-radius: 24px; font-size: 24px; }
  @media (prefers-reduced-motion: reduce) { .over { transition: none; } }
</style>
