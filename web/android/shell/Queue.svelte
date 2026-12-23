<script lang="ts">
  // The queue, in Now Playing's page under the song's header: shuffle and repeat, what was played this session (scroll up), what
  // comes next with a handle per row, and "Add songs to queue". While an Atmos song plays, a second tab is the shared Isolation panel.
  import { tick, untrack } from "svelte";
  import { player } from "../../core";
  import type { Track } from "../../../shared/types";
  import { cycleRepeat, queueMenu, repeatMenu } from "../../player/actions";
  import { fmtTime, nav } from "../../player/nav.svelte";
  import IsolatePanel from "../../player/spatial/IsolatePanel.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import VirtualList from "../../player/ui/VirtualList.svelte";
  import { shift } from "../../motion";
  import { dragRow, shifted, type Drag } from "./drag";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";

  const ROW = 56;
  type Item = { past: Track } | { head: "history" | "queue" } | { t: Track; i: number } | { add: true };
  const repeatName = $derived(player.repeat === "off" ? "Repeat: Off" : player.repeat === "all" ? "Repeat" : "Repeat One");

  // what may still come: the songs after this one; shuffle picks among all that have not played
  const coming = $derived.by(() => {
    const at = player.index, out: { t: Track; i: number }[] = [];
    for (let i = 0; i < player.queue.length; i++) if (i !== at && (player.shuffle ? !player.wasHeard(i) : i > at)) out.push({ t: player.queue[i]!, i });
    return out;
  });
  const past = $derived(ui.history);
  /** Rows above the "Queue" heading. */
  const above = $derived(past.length ? past.length + 1 : 0);
  const items = $derived<Item[]>([
    ...(past.length ? [{ head: "history" as const }, ...past.map((t) => ({ past: t }))] : []),
    { head: "queue" }, ...coming, { add: true },
  ]);

  let box = $state<HTMLDivElement>();
  let height = $state(0);
  const view = () => box!.querySelector<HTMLElement>(".view")!;
  // opened, or a new song: the "Queue" heading at the top, the history out of sight above it
  $effect(() => {
    const y = above * ROW;
    player.index;
    if (box) void tick().then(() => untrack(() => { view().scrollTop = y; }));
  });

  function replay(t: Track) {
    if (!player.current) { player.playTracks([t]); return; }
    player.playNext([t]);
    player.jumpTo(player.index + 1);
  }
  const askClear = () => (nav.confirm = { title: "Clear the queue?", message: "Playback stops and the queue is emptied.", label: "Clear", run: () => { player.clear(); ui.closeNow(); } });

  // ---------- reordering ----------
  let drag = $state<Drag | null>(null);
  const first = $derived(above + 1); // the list's row of the first song to come
  const move = (from: number, to: number) => { const a = coming[from], b = coming[to]; if (a && b) player.move(a.i, b.i); };
  const grab = (e: PointerEvent, row: number) => dragRow(e, row, {
    view: view(), row: ROW, first, count: first + coming.length, set: (d) => (drag = d), move: (from, to) => move(from - first, to - first),
  });

  const spatial = $derived(!!player.current?.spatial);
  const tab = $derived(spatial ? nav.queueTab : "queue");
</script>
<div class="queue">
  <div class="pills">
    <button class="glass press" class:on={player.shuffle} aria-pressed={player.shuffle} aria-label="Shuffle" onclick={() => (player.shuffle = !player.shuffle)}><Icon name="arrows-shuffle" size={21} /></button>
    <button class="glass press" class:on={player.repeat !== "off"} class:one={player.repeat === "one"} aria-label={repeatName} onclick={cycleRepeat}
      oncontextmenu={(e) => { e.preventDefault(); nav.openMenu(e, repeatMenu()); }}><Icon name={player.repeat === "one" ? "repeat-once" : "repeat"} size={21} /></button>
  </div>
  {#if spatial}
    <div class="tabs" role="tablist" aria-label="Panel">
      {#each [["queue", "Queue"], ["isolate", "Isolation"]] as const as [id, name] (id)}
        <button class="press" role="tab" aria-selected={tab === id} onclick={() => (nav.queueTab = id)}>{name}</button>
      {/each}
    </div>
  {/if}
  <div class="content noswipe" bind:this={box} bind:clientHeight={height}>
    {#if tab === "isolate"}<IsolatePanel />
    {:else}
      <VirtualList {items} rowHeight={ROW}>
        {#snippet row(r, n)}
          {#if "head" in r}
            <div class="sec"><h3>{r.head === "history" ? "History" : "Queue"}</h3>
              {#if r.head === "history"}<button class="press forget" aria-label="Clear history" onclick={() => (ui.history = [])}>Clear</button>
              {:else}<button class="press clear" aria-label="Clear queue" disabled={!player.queue.length} onclick={askClear}>Clear</button>{/if}
            </div>
          {:else if "past" in r}
            <div class="past"><Row art={r.past.hasArt ? r.past.id : null} title={r.past.title} sub={r.past.artist} onpick={() => replay(r.past)} /></div>
          {:else if "add" in r}
            <button class="add press" onclick={() => (ui.adding = true)}><span class="glass"><Icon name="plus" size={22} /></span>Add songs to queue</button>
          {:else}
            <div class="item" class:lifted={drag?.from === n} use:shift={{ y: shifted(drag, n, ROW), dragging: !!drag }}>
              <Row art={r.t.hasArt ? r.t.id : null} title={r.t.title} sub="{r.t.artist} • {fmtTime(r.t.durationSec)}"
                onpick={() => player.jumpTo(r.i)} onmore={(e) => nav.openMenu(e, queueMenu(r.t, r.i))}>
                {#snippet end()}<button class="handle noswipe" aria-label="Move {r.t.title}" onpointerdown={(e) => grab(e, n)} onclick={(e) => e.stopPropagation()}
                  onkeydown={(e) => { const at = n - first; if (e.key === "ArrowUp") move(at, at - 1); else if (e.key === "ArrowDown") move(at, at + 1); else if (e.key === "Delete") player.removeAt(r.i); }}><Icon name="menu-2" size={18} /></button>{/snippet}
              </Row>
            </div>
          {/if}
        {/snippet}
        <!-- room to scroll the history away however short the queue is -->
        {#snippet footer()}<div style:height="{Math.max(0, height - (coming.length + 2) * ROW)}px"></div>{/snippet}
      </VirtualList>
      {#if drag}
        {@const r = items[drag.from]}
        {#if r && "t" in r}<div class="ghost" style:transform="translateY({drag.y}px)"><Row art={r.t.hasArt ? r.t.id : null} title={r.t.title} sub={r.t.artist} onpick={() => {}}>
          {#snippet end()}<span class="handle"><Icon name="menu-2" size={18} /></span>{/snippet}</Row></div>{/if}
      {/if}
    {/if}
  </div>
</div>
<style>
  .queue { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .pills { flex: none; display: flex; gap: 10px; padding: 10px 24px 2px; }
  .pills button { flex: 1; display: flex; align-items: center; justify-content: center; height: 40px; border-radius: 12px; }
  .pills .on { background: #ffffffd8; color: #222; }
  .pills .one { background: var(--repeat-one); color: var(--frame); }
  .tabs { flex: none; display: flex; justify-content: center; gap: 4px; padding-top: 4px; }
  .tabs button { min-height: 32px; padding: 0 12px; font-size: 13px; font-weight: 600; color: #ffffffa8; border-radius: 16px; }
  .tabs [aria-selected=true] { color: var(--text); background: #ffffff22; }
  .content { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; margin-top: 4px; touch-action: pan-y; }
  .sec { display: flex; align-items: center; justify-content: space-between; height: 56px; padding: 0 12px 0 24px; }
  h3 { font-size: 18px; font-weight: 700; }
  .sec button { min-width: 48px; height: 40px; padding: 0 12px; font-size: 15px; color: #ffffffa8; }
  .sec button:disabled { opacity: .4; }
  .item, .past { height: 56px; }
  .content :global(.row) { height: 56px; padding-left: 24px; background: none; }
  .content :global(.row .cover), .content :global(.row .cover .art) { width: 42px !important; height: 42px !important; }
  .past { opacity: .55; }
  .add { display: flex; align-items: center; gap: 14px; width: 100%; height: 56px; padding: 0 24px; font-size: 15px; font-weight: 600; text-align: left; }
  .add span { flex: none; display: flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 8px; }
  .lifted { visibility: hidden; }
  .handle { flex: none; display: flex; align-items: center; justify-content: center; width: 52px; height: 48px; color: #ffffff80; touch-action: none; }
  .ghost { position: absolute; left: 8px; right: 8px; top: 0; border-radius: 12px; background: #3a3a44f2; box-shadow: 0 6px 20px #000a; pointer-events: none; }
  .ghost :global(.row) { padding-left: 16px; }
</style>
