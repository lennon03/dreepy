<script lang="ts">
  // The Spatial audio view: a room with the 12 speakers' levels and the objects of the song that plays. This file is the shell (loading,
  // full screen, clicks in the room); the values come from monitor.svelte.ts, the drawing from scene.ts. A click isolates, as in the queue
  // panel's Isolation tab.
  import { player } from "../../core";
  import { nav } from "../nav.svelte";
  import Icon from "../ui/Icon.svelte";
  import { tip } from "../ui/tip.svelte";
  import ViewHeader from "../ViewHeader.svelte";
  import { BAND_COLORS, BAND_NAMES } from "./colors";
  import { hearAll, hearPart, isolation, nameOf } from "./isolate.svelte";
  import { pick } from "./layout";
  import { monitor } from "./monitor.svelte";
  import type { Room } from "./scene";

  let view = $state<HTMLDivElement>(), stage = $state<HTMLDivElement>(), canvas = $state<HTMLCanvasElement>();
  let error = $state<string | null>(null);
  let full = $state(false);
  let over = $state<{ text: string; x: number; y: number } | null>(null);

  const spatial = $derived(!!player.current?.spatial);
  const isolating = $derived(nav.panel === "queue" && nav.queueTab === "isolate");
  function at(e: MouseEvent) {
    const r = stage!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = spatial ? pick(x, y, r.width, r.height, monitor.display.place, monitor.display.shown) : null;
    return hit ? { ...hit, x, y } : null;
  }
  const hover = (e: MouseEvent) => { const h = at(e); over = h ? { text: nameOf(h.kind, h.index), x: h.x, y: h.y } : null; };
  const click = (e: MouseEvent) => {
    const h = at(e);
    if (!h) return;
    hearPart(h.kind, h.index, e.shiftKey || e.ctrlKey || e.metaKey);
    if (nav.panel === "queue") nav.queueTab = "isolate";
  };

  $effect(() => {
    const el = canvas, box = stage;
    if (!el || !box) return;
    let room: Room | null = null, gone = false, leave = () => {};
    const fit = () => {
      if (!room || !box.clientWidth || !box.clientHeight) return;
      room.resize(box.clientWidth, box.clientHeight, devicePixelRatio || 1);
      room.draw(monitor.display);
    };
    const size = new ResizeObserver(fit);
    el.addEventListener("webglcontextrestored", fit);
    leave = monitor.look((d) => room?.draw(d));
    import("./scene").then((m) => {
      if (gone) return;
      try { room = new m.Room(el, devicePixelRatio || 1); } catch { error = "This view needs WebGL, which this browser does not offer."; return; }
      size.observe(box);
      fit();
      monitor.wake();
    }, () => { error = "Could not load this view. Check your connection and reload the page."; });
    return () => {
      gone = true;
      leave();
      size.disconnect();
      el.removeEventListener("webglcontextrestored", fit);
      room?.dispose();
    };
  });
  $effect(() => { const s = player.solo; monitor.display.only(s?.kind ?? null, s?.mask ?? 0, !!s && isolation.only === "speakers"); monitor.redraw(); });
  $effect(() => { player.playing; player.current; monitor.follow(); });

  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void view?.requestFullscreen().catch(() => {});
  }
  function onkey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || document.fullscreenElement || nav.searchOpen || nav.addTo || nav.menu || nav.popover || nav.confirm) return;
    e.preventDefault();
    if (player.solo) hearAll(); else nav.closeSpatial();
  }
</script>
<svelte:window onkeydown={onkey} />
<svelte:document onfullscreenchange={() => (full = document.fullscreenElement === view)} />
<div class="room" class:full bind:this={view}>
  {#snippet button()}<button class="nav-btn" onclick={fullscreen} use:tip={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "minimize" : "maximize"} /></button>{/snippet}
  {#snippet isolate()}
    {#if full && player.solo}<button class="btn sm" onclick={hearAll}>Hear all</button>{/if}
    {#if spatial && !full}<button class="btn sm" class:on={isolating} aria-pressed={isolating} onclick={() => nav.toggleIsolate()} use:tip={"Hear only some speakers or objects"}>Isolate</button>{/if}
  {/snippet}
  {#if full}<div class="nav-group leave">{@render isolate()}{@render button()}</div>
  {:else}<ViewHeader title="Spatial audio">{#snippet rights()}{@render isolate()}<div class="nav-group">{@render button()}</div>{/snippet}</ViewHeader>{/if}
  <div class="stage" class:waiting={monitor.waiting} bind:this={stage}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the Isolation tab does the same with the keyboard) -->
    <canvas bind:this={canvas} class:hit={!!over} onclick={click} onpointermove={hover} onpointerleave={() => (over = null)} aria-label="Levels of the 12 speakers and the places of the objects"></canvas>
    {#if over}<span class="what elev" style:left="{over.x}px" style:top="{over.y}px">{over.text}</span>{/if}
    {#if error ?? monitor.error}<p>{error ?? monitor.error}</p>{/if}
  </div>
  <div class="key">{#each BAND_COLORS as c, i (c)}<span><i style:background={c}></i>{BAND_NAMES[i]}</span>{/each}</div>
</div>
<style>
  .on { background: var(--primary); color: var(--primary-text); }
  .hit { cursor: pointer; }
  .what { position: absolute; z-index: 1; transform: translate(12px, -30px); padding: 2px 8px; border-radius: 4px; font-size: 12px; line-height: 18px; pointer-events: none; white-space: nowrap; }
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
