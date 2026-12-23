<script lang="ts">
  // The queue: a sheet at the foot of Now Playing, pulled up to fill the screen under a small player. Handles reorder it. While an
  // Atmos song plays, its second tab is the shared Isolation panel.
  import { untrack } from "svelte";
  import { player } from "../../core";
  import { queueMenu } from "../../player/actions";
  import { fmtTime, nav } from "../../player/nav.svelte";
  import IsolatePanel from "../../player/spatial/IsolatePanel.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import VirtualList from "../../player/ui/VirtualList.svelte";
  import { sheet, shift, swipeY } from "../../motion";
  import MiniPlayer from "./MiniPlayer.svelte";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";

  const ROW = 64, HEAD = 64, PEEK = 56;
  let { body }: { body: () => HTMLElement | undefined } = $props();
  let height = $state(0);
  let head: HTMLDivElement, panel: HTMLDivElement;
  let list = $state<{ reveal(i: number): void }>();
  const travel = $derived(Math.max(1, height - HEAD - PEEK));
  const s = sheet((q) => {
    if (!panel) return;
    panel.style.transform = `translateY(${(1 - q) * travel}px)`;
    head.style.opacity = String(q);
    head.style.visibility = q > 0 ? "" : "hidden";
    const b = body();
    if (b) { b.style.opacity = String(1 - q); b.inert = q > 0.5; }
  });
  $effect(() => { travel; untrack(() => s.refresh()); });
  let goal = false, held = false, from = 0;
  $effect(() => {
    const open = ui.queue;
    untrack(() => {
      if (held) return;
      if (open && !goal) here();
      goal = open;
      s.to(open);
    });
  });
  /** Scrolls so the song that plays is near the top, with the one before it in sight. */
  function here() {
    const el = panel.querySelector(".view");
    if (el) el.scrollTop = Math.max(0, (player.index - 1) * ROW);
  }

  // the finger: from Now Playing (pull up) and from the handle (both ways)
  export function begin() { held = true; from = s.p; if (!from) here(); }
  export function follow(dy: number) { s.drag(from - dy / travel); }
  export function release(vy: number) {
    held = false;
    const open = s.p - (vy / travel) * 0.2 > 0.5;
    goal = open;
    s.to(open, -vy / travel);
    ui.queue = open;
  }
  const swipe = { start: () => { begin(); return true; }, move: follow, end: (_: number, vy: number) => release(vy) };

  // ---------- reordering ----------
  let drag = $state<{ from: number; to: number; y: number } | null>(null);
  function grab(e: PointerEvent, i: number) {
    const view = panel.querySelector<HTMLElement>(".view")!;
    const box = view.getBoundingClientRect(), row = (e.currentTarget as HTMLElement).closest<HTMLElement>(".item")!.getBoundingClientRect();
    const hold = e.clientY - row.top, max = view.scrollHeight - view.clientHeight;
    let scroll = view.scrollTop, y = e.clientY, speed = 0, frame = 0;
    const place = () => {
      const to = Math.min(player.queue.length - 1, Math.max(0, Math.floor((y - box.top + scroll) / ROW)));
      drag = { from: i, to, y: y - hold - box.top };
    };
    // near the top or the bottom the list runs on
    const run = () => {
      frame = 0;
      if (!speed) return;
      scroll = Math.min(max, Math.max(0, scroll + speed));
      view.scrollTop = scroll;
      place();
      frame = requestAnimationFrame(run);
    };
    const move = (m: PointerEvent) => {
      y = m.clientY;
      speed = y < box.top + 56 ? -8 : y > box.bottom - 56 ? 8 : 0;
      place();
      if (speed && !frame) frame = requestAnimationFrame(run);
    };
    const up = (u: PointerEvent) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      cancelAnimationFrame(frame);
      const d = drag;
      drag = null;
      if (d && u.type === "pointerup") player.move(d.from, d.to);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    place();
  }
  const moved = (i: number) => (!drag || i === drag.from ? 0 : drag.from < i && i <= drag.to ? -ROW : drag.to <= i && i < drag.from ? ROW : 0);

  const spatial = $derived(!!player.current?.spatial);
  const tab = $derived(spatial ? nav.queueTab : "queue");
</script>
<div class="queue" class:open={ui.queue} bind:clientHeight={height}>
  <div class="head noswipe" bind:this={head} use:swipeY={swipe}><MiniPlayer label="Back to Now Playing" onopen={() => (ui.queue = false)} /></div>
  <div class="panel noswipe" bind:this={panel}>
    <div class="bar" use:swipeY={swipe}>
      <button class="pull" aria-expanded={ui.queue} onclick={() => (ui.queue = !ui.queue)}><span class="grip"></span>{#if !(ui.queue && spatial)}<span>Queue</span>{/if}</button>
      {#if ui.queue}
        {#if spatial}
          <div class="tabs" role="tablist" aria-label="Panel">
            {#each [["queue", "Queue"], ["isolate", "Isolation"]] as const as [id, name] (id)}
              <button class="press" role="tab" aria-selected={tab === id} onclick={() => (nav.queueTab = id)}>{name}</button>
            {/each}
          </div>
        {/if}
        {#if tab === "queue"}<button class="btn minimal clear" disabled={!player.queue.length} onclick={() => { player.clear(); ui.closeNow(); }}><Icon name="trash" size={14} />Clear</button>{/if}
      {/if}
    </div>
    <div class="content">
      {#if tab === "isolate"}{#if ui.queue}<IsolatePanel />{/if}
      {:else}
        <VirtualList bind:this={list} items={player.queue} rowHeight={ROW}>
          {#snippet row(t, i)}
            <div class="item" class:lifted={drag?.from === i} use:shift={{ y: moved(i), dragging: !!drag }}>
              <Row art={t.hasArt ? t.id : null} title={t.title} sub="{t.artist} • {fmtTime(t.durationSec)}" current={i === player.index} dim={i < player.index}
                onpick={() => player.jumpTo(i)} onmore={(e) => nav.openMenu(e, queueMenu(t, i))}>
                {#snippet end()}<button class="handle noswipe" aria-label="Move {t.title}" onpointerdown={(e) => grab(e, i)} onclick={(e) => e.stopPropagation()}
                  onkeydown={(e) => { if (e.key === "ArrowUp") player.move(i, i - 1); else if (e.key === "ArrowDown") player.move(i, i + 1); else if (e.key === "Delete") player.removeAt(i); }}><Icon name="menu-2" size={18} /></button>{/snippet}
              </Row>
            </div>
          {/snippet}
        </VirtualList>
        {#if drag}
          {@const t = player.queue[drag.from]}
          {#if t}<div class="ghost" style:transform="translateY({drag.y}px)"><Row art={t.hasArt ? t.id : null} title={t.title} sub={t.artist} onpick={() => {}}>
            {#snippet end()}<span class="handle"><Icon name="menu-2" size={18} /></span>{/snippet}</Row></div>{/if}
        {/if}
      {/if}
    </div>
  </div>
</div>
<style>
  .queue { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
  .head, .panel { pointer-events: auto; }
  .head { position: absolute; left: 0; right: 0; top: 0; height: 64px; }
  .panel { position: absolute; left: 0; right: 0; top: 64px; bottom: 0; display: flex; flex-direction: column; background: var(--bg2); border-radius: 16px 16px 0 0; }
  .bar { flex: none; position: relative; display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 8px; touch-action: none; }
  .pull { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 13px; font-weight: 600; }
  .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--control-border-hover); }
  .tabs { position: relative; display: flex; gap: 4px; }
  .tabs button { min-height: 36px; padding: 0 8px; font-size: 13px; font-weight: 600; color: var(--text2); border-radius: 6px; }
  .tabs [aria-selected=true] { color: var(--text); background: var(--bg3); }
  .clear { position: relative; margin-left: auto; min-height: 36px; }
  .content { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--bg1); overflow: hidden; }
  .item { height: 64px; }
  .item :global(.row) { background: var(--bg1); }
  .item :global(.row.current) { background: var(--row-current); }
  .lifted { visibility: hidden; }
  .handle { flex: none; display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; color: var(--text2); touch-action: none; }
  .ghost { position: absolute; left: 0; right: 0; top: 0; background: var(--bg3); box-shadow: 0 6px 20px #000a; pointer-events: none; }
</style>
