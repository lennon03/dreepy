<script lang="ts">
  // The Spatial audio view: a room with the 12 speakers' levels and the objects of the song that plays, or the two speakers of a stereo song.
  // This file is the shell (loading, full screen, turning, clicks in the room); the values come from monitor.svelte.ts, the drawing from
  // scene.ts, where things are from layout.ts. A click isolates, as in the queue panel's Isolation tab.
  import { untrack } from "svelte";
  import { headUi, player, turnTo } from "../../core";
  import { FRONT } from "../../../shared/spatial/head-pose";
  import { bit } from "../../core/output.svelte";
  import { nav } from "../nav.svelte";
  import Icon from "../ui/Icon.svelte";
  import Seg from "../ui/Seg.svelte";
  import { tip } from "../ui/tip.svelte";
  import ViewHeader from "../ViewHeader.svelte";
  import HeadPad from "./HeadPad.svelte";
  import { BAND_COLORS, BAND_HZ, BAND_NAMES, KIND_SIGNS } from "./colors";
  import { SIGNS } from "./display";
  import { hearAll, hearPart, isolation, nameOf, objectName } from "./isolate.svelte";
  import { monitor } from "./monitor.svelte";
  import type { Room } from "./scene";

  let view = $state<HTMLDivElement>(), stage = $state<HTMLDivElement>(), canvas = $state<HTMLCanvasElement>();
  let error = $state<string | null>(null);
  let full = $state(false);
  let over = $state<{ name: string; more: string; x: number; y: number; object: number } | null>(null);

  const living = $derived(nav.ui.room === "living");
  const ring = $derived(nav.ui.room === "ring");
  // each look is seen from where it was last seen from
  const spot = $derived(nav.ui.seen[nav.ui.room] ?? "room");
  function see(v: "room" | "listener" | "above") {
    nav.ui.seen = { ...nav.ui.seen, [nav.ui.room]: v };
    if (ring) light?.go(v);
    else { eye.go(v); moved(); }
  }
  let ringBox = $state<HTMLDivElement>(), light = $state.raw<{ go(s: string): void; face(p: { yaw: number; pitch: number } | null): void; wake(): void; stop(): void } | null>(null);
  $effect(() => {
    const box = ringBox;
    if (!box) return;
    let gone = false;
    error = null;
    import("./ring").then((m) => { if (gone) return; try { light = m.mount(box, untrack(() => spot), steer); } catch { error = "This view needs WebGL, which this browser does not offer."; } }, () => { error = "Could not load this view. Check your connection and reload the page."; });
    return () => { gone = true; light?.stop(); light = null; };
  });
  $effect(() => { player.solo; player.current; light?.wake(); });
  let colors = $state<readonly string[]>(BAND_COLORS);
  const spatial = $derived(!!player.current?.spatial);
  // a head can be turned where there is one: an Atmos song in a binaural render
  const headed = $derived(spatial && !!player.spatialPlay && player.spatialPlay.render !== "stereo");
  const isolating = $derived(nav.panel === "queue" && nav.queueTab === "isolate");
  const { display } = monitor, { eye } = display;
  let turned = $state(eye.turned), dragging = $state(false);

  const upper = (t: string) => t[0]!.toUpperCase() + t.slice(1);
  /** The kinds of sound that stand on a speaker, in words. */
  const carried = (c: number) => KIND_SIGNS.filter((_, k) => display.signs[c * SIGNS + k]! > 0.5).map((k) => k.name.toLowerCase()).join(", ");
  // Seen from the listener while the head is turned: the view and the head are one, so turning either turns both.
  const DEG = 180 / Math.PI;
  const together = () => headUi.on && headed && spot === "listener";
  /** Turns the head by the angle the view would have turned. False: the view is on its own. */
  function steer(az: number, pitch: number): boolean {
    if (!together()) return false;
    turnTo({ yaw: headUi.pose.yaw - az * DEG, pitch: headUi.pose.pitch - pitch * DEG });
    return true;
  }
  function at(e: MouseEvent) {
    const r = stage!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, hit = eye.pick(x, y, display.place, display.drawn);
    return hit ? { ...hit, x, y } : null;
  }
  function point(e: MouseEvent | null) {
    const h = e && at(e), was = display.hot;
    display.hot = h && { kind: h.kind, index: h.index };
    if (was?.kind !== h?.kind || was?.index !== h?.index) monitor.touch();
    if (!h) { over = null; return; }
    const object = h.kind === "objects", more = object ? KIND_SIGNS[display.kind[h.index]!]?.name ?? "" : h.band >= 0 ? `${BAND_NAMES[h.band]}, ${BAND_HZ[h.band]}` : upper(carried(h.index) || " ").trim();
    over = { name: nameOf(h.kind, h.index), more, x: h.x, y: h.y, object: object ? h.index : -1 };
  }
  function click(e: MouseEvent) {
    const h = at(e);
    if (!h || !spatial) return;
    hearPart(h.kind, h.index, e.shiftKey || e.ctrlKey || e.metaKey);
    if (nav.panel === "queue") nav.queueTab = "isolate";
  }

  // one finger or the mouse turns, two fingers and the wheel zoom; what did not move was a click
  const TURN = 0.0045, STEADY = 5;
  const held = new Map<number, { x: number; y: number }>();
  let far = 0;
  const moved = () => { turned = eye.turned; monitor.wake(); };
  function down(e: PointerEvent) {
    if (e.button) return;
    if (!held.size) far = 0;
    held.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas!.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    const p = held.get(e.pointerId);
    if (!p) { if (e.pointerType === "mouse") point(e); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (held.size === 1 && far < STEADY && Math.hypot(dx, dy) < STEADY) return;
    if (held.size === 2) {
      const [a, b] = [...held.values()] as [typeof p, typeof p], q = p === a ? b : a, r = stage!.getBoundingClientRect();
      const was = Math.hypot(p.x - q.x, p.y - q.y), now = Math.hypot(e.clientX - q.x, e.clientY - q.y);
      eye.pan((-dx / 2) * eye.k, (dy / 2) * eye.k);
      if (was > 20) eye.zoom(now / was, (e.clientX + q.x) / 2 - r.left, (e.clientY + q.y) / 2 - r.top);
    } else if (held.size === 1) { const s = eye.to.inside ? -0.72 * TURN : TURN; if (!steer(-dx * s, dy * s)) eye.turn(-dx * s, dy * s); } // from the head, what is under the finger follows it
    far = STEADY;
    p.x = e.clientX; p.y = e.clientY;
    dragging = true;
    if (over || display.hot) point(null);
    moved();
  }
  function up(e: PointerEvent) {
    const mine = held.delete(e.pointerId);
    if (held.size) return;
    dragging = false;
    if (!mine || far || e.type !== "pointerup") return;
    point(e);
    click(e);
  }
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); const r = n.getBoundingClientRect(); eye.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top); if (over) point(null); moved(); };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };
  function back() { eye.back(); if (together()) turnTo(FRONT); moved(); }
  const arrow = (az: number, pitch: number) => { const s = eye.to.inside ? -1 : 1; if (!steer(s * az, s * pitch)) eye.turn(s * az, s * pitch); };
  const keys: Record<string, () => void> = {
    ArrowLeft: () => arrow(-0.12, 0), ArrowRight: () => arrow(0.12, 0), ArrowUp: () => arrow(0, 0.08), ArrowDown: () => arrow(0, -0.08), "+": () => eye.zoom(1.2), "=": () => eye.zoom(1.2), "-": () => eye.zoom(1 / 1.2), "0": () => back(),
  };
  function key(e: KeyboardEvent) {
    const f = !e.ctrlKey && !e.metaKey && !e.altKey && keys[e.key];
    if (!f) return;
    e.preventDefault(); e.stopPropagation();
    f(); moved();
  }

  const parts = () => ({ walls: nav.ui.roomWalls, speakers: nav.ui.roomSpeakers });
  let made = $state.raw<Room | null>(null);
  $effect(() => { eye.raised = living && nav.ui.roomSpeakers; eye.furnished = living; eye.update(); });
  $effect(() => { const look = nav.ui.room; if (look !== "ring") untrack(() => { eye.go(nav.ui.seen[look] ?? "room", true); moved(); }); });
  $effect(() => { const p = parts(); if (made) { made.show(p); monitor.redraw(); } });
  // the view from the listener looks where the head does, and faces front again when head turning ends
  let followed = false;
  $effect(() => {
    const on = headUi.on && headed, { yaw, pitch } = headUi.pose;
    light?.face(on ? { yaw, pitch } : null);
    if (nav.ui.room === "ring") return;
    if (on && spot === "listener") { eye.face(yaw, pitch); followed = true; }
    else if (followed) { followed = false; if (spot === "listener") eye.back(); }
    else return;
    untrack(moved);
  });
  // a stereo song's two speakers come closer; at once when the view opens
  $effect(() => { eye.to.pair = player.current && !player.current.spatial ? 1 : 0; if (!untrack(() => made)) eye.step(0, true); monitor.wake(); });
  $effect(() => {
    const el = canvas, box = stage;
    if (!el || !box) return;
    const light = untrack(() => living);
    let room: Room | null = null; made = null;
    let gone = false, leave = () => {};
    // While the size changes a little at a time (a panel's edge is dragged) the furnished room stays as it is and is only fitted; it takes
    // its new shape once the size has rested. A jump (a panel opens, full screen) and the first fit take it at once.
    const RESTED_MS = 250, JUMP = 100;
    let was = [0, 0], later = 0;
    const fit = (rested = false) => {
      if (!room || !box.clientWidth || !box.clientHeight) return;
      const { clientWidth: w, clientHeight: h } = box, by = Math.abs(w - was[0]!) + Math.abs(h - was[1]!);
      const reshape = !light || rested || !was[0] || by > JUMP;
      if (by) { was = [w, h]; clearTimeout(later); if (!reshape) later = window.setTimeout(() => fit(true), RESTED_MS); }
      display.logoSize = room.resize(eye, w, h, devicePixelRatio || 1, reshape);
      room.draw(display);
    };
    const size = new ResizeObserver(() => fit()), again = () => fit();
    el.addEventListener("webglcontextrestored", again);
    leave = monitor.look((d) => { room?.draw(d); if (over && over.object >= 0 && d.drawn[over.object]! < 0.5) over = null; });
    // the names are drawn once, so their font has to be there
    Promise.all([import("./scene"), light ? import("./living") : null, document.fonts.load('500 12px "Inter"').catch(() => {})]).then(async ([m, l]) => {
      if (gone) return;
      const look = l?.LIVING ?? m.STUDIO;
      colors = look.colors;
      let next: Room;
      try { next = new m.Room(el, devicePixelRatio || 1, look); } catch { error = "This view needs WebGL, which this browser does not offer."; return; }
      next.show(untrack(parts));
      // nothing is drawn until the shaders are there: sized first, so that what is compiled is what will be shown
      if (box.clientWidth && box.clientHeight) next.resize(eye, box.clientWidth, box.clientHeight, devicePixelRatio || 1);
      await next.warm().catch(() => {});
      if (gone) { next.dispose(); return; }
      made = room = next;
      size.observe(box);
      fit();
      monitor.wake();
    }, () => { error = "Could not load this view. Check your connection and reload the page."; });
    return () => {
      gone = true;
      leave();
      size.disconnect();
      el.removeEventListener("webglcontextrestored", again);
      clearTimeout(later);
      room?.dispose();
      made = null;
      display.hot = null;
    };
  });
  $effect(() => { const s = player.solo; display.only(s, !!s && isolation.only === "speakers"); monitor.redraw(); });
  $effect(() => { player.playing; player.current; monitor.follow(); });

  // in full screen the controls and Ring's names (and the pointer) leave after a while without a move, a touch or a key. Only from the eye:
  // they stay in the page for a screen reader, and they stay while the keyboard is on one of them or a menu is open.
  const IDLE_MS = 3000;
  let idle = $state(false);
  $effect(() => {
    if (!full) return;
    let t = 0;
    const held = () => { const a = document.activeElement; return !!a && a.tagName !== "CANVAS" && !!view?.contains(a) && a.matches(":focus-visible"); };
    const stir = () => {
      idle = false;
      clearTimeout(t);
      t = window.setTimeout(() => { if (held() || nav.menu || nav.popover || nav.confirm) stir(); else idle = true; }, IDLE_MS);
    };
    const signs = ["pointermove", "pointerdown", "keydown", "wheel", "focusin"] as const;
    for (const s of signs) window.addEventListener(s, stir, { capture: true, passive: true });
    stir();
    return () => { clearTimeout(t); idle = false; for (const s of signs) window.removeEventListener(s, stir, { capture: true }); };
  });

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
<div class="room" class:full class:living class:idle bind:this={view}>
  {#snippet button()}{#if turned && !ring}<button class="nav-btn" onclick={back} use:tip={"Back to the usual angle"}><Icon name="refresh" /></button>{/if}<button class="nav-btn" onclick={fullscreen} use:tip={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "minimize" : "maximize"} /></button>{/snippet}
  {#snippet isolate()}
    <div class="looks"><Seg label="Look" value={nav.ui.room} options={[{ id: "studio", label: "Studio" }, { id: "living", label: "Living room" }, { id: "ring", label: "Ring" }]} onpick={(v) => (nav.ui.room = v)} /></div>
    {#if headed}<button class="btn sm" class:on={headUi.on} aria-pressed={headUi.on} onclick={() => player.turnHead(!headUi.on)} use:tip={"Turn your head by hand: the sound stays where it is in the room"}>Turn head</button>{/if}
    {#if full && player.solo}<button class="btn sm" onclick={hearAll}>Hear all</button>{/if}
    {#if spatial && !full}<button class="btn sm" class:on={isolating} aria-pressed={isolating} onclick={() => nav.toggleIsolate()} use:tip={"Hear only some speakers or objects"}>Isolate</button>{/if}
  {/snippet}
  {#if full}<div class="nav-group leave">{@render isolate()}{@render button()}</div>
  {:else}<ViewHeader title={spatial || !player.current ? "Spatial audio" : "Stereo"}>{#snippet rights()}{@render isolate()}<div class="nav-group">{@render button()}</div>{/snippet}</ViewHeader>{/if}
  <div class="stage" class:waiting={monitor.waiting} bind:this={stage}>
    {#if ring}<div class="ring" bind:this={ringBox}></div>
    {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the Isolation tab does the clicks' work with the keyboard; the arrows turn) -->
    {#key living}<canvas bind:this={canvas} class:hit={!!over && spatial} class:dragging tabindex="0" use:wheel onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => { if (!held.size) point(null); }}
      ondblclick={(e) => { if (!at(e)) back(); }} onkeydown={key} aria-label="The room with the levels of its speakers. Arrow keys turn it, plus and minus zoom, 0 goes back"></canvas>{/key}
    {#if living}<div class="parts">
      <button class:lit={nav.ui.roomSpeakers} aria-pressed={nav.ui.roomSpeakers} onclick={() => (nav.ui.roomSpeakers = !nav.ui.roomSpeakers)}>Speakers</button>
      {#if spot !== "listener"}<button class:lit={nav.ui.roomWalls} aria-pressed={nav.ui.roomWalls} onclick={() => (nav.ui.roomWalls = !nav.ui.roomWalls)}>Walls</button>{/if}
    </div>{/if}
    {#if over}<span class="what elev" class:left={over.x > eye.width * 0.7} style:left="{over.x}px" style:top="{over.y}px">{over.name}{#if over.more}<small>{over.more}</small>{/if}</span>{/if}
    <div class="key" role="img" aria-label="The bars go from low sounds on the left to high ones on the right">Low{#each colors as c (c)}<i style:background={c}></i>{/each}High</div>
    {/if}
    <div class="spots"><Seg label="Seen from" value={spot} options={[{ id: "room", label: "Room" }, { id: "listener", label: "Listener" }, { id: "above", label: "Above" }]} onpick={see} /></div>
    {#if error ?? monitor.error}<p>{error ?? monitor.error}</p>{:else if bit.using}<p>Bit-perfect is on: the browser does not get the sound, so there is nothing to show.</p>{/if}
  </div>
  {#if headUi.on && headed}<HeadPad />{/if}
</div>
<style>
  .on { background: var(--primary); color: var(--primary-text); }
  .what { position: absolute; z-index: 1; transform: translate(14px, calc(-100% - 8px)); padding: 4px 9px 5px; font-size: 13px; line-height: 18px; pointer-events: none; white-space: nowrap; }
  .what.left { transform: translate(calc(-100% - 10px), calc(-100% - 8px)); }
  .what small { display: block; font-size: 12px; line-height: 16px; color: var(--text2); }
  .key { position: absolute; left: 0; right: 0; bottom: 52px; display: flex; align-items: center; justify-content: center; gap: 3px; font-size: 12px; line-height: 16px; color: var(--text2); pointer-events: none; }
  .key i { width: 10px; height: 10px; border-radius: 2px; }
  .key i:first-of-type { margin-left: 5px; }
  .key i:last-of-type { margin-right: 5px; }
  /* over the living room the controls are frosted glass */
  .living { --bg2: #ffffff14; --secondary: #ffffff14; --secondary-hover: #ffffff24; --secondary-active: #ffffff33; --control-border: #ffffff1f; --primary: #ffffff2b; --nav-hover: #ffffff1a; --border: transparent; }
  .room.living { background: #1d1e26; }
  .living .looks :global(.seg), .living .spots :global(.seg) { background: #1a1a1fe6; }
  .living .spots :global(button.on) { background: #45454cf2; }
  .living .looks :global(button.on) { background: #45454cf2; }
  .living .key { left: 50%; right: auto; bottom: 51px; width: max-content; transform: translateX(-50%); padding: 1px 10px; border-radius: 6px; background: #1a1a1fe6; color: var(--text); }
  .living .what { border-color: #ffffff24; background: #1a1a1fd9; }
  .parts { position: absolute; z-index: 1; top: 12px; left: 12px; display: flex; gap: 6px; }
  .parts button { padding: 5px 12px; border: 1px solid #ffffff1f; border-radius: 6px; background: #1a1a1fe6; color: var(--text2); font: inherit; font-size: 12px; line-height: 16px; cursor: pointer; }
  .parts button.lit { background: #45454cf2; color: var(--text); }
  .parts button:hover { border-color: #ffffff4d; }
  .looks { width: 220px; }
  .spots { position: absolute; z-index: 3; bottom: 14px; left: 50%; width: 220px; transform: translateX(-50%); }
  .ring { bottom: 48px !important; height: auto !important; }
  .ring, .ring :global(canvas), .ring :global(.names) { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ring :global(canvas) { cursor: grab; touch-action: none; outline-offset: -3px; }
  .ring :global(canvas.held) { cursor: grabbing; }
  .ring :global(.names) { pointer-events: none; }
  .ring :global(.name) { position: absolute; left: 0; top: 0; padding: 4px 8px; border-radius: 6px; font-size: 12px; line-height: 15px; text-align: center; white-space: nowrap; color: #bdbec4; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .25s; text-shadow: 0 0 6px #0c0c0d, 0 0 2px #0c0c0d; }
  .ring :global(.name b) { display: block; font-weight: 500; color: var(--text); }
  .ring :global(.name.on) { opacity: 1; visibility: visible; pointer-events: auto; }
  .ring :global(.name.part) { pointer-events: none; }
  .ring :global(.name.on.dim) { opacity: .35; }
  .ring :global(.name:hover), .ring :global(.name.only) { background: #2a2a2ccc; }
  .ring :global(.card) { position: absolute; left: 0; top: 0; z-index: 2; width: 178px; padding: 10px 12px; border: 1px solid var(--control-border); border-radius: 8px; background: var(--bg2); font-size: 12px; line-height: 16px; color: var(--text2); pointer-events: none; opacity: 0; }
  .ring :global(.card.on) { opacity: 1; }
  .ring :global(.card strong) { display: block; font-size: 13px; color: var(--text); }
  .ring :global(.meter) { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; height: 34px; margin-top: 8px; }
  .ring :global(.meter i) { align-self: end; min-height: 2px; border-radius: 1px; }
  .ring :global(.ends) { display: flex; justify-content: space-between; }
  @container (max-width: 560px) { .looks { position: absolute; z-index: 1; top: 64px; left: 50%; transform: translateX(-50%); } .parts { top: 52px; left: 50%; transform: translateX(-50%); } }
  .room { position: relative; container-type: inline-size; display: flex; flex-direction: column; background: var(--bg1); }
  .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; transition: opacity .2s; cursor: grab; touch-action: none; }
  canvas.hit { cursor: pointer; }
  canvas.dragging { cursor: grabbing; }
  canvas:focus-visible { outline-offset: -3px; border-radius: 6px; }
  .waiting canvas { opacity: .45; }
  p { position: absolute; inset: auto 16px 24px; margin: 0; text-align: center; font-size: 14px; color: var(--text2); }
  .leave { position: absolute; top: 12px; right: 12px; z-index: 1; opacity: .5; }
  .leave:hover, .leave:focus-within { opacity: 1; }
  .leave, .spots, .parts, .key, .ring :global(.names) { transition: opacity .4s; }
  .idle .leave, .idle .spots, .idle .parts, .idle .key, .idle .ring :global(.names), .idle .ring :global(.card), .idle :global(.pad) { opacity: 0; }
  .idle .leave, .idle .spots, .idle .parts, .idle .ring :global(.name), .idle .spots :global(*), .idle .leave :global(*), .idle :global(.pad), .idle :global(.pad *) { pointer-events: none !important; }
  .idle, .idle :global(*) { cursor: none !important; }
</style>
