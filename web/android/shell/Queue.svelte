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
  import { dragRow, shifted, type Drag } from "./drag";
  import MiniPlayer from "./MiniPlayer.svelte";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";

  const ROW = 64, HEAD = 64, PEEK = 48;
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
    if (b) { b.style.opacity = String(Math.max(0, 1 - q * 3)); b.inert = q > 0.5; }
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
  let drag = $state<Drag | null>(null);
  const grab = (e: PointerEvent, i: number) => dragRow(e, i, {
    view: panel.querySelector<HTMLElement>(".view")!, row: ROW, count: player.queue.length, set: (d) => (drag = d), move: (from, to) => player.move(from, to),
  });

  // what plays when this song ends, as far as it is decided: shuffle picks only then
  const upNext = $derived.by(() => {
    if (player.repeat === "one") return player.current?.title ?? "";
    if (player.shuffle && player.queue.length > 1) return "a random song";
    return (player.queue[player.index + 1] ?? (player.repeat === "all" ? player.queue[0] : null))?.title ?? "nothing, the queue ends";
  });

  const spatial = $derived(!!player.current?.spatial);
  const tab = $derived(spatial ? nav.queueTab : "queue");
</script>
<div class="queue" class:open={ui.queue} bind:clientHeight={height}>
  <div class="head noswipe" bind:this={head} use:swipeY={swipe}><MiniPlayer label="Back to Now Playing" onopen={() => ui.closeQueue()} /></div>
  <div class="panel noswipe" bind:this={panel}>
    <div class="bar" use:swipeY={swipe}>
      <button class="pull" aria-expanded={ui.queue} onclick={() => (ui.queue ? ui.closeQueue() : (ui.queue = true))}><span class="grip"></span>{#if !ui.queue}<span class="next ellipsis"><span>Up next:</span> {upNext}</span>{:else if !spatial}<span>Queue</span>{/if}</button>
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
            <div class="item" class:lifted={drag?.from === i} use:shift={{ y: shifted(drag, i, ROW), dragging: !!drag }}>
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
  .panel { position: absolute; left: 0; right: 0; top: 64px; bottom: 0; display: flex; flex-direction: column; background: var(--panel-bg, var(--bg2)); border-radius: 16px 16px 0 0; }
  .queue:not(.open) .panel { background: #242425cc; }
  .bar { flex: none; position: relative; display: flex; align-items: center; gap: 8px; height: 48px; padding: 0 8px; touch-action: none; }
  .next { max-width: 100%; padding: 0 16px; font-size: 14px; }
  .next span { color: var(--text2); }
  .pull { position: absolute; inset: 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 13px; font-weight: 600; }
  .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--control-border-hover); }
  .tabs { position: relative; display: flex; gap: 4px; }
  .tabs button { min-height: 36px; padding: 0 8px; font-size: 13px; font-weight: 600; color: var(--text2); border-radius: 6px; }
  .tabs [aria-selected=true] { color: var(--text); background: var(--bg3); }
  .clear { position: relative; margin-left: auto; min-height: 36px; }
  .content { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--row-bg, var(--bg1)); overflow: hidden; }
  .item { height: 64px; }
  .item :global(.row) { background: var(--row-bg, var(--bg1)); }
  .item :global(.row.current) { background: var(--row-current); }
  .lifted { visibility: hidden; }
  .handle { flex: none; display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; color: var(--text2); touch-action: none; }
  .ghost { position: absolute; left: 0; right: 0; top: 0; background: var(--bg3); box-shadow: 0 6px 20px #000a; pointer-events: none; }
</style>
