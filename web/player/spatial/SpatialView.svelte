<script lang="ts">
  // The Spatial audio view: a room with the 12 speakers' levels and the objects of the song that plays. This file is the shell (loading,
  // the frame loop, full screen); the values come from feed.ts and display.ts, the drawing from scene.ts.
  import { player } from "../../core";
  import { reduced } from "../../motion";
  import { nav } from "../nav.svelte";
  import Icon from "../ui/Icon.svelte";
  import { tip } from "../ui/tip.svelte";
  import ViewHeader from "../ViewHeader.svelte";
  import { Display } from "./display";
  import { Feed } from "./feed";
  import type { Room } from "./scene";

  const WAIT_MS = 250, SETTLED = 0.002;
  let view = $state<HTMLDivElement>(), stage = $state<HTMLDivElement>(), canvas = $state<HTMLCanvasElement>();
  let error = $state<string | null>(null);
  let songError = $state<string | null>(null);
  let waiting = $state(false);
  let full = $state(false);
  let follow = $state.raw<Feed | null>(null);

  $effect(() => {
    const el = canvas, box = stage;
    if (!el || !box) return;
    const display = new Display(), feed = new Feed(display), still = matchMedia("(prefers-reduced-motion: reduce)");
    let room: Room | null = null, raf = 0, last = 0, since = 0, gone = false;
    display.reduced = reduced();
    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016, change = feed.step(dt);
      last = now;
      if (change < 0) since ||= now; else { since = 0; waiting = false; room!.draw(display); }
      if (since && now - since > WAIT_MS) waiting = true;
      if (player.playing || change > SETTLED || (since && !waiting)) raf = requestAnimationFrame(frame);
      else last = 0; // at rest until something new comes
    };
    const wake = () => { if (room && !raf && !gone) raf = requestAnimationFrame(frame); };
    const fit = () => {
      if (!room || !box.clientWidth || !box.clientHeight) return;
      room.resize(box.clientWidth, box.clientHeight, devicePixelRatio || 1);
      room.draw(display);
    };
    const calm = () => { display.reduced = still.matches; };
    const size = new ResizeObserver(fit);
    feed.onwake = wake;
    feed.onerror = (m) => { songError = m; };
    follow = feed;
    still.addEventListener("change", calm);
    el.addEventListener("webglcontextrestored", fit);
    import("./scene").then((m) => {
      if (gone) return;
      try { room = new m.Room(el, devicePixelRatio || 1); } catch { error = "This view needs WebGL, which this browser does not offer."; return; }
      size.observe(box);
      fit();
      wake();
    }, () => { error = "Could not load this view. Check your connection and reload the page."; });
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      size.disconnect();
      still.removeEventListener("change", calm);
      el.removeEventListener("webglcontextrestored", fit);
      follow = null;
      feed.stop();
      room?.dispose();
    };
  });
  // the song that plays; again when it starts, since its file may have been closed to the page until then
  $effect(() => { player.playing; follow?.follow(player.current); });

  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void view?.requestFullscreen().catch(() => {});
  }
  function onkey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || document.fullscreenElement || nav.searchOpen || nav.addTo || nav.menu || nav.popover || nav.confirm) return;
    e.preventDefault();
    nav.closeSpatial();
  }
</script>
<svelte:window onkeydown={onkey} />
<svelte:document onfullscreenchange={() => (full = document.fullscreenElement === view)} />
<div class="room" class:full bind:this={view}>
  {#snippet button()}<button class="nav-btn" onclick={fullscreen} use:tip={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "minimize" : "maximize"} /></button>{/snippet}
  {#if full}<div class="nav-group leave">{@render button()}</div>
  {:else}<ViewHeader title="Spatial audio">{#snippet rights()}<div class="nav-group">{@render button()}</div>{/snippet}</ViewHeader>{/if}
  <div class="stage" class:waiting bind:this={stage}>
    <canvas bind:this={canvas} aria-label="Levels of the 12 speakers and the places of the objects"></canvas>
    {#if error ?? songError}<p>{error ?? songError}</p>{/if}
  </div>
</div>
<style>
  .room { display: flex; flex-direction: column; background: var(--bg1); }
  .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; transition: opacity .2s; }
  .waiting canvas { opacity: .45; }
  p { position: absolute; inset: auto 16px 24px; margin: 0; text-align: center; font-size: 14px; color: var(--text2); }
  .leave { position: absolute; top: 12px; right: 12px; z-index: 1; opacity: .5; }
  .leave:hover, .leave:focus-within { opacity: 1; }
</style>
