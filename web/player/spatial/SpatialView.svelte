<script lang="ts">
  // The Spatial audio view: a room with the 12 speakers' levels and the objects of the song that plays. This file is the shell (loading,
  // full screen, clicks in the room); the values come from monitor.svelte.ts, the drawing from scene.ts. A click isolates, as in the queue
  // panel's Isolation tab.
  import { untrack } from "svelte";
  import { player } from "../../core";
  import { nav } from "../nav.svelte";
  import Icon from "../ui/Icon.svelte";
  import Seg from "../ui/Seg.svelte";
  import { tip } from "../ui/tip.svelte";
  import ViewHeader from "../ViewHeader.svelte";
  import { BAND_COLORS, BAND_NAMES, KIND_SIGNS } from "./colors";
  import { hearAll, hearPart, isolation, nameOf, objectName } from "./isolate.svelte";
  import { FRAME, pick, TALL } from "./layout";
  import { monitor } from "./monitor.svelte";
  import type { Room } from "./scene";

  let view = $state<HTMLDivElement>(), stage = $state<HTMLDivElement>(), canvas = $state<HTMLCanvasElement>();
  let error = $state<string | null>(null);
  let full = $state(false);
  let over = $state<{ text: string; x: number; y: number; object: number } | null>(null);

  const living = $derived(nav.ui.room === "living");
  let colors = $state<readonly string[]>(BAND_COLORS);
  const spatial = $derived(!!player.current?.spatial);
  const isolating = $derived(nav.panel === "queue" && nav.queueTab === "isolate");
  function at(e: MouseEvent) {
    const r = stage!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = spatial ? pick(x, y, r.width, r.height, monitor.display.place, monitor.display.shown, living ? TALL : FRAME, living && nav.ui.roomSpeakers) : null;
    return hit ? { ...hit, x, y } : null;
  }
  const hover = (e: MouseEvent) => { const h = at(e); over = h ? { text: h.kind === "objects" ? objectName(h.index, monitor.display.kind[h.index]!) : nameOf(h.kind, h.index), x: h.x, y: h.y, object: h.kind === "objects" ? h.index : -1 } : null; };
  const click = (e: MouseEvent) => {
    const h = at(e);
    if (!h) return;
    hearPart(h.kind, h.index, e.shiftKey || e.ctrlKey || e.metaKey);
    if (nav.panel === "queue") nav.queueTab = "isolate";
  };

  const parts = () => ({ walls: nav.ui.roomWalls, speakers: nav.ui.roomSpeakers });
  let made = $state.raw<Room | null>(null);
  $effect(() => { const p = parts(); if (made) { made.show(p); monitor.redraw(); } });
  $effect(() => {
    const el = canvas, box = stage;
    if (!el || !box) return;
    const light = untrack(() => living);
    let room: Room | null = null; made = null;
    let gone = false, leave = () => {};
    const fit = () => {
      if (!room || !box.clientWidth || !box.clientHeight) return;
      monitor.display.logoSize = room.resize(box.clientWidth, box.clientHeight, devicePixelRatio || 1);
      room.draw(monitor.display);
    };
    const size = new ResizeObserver(fit);
    el.addEventListener("webglcontextrestored", fit);
    leave = monitor.look((d) => { room?.draw(d); if (over && over.object >= 0 && d.shown[over.object]! < 0.5) over = null; });
    Promise.all([import("./scene"), light ? import("./living") : null]).then(([m, l]) => {
      if (gone) return;
      const look = l?.LIVING ?? m.STUDIO;
      colors = look.colors;
      try { room = new m.Room(el, devicePixelRatio || 1, look); } catch { error = "This view needs WebGL, which this browser does not offer."; return; }
      room.show(untrack(parts));
      made = room;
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
      made = null;
    };
  });
  $effect(() => { const s = player.solo; monitor.display.only(s, !!s && isolation.only === "speakers"); monitor.redraw(); });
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
<div class="room" class:full class:living bind:this={view}>
  {#snippet button()}<button class="nav-btn" onclick={fullscreen} use:tip={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "minimize" : "maximize"} /></button>{/snippet}
  {#snippet isolate()}
    <div class="looks"><Seg label="Look" value={nav.ui.room} options={[{ id: "studio", label: "Studio" }, { id: "living", label: "Living room" }]} onpick={(v) => (nav.ui.room = v)} /></div>
    {#if full && player.solo}<button class="btn sm" onclick={hearAll}>Hear all</button>{/if}
    {#if spatial && !full}<button class="btn sm" class:on={isolating} aria-pressed={isolating} onclick={() => nav.toggleIsolate()} use:tip={"Hear only some speakers or objects"}>Isolate</button>{/if}
  {/snippet}
  {#if full}<div class="nav-group leave">{@render isolate()}{@render button()}</div>
  {:else}<ViewHeader title="Spatial audio">{#snippet rights()}{@render isolate()}<div class="nav-group">{@render button()}</div>{/snippet}</ViewHeader>{/if}
  <div class="stage" class:waiting={monitor.waiting} bind:this={stage}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the Isolation tab does the same with the keyboard) -->
    {#key living}<canvas bind:this={canvas} class:hit={!!over} onclick={click} onpointermove={hover} onpointerleave={() => (over = null)} aria-label="Levels of the 12 speakers and the places of the objects"></canvas>{/key}
    {#if living}<div class="parts">
      <button class:lit={nav.ui.roomSpeakers} aria-pressed={nav.ui.roomSpeakers} onclick={() => (nav.ui.roomSpeakers = !nav.ui.roomSpeakers)}>Speakers</button>
      <button class:lit={nav.ui.roomWalls} aria-pressed={nav.ui.roomWalls} onclick={() => (nav.ui.roomWalls = !nav.ui.roomWalls)}>Walls</button>
    </div>{/if}
    {#if over}<span class="what elev" style:left="{over.x}px" style:top="{over.y}px">{over.text}</span>{/if}
    {#if error ?? monitor.error}<p>{error ?? monitor.error}</p>{/if}
  </div>
  <div class="key">
    <div>{#each BAND_NAMES as n, i (n)}<span><i style:background={colors[i]}></i>{n}</span>{/each}</div>
    {#if spatial}<div>{#each KIND_SIGNS as k (k.icon)}<span><Icon name={k.icon} size={14} />{k.name}</span>{/each}</div>{/if}
  </div>
</div>
<style>
  .on { background: var(--primary); color: var(--primary-text); }
  .hit { cursor: pointer; }
  .what { position: absolute; z-index: 1; transform: translate(12px, -30px); padding: 2px 8px; border-radius: 4px; font-size: 12px; line-height: 18px; pointer-events: none; white-space: nowrap; }
  .key { flex: none; display: grid; gap: 4px; padding: 6px 12px 10px; font-size: 12px; line-height: 16px; color: var(--text2); }
  .key div { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 16px; }
  .key span { display: flex; align-items: center; gap: 6px; }
  .key i { width: 8px; height: 8px; border-radius: 2px; }
  /* over the living room the controls are frosted glass */
  .living { --bg2: #ffffff1a; --secondary: #ffffff1a; --secondary-hover: #ffffff2e; --secondary-active: #ffffff3d; --control-border: #ffffff26; --primary: #ffffff33; --nav-hover: #ffffff1f; --border: transparent; --text2: #dfe3ee; background: #3d4a6b; }
  .living .key, .living .what { border: 1px solid #ffffff2e; background: #1c233a73; color: #f4f1ea; backdrop-filter: blur(14px) saturate(1.3); box-shadow: 0 4px 20px #0003; }
  .living .what { border-radius: 8px; }
  .living .key { position: absolute; z-index: 1; bottom: 14px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100% - 24px); padding: 7px 16px; border-radius: 12px; }
  .parts { position: absolute; z-index: 1; top: 12px; left: 12px; display: flex; gap: 6px; }
  .parts button { padding: 5px 12px; border: 1px solid #ffffff2e; border-radius: 8px; background: #1c233a73; color: #dfe3eeb0; font: inherit; font-size: 12px; line-height: 16px; cursor: pointer; backdrop-filter: blur(14px) saturate(1.3); }
  .parts button.lit { background: #ffffff33; color: #fff; }
  .parts button:hover { border-color: #ffffff66; }
  .looks { width: 170px; }
  @container (max-width: 560px) {
    .room .key { padding-inline: 8px; font-size: 11px; }
    .living .key { max-width: calc(100% - 12px); }
    .key div { gap: 4px 7px; }
    .key span { gap: 4px; }
  }
  @container (max-width: 560px) { .looks { position: absolute; z-index: 1; top: 64px; left: 50%; transform: translateX(-50%); } .parts { top: 52px; left: 50%; transform: translateX(-50%); } }
  .room { position: relative; container-type: inline-size; display: flex; flex-direction: column; background: var(--bg1); }
  .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; transition: opacity .2s; }
  .waiting canvas { opacity: .45; }
  p { position: absolute; inset: auto 16px 24px; margin: 0; text-align: center; font-size: 14px; color: var(--text2); }
  .leave { position: absolute; top: 12px; right: 12px; z-index: 1; opacity: .5; }
  .leave:hover, .leave:focus-within { opacity: 1; }
</style>
