<script lang="ts">
  // Where the song is: its loudness as bars that scroll past the middle, or (a setting) a thin line across. A drag anywhere on it
  // moves through the song and seeks when the finger lets go; meanwhile the time shows big and the bars grow downwards over the
  // controls, which the player hides. Without levels yet (or ever) the bars are a plain track, never made-up ones.
  import { untrack, type Snippet } from "svelte";
  import { api, player } from "../../core";
  import { barsOf, WAVE_SEC } from "../../core/web/wave";
  import { fmtTime } from "../../player/nav.svelte";
  import { reduced } from "../../motion";
  import { ui } from "./state.svelte";

  /** `shown`: it is on screen; nothing is drawn otherwise. `badge`: what stands between the two times. */
  let { shown, badge, seeking = $bindable(false) }: { shown: boolean; badge: Snippet; seeking?: boolean } = $props();
  const PITCH = 8, BAR = 5, MOST = 140; // bars of a long song stand for more seconds
  const EDGE = 24; // the thin line's side margins
  const TALL = 150; // the bars' height while the finger moves them, below where they rest
  const PLAYED = "#507fc4", AHEAD = "#ffffffa6"; // theme.css --toggled

  const t = $derived(player.current!);
  const dur = $derived(player.durationSec || t.durationSec || 0);
  const per = $derived(Math.max(WAVE_SEC, dur / MOST));
  let scrub = $state<number | null>(null);
  const line = $derived(ui.seek === "line");
  const at = $derived(Math.min(scrub ?? player.timeSec, dur || Infinity));

  // ---------- the levels ----------
  let got = $state.raw<{ id: number; wave: Uint8Array } | null>(null);
  const measured = $derived(player.measured[t.id] === undefined); // an Atmos song's levels come with its measure
  const id = $derived(t.id);
  $effect(() => {
    const want = id;
    measured; player.gaining;
    // the next song's, ahead of time (with shuffle it is only picked when this one ends)
    const next = player.shuffle || player.repeat === "one" ? undefined : (player.queue[player.index + 1] ?? (player.repeat === "all" ? player.queue[0] : undefined))?.id;
    if (line) return;
    const after = () => { if (next !== undefined && next !== want) void api.waveform(next); };
    if (untrack(() => got?.id) === want) { after(); return; }
    // not at once: skipping through songs decodes none of them, and playback starts first
    const timer = setTimeout(() => void api.waveform(want).then((wave) => { if (wave && id === want) { got = { id: want, wave }; after(); } }), 250);
    return () => clearTimeout(timer);
  });
  const bars = $derived(got?.id === t.id && dur ? barsOf(got.wave, Math.max(1, Math.ceil(dur / per))) : null);

  // ---------- drawing ----------
  let canvas: HTMLCanvasElement;
  let width = $state(0), height = $state(0), rest = $state(0);
  /** The position last reported, and when: between two reports the bars move on by the clock. */
  let anchor = { t: 0, at: 0 };
  function draw(sec: number) {
    const g = canvas.getContext("2d");
    if (!g || !width) return;
    const dpr = devicePixelRatio, mid = width / 2, px = PITCH / per;
    const big = scrub !== null && !line, tall = big ? TALL : rest, middle = big ? rest + 8 + TALL / 2 : rest / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    if (line) {
      const y = rest / 2, w = width - 2 * EDGE, h = scrub === null ? 7 : 11, played = dur ? (sec / dur) * w : 0;
      const part = (from: number, len: number, fill: string) => { g.fillStyle = fill; g.beginPath(); if (g.roundRect) g.roundRect(from, y - h / 2, len, h, h / 2); else g.rect(from, y - h / 2, len, h); g.fill(); };
      part(EDGE, w, "#ffffff33");
      if (played > 0) part(EDGE, played, "#ffffffc8");
      return;
    }
    const bar = (x: number, h: number, w: number) => { g.beginPath(); if (g.roundRect) g.roundRect(x, middle - h / 2, w, h, w / 2); else g.rect(x, middle - h / 2, w, h); g.fill(); };
    if (bars) {
      for (let i = Math.max(0, Math.floor((sec - mid / px) / per)); i < bars.length; i++) {
        const x = mid + (i * per - sec) * px;
        if (x > width) break;
        g.fillStyle = x + BAR / 2 < mid ? PLAYED : AHEAD;
        bar(x, Math.max(BAR, bars[i]! * (tall - 8)), BAR);
      }
    } else {
      const from = mid - sec * px, to = mid + (dur - sec) * px;
      g.fillStyle = PLAYED;
      g.fillRect(Math.max(0, from), middle - 3, mid - Math.max(0, from), 6);
      g.fillStyle = AHEAD;
      g.fillRect(mid, middle - 3, Math.max(0, Math.min(width, to) - mid), 6);
    }
  }
  $effect(() => {
    if (!width) return;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
  });
  $effect(() => { anchor = { t: player.timeSec, at: performance.now() }; });
  $effect(() => {
    if (!shown) return;
    width; height; rest; bars; dur; line; scrub;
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
    // the bars go with the finger; along the line, the playhead does
    const moved = e.clientX - f.x;
    scrub = Math.max(0, Math.min(dur, line ? f.from + (moved * dur) / Math.max(1, width - 2 * EDGE) : f.from - (moved * per) / PITCH));
  }
  function up(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.id) return;
    finger = null;
    if (scrub === null) return;
    if (e.type === "pointerup") { player.seek(scrub); anchor = { t: scrub, at: performance.now() }; }
    scrub = null;
  }
  $effect(() => { seeking = scrub !== null; });
  function key(e: KeyboardEvent) {
    const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    player.seek(player.timeSec + d);
  }
</script>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="seeker" class:scrub={scrub !== null} class:line>
  <div class="area" class:line class:plain={!bars && !line} bind:clientHeight={rest} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <canvas bind:this={canvas} bind:clientWidth={width} bind:clientHeight={height} aria-hidden="true"></canvas>
    <span class="key" role="slider" tabindex="0" aria-label="Position" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={at} aria-valuetext={fmtTime(at)} onkeydown={key}></span>
    {#if scrub !== null}<span class="seeking">{fmtTime(scrub)}</span>{/if}
  </div>
  <div class="times">
    <span class="time start">{fmtTime(scrub ?? at)}</span>
    <span class="badge">{@render badge()}</span>
    <span class="time end">{scrub !== null ? fmtTime(dur) : "-" + fmtTime(Math.max(0, dur - at))}</span>
  </div>
</div>
<style>
  .seeker { position: relative; }
  .area { position: relative; height: var(--seek-h, 72px); touch-action: none; user-select: none; }
  .area.line { height: 30px; }
  /* taller than its place: the bars grow into what is below while they are dragged */
  canvas { position: absolute; left: 0; top: 0; width: 100%; height: calc(100% + 170px); pointer-events: none; }
  .line canvas { height: 100%; }
  .key { position: absolute; inset: 0; pointer-events: none; }
  .key:focus-visible { outline: 2px solid var(--toggled); outline-offset: -2px; }
  .times { display: flex; align-items: center; justify-content: space-between; height: 22px; padding: 0 24px; font-size: 12px; color: #ffffffa8; font-variant-numeric: tabular-nums; }
  .time { min-width: 44px; }
  .end { text-align: right; }
  .badge { min-width: 0; display: flex; }
  .scrub .badge { visibility: hidden; }
  .scrub:not(.line) .times { transform: translateY(162px); }
  .seeking { position: absolute; left: 0; right: 0; top: 50%; text-align: center; font-size: 52px; font-weight: 800; line-height: 60px; transform: translateY(-50%); pointer-events: none; font-variant-numeric: tabular-nums; }
  .line .seeking { top: 90px; }
</style>
