<script lang="ts">
  import { untrack } from "svelte";
  // The Spatial audio view: a room with the 12 speakers' levels and the objects of the song that plays. This file is the shell (loading,
  // the frame loop, full screen); the values come from feed.ts and display.ts, the drawing from scene.ts.
  import { player } from "../../core";
  import { reduced } from "../../motion";
  import { nav } from "../nav.svelte";
  import Icon from "../ui/Icon.svelte";
  import { tip } from "../ui/tip.svelte";
  import ViewHeader from "../ViewHeader.svelte";
  import { LFE } from "../../../shared/spatial/levels";
  import { BAND_COLORS, BAND_NAMES } from "./colors";
  import { Display } from "./display";
  import { Feed } from "./feed";
  import { NAMES, pick } from "./layout";
  import type { Room } from "./scene";

  const WAIT_MS = 250, SETTLED = 0.002;
  let view = $state<HTMLDivElement>(), stage = $state<HTMLDivElement>(), canvas = $state<HTMLCanvasElement>();
  let error = $state<string | null>(null);
  let songError = $state<string | null>(null);
  let waiting = $state(false);
  let full = $state(false);
  let follow = $state.raw<Feed | null>(null);
  let known = $state(0); // the song's objects, a bit each
  let isolating = $state(false);
  let over = $state<{ text: string; x: number; y: number } | null>(null);
  let shown: Display | null = null, redraw = () => {};

  type Kind = "objects" | "speakers";
  const spatial = $derived(!!player.current?.spatial);
  const solo = $derived(player.solo);
  const nameOf = (kind: Kind, i: number) => (kind === "speakers" ? NAMES[i]! : `Object ${i}`);
  // the head renders leave the LFE channel out, so it cannot be heard alone on them
  const mute = (kind: Kind, i: number) => kind === "speakers" && i === LFE && player.spatialPlay?.render !== "stereo";
  const has = (kind: Kind, i: number) => solo?.kind === kind && (solo.mask & (1 << i)) !== 0;
  const objects = $derived(Array.from({ length: 16 }, (_, i) => i).filter((i) => known & (1 << i)));
  function toggle(kind: Kind, i: number) {
    if (mute(kind, i)) return;
    isolating = true;
    player.isolate({ kind, mask: (solo?.kind === kind ? solo.mask : 0) ^ (1 << i) });
  }
  function leaveIsolate() { isolating = false; player.isolate(null); }
  function at(e: MouseEvent) {
    const r = stage!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = spatial && shown ? pick(x, y, r.width, r.height, shown.place, shown.shown) : null;
    return hit ? { ...hit, x, y } : null;
  }
  const hover = (e: MouseEvent) => { const h = at(e); over = h ? { text: nameOf(h.kind, h.index), x: h.x, y: h.y } : null; };
  const click = (e: MouseEvent) => { const h = at(e); if (h) toggle(h.kind, h.index); };
  $effect(() => { const s = player.solo; shown?.only(s?.kind ?? null, s?.mask ?? 0); redraw(); });
  $effect(() => () => untrack(() => player.isolate(null))); // the whole song again when the view closes

  $effect(() => {
    const el = canvas, box = stage;
    if (!el || !box) return;
    const display = new Display(), feed = new Feed(display), still = matchMedia("(prefers-reduced-motion: reduce)");
    shown = display;
    let room: Room | null = null, raf = 0, last = 0, since = 0, seen = 0, gone = false;
    display.reduced = reduced();
    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016, change = feed.step(dt);
      if (feed.known !== seen) known = seen = feed.known;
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
    redraw = () => { if (room && !gone) room.draw(display); };
    const calm = () => { display.reduced = still.matches; };
    const size = new ResizeObserver(fit);
    feed.onwake = wake;
    feed.onerror = (m) => { songError = m; };
    follow = feed;
    known = 0;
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
    if (isolating) leaveIsolate(); else nav.closeSpatial();
  }
</script>
<svelte:window onkeydown={onkey} />
<svelte:document onfullscreenchange={() => (full = document.fullscreenElement === view)} />
<div class="room" class:full bind:this={view}>
  {#snippet button()}<button class="nav-btn" onclick={fullscreen} use:tip={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "minimize" : "maximize"} /></button>{/snippet}
  {#snippet isolate()}{#if spatial}<button class="btn sm" class:on={isolating} aria-pressed={isolating} onclick={() => (isolating ? leaveIsolate() : (isolating = true))} use:tip={"Hear only some speakers or objects"}>Isolate</button>{/if}{/snippet}
  {#if full}<div class="nav-group leave">{@render isolate()}{@render button()}</div>
  {:else}<ViewHeader title="Spatial audio">{#snippet rights()}{@render isolate()}<div class="nav-group">{@render button()}</div>{/snippet}</ViewHeader>{/if}
  <div class="stage" class:waiting bind:this={stage}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the chips below do the same with the keyboard) -->
    <canvas bind:this={canvas} class:hit={!!over} onclick={click} onpointermove={hover} onpointerleave={() => (over = null)} aria-label="Levels of the 12 speakers and the places of the objects"></canvas>
    {#if over}<span class="what elev" style:left="{over.x}px" style:top="{over.y}px">{over.text}</span>{/if}
    {#if error ?? songError}<p>{error ?? songError}</p>{/if}
  </div>
  {#if isolating && spatial}
    <div class="chips" role="group" aria-label="Isolate">
      <button class:on={!solo} aria-pressed={!solo} onclick={() => player.isolate(null)}>All</button>
      {#each NAMES as n, i (n)}<button class:on={has("speakers", i)} aria-pressed={has("speakers", i)} disabled={mute("speakers", i)} onclick={() => toggle("speakers", i)} use:tip={mute("speakers", i) ? "Not part of the headphone sound" : ""}>{n}</button>{/each}
      <span class="split"></span>
      {#each objects as i (i)}<button class:on={has("objects", i)} aria-pressed={has("objects", i)} aria-label="Object {i}" onclick={() => toggle("objects", i)}><i></i>{i}</button>{/each}
    </div>
  {/if}
  <div class="key">{#each BAND_COLORS as c, i (c)}<span><i style:background={c}></i>{BAND_NAMES[i]}</span>{/each}</div>
</div>
<style>
  .hit { cursor: pointer; }
  .what { position: absolute; z-index: 1; transform: translate(12px, -30px); padding: 2px 8px; border-radius: 4px; font-size: 12px; line-height: 18px; pointer-events: none; white-space: nowrap; }
  .chips { flex: none; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 6px; padding: 8px 12px; border-top: 1px solid var(--border); }
  .chips button { display: flex; align-items: center; gap: 5px; min-width: 32px; justify-content: center; padding: 0 8px; border: 1px solid var(--control-border); border-radius: 6px; font-size: 12px; line-height: 24px; color: var(--text2); }
  .chips button:hover:not(:disabled) { border-color: var(--control-border-hover); color: var(--text); }
  .chips button.on { border-color: var(--toggled); background: #3766ad40; color: var(--text); }
  .chips button:disabled { opacity: .4; }
  .chips i { width: 6px; height: 6px; background: currentColor; transform: rotate(45deg); }
  .split { width: 1px; height: 18px; margin: 0 4px; background: var(--border); }
  .key { flex: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 16px; padding: 6px 12px 10px; font-size: 12px; line-height: 16px; color: var(--text2); }
  .key span { display: flex; align-items: center; gap: 6px; }
  .key i { width: 8px; height: 8px; border-radius: 2px; }
  .room { display: flex; flex-direction: column; background: var(--bg1); }
  .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; transition: opacity .2s; }
  .waiting canvas { opacity: .45; }
  p { position: absolute; inset: auto 16px 24px; margin: 0; text-align: center; font-size: 14px; color: var(--text2); }
  .leave { position: absolute; top: 12px; right: 12px; z-index: 1; opacity: .5; }
  .leave:hover, .leave:focus-within { opacity: 1; }
</style>
