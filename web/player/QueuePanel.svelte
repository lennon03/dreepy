<script lang="ts">
  // queue.rs: click selects, double click plays, drag moves. While an Atmos song plays, a second tab isolates its parts.
  import { player } from "../core";
  import { queueMenu } from "./actions";
  import { fmtTime, nav, touch } from "./nav.svelte";
  import Art from "./ui/Art.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  import IsolatePanel from "./spatial/IsolatePanel.svelte";
  // flat: in theatre mode (queue.rs, Surface::Flat), no header, the rows on the background
  let { flat = false }: { flat?: boolean } = $props();
  const TYPE = "text/x-sev-queue";
  let list = $state<{ reveal(i: number): void }>();
  const spatial = $derived(!!player.current?.spatial);
  const tab = $derived(spatial && !flat ? nav.queueTab : "queue");
  const arrows = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    nav.queueTab = tab === "queue" ? "isolate" : "queue";
    ((e.currentTarget as HTMLElement).querySelector(`[data-tab=${nav.queueTab}]`) as HTMLElement).focus();
  };
  let picked = $state(-1);
  let from = $state(-1);
  let over = $state<{ i: number; below: boolean } | null>(null);
  /** Escape takes the selection first. */
  export function unpick(): boolean { const had = picked >= 0; picked = -1; return had; }
  $effect(() => { list?.reveal(player.index); });
  $effect(() => { player.queue.length; picked = -1; });
  function drop(e: DragEvent, i: number) {
    e.preventDefault();
    const f = from, to = i + (over?.below ? 1 : 0);
    from = -1; over = null;
    if (f >= 0) { player.move(f, to > f ? to - 1 : to); picked = -1; }
  }
</script>
<aside class:panel={!flat} class:flat style:width={flat ? null : `${nav.ui.size.queue}px`} aria-label={tab === "queue" ? "Queue" : "Isolation"}>
  {#if !flat}
  <ViewHeader title={spatial ? undefined : "Queue"} back={false}>
    {#snippet rights()}
      {#if spatial}
        <div class="tabs" role="tablist" aria-label="Panel" tabindex="-1" onkeydown={arrows}>
          {#each [["queue", "Queue"], ["isolate", "Isolation"]] as const as [id, name] (id)}
            <button role="tab" data-tab={id} aria-selected={tab === id} tabindex={tab === id ? 0 : -1} onclick={() => (nav.queueTab = id)}>{name}{#if id === "isolate" && player.solo}<i></i>{/if}</button>
          {/each}
        </div>
        {#if tab === "queue"}<div class="nav-group"><button class="nav-btn" onclick={() => player.clear()} use:tip={"Clear"}><Icon name="trash" size={16} /></button></div>{/if}
      {:else}<div class="nav-group"><button class="btn lg minimal" onclick={() => player.clear()} disabled={!player.queue.length}><Icon name="trash" size={14} />Clear</button></div>{/if}
      <div class="nav-group"><button class="nav-btn" onclick={() => nav.togglePanel("queue")} use:tip={"Close"}><Icon name="x" /></button></div>
    {/snippet}
  </ViewHeader>
  {/if}
  {#if tab === "isolate"}<IsolatePanel />{:else}
  <VirtualList bind:this={list} items={player.queue} rowHeight={60} fade={flat}>
    {#snippet row(t, i)}
      <div class="it" class:alt={i % 2 === 1} class:cur={i === player.index} class:sel={i === picked} class:drag={i === from}
        class:up={over?.i === i && !over.below} class:dn={over?.i === i && over.below} role="button" tabindex="0" draggable={!touch()}
        ondragstart={(e) => { from = i; e.dataTransfer?.setData(TYPE, String(i)); }}
        ondragover={(e) => { if (from < 0) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); over = { i, below: e.clientY - r.top > 30 }; }}
        ondrop={(e) => drop(e, i)} ondragend={() => { from = -1; over = null; }}
        onclick={() => { if (touch()) player.jumpTo(i); else picked = i; }} ondblclick={() => { if (!touch()) player.jumpTo(i); }}
        onkeydown={(e) => { if (e.key === "Enter") player.jumpTo(i); else if (e.key === "Delete") player.removeAt(i); }}
        oncontextmenu={(e) => { picked = i; nav.openMenu(e, queueMenu(t, i)); }}>
        <Art id={t.hasArt ? t.id : null} size={36} radius={4} />
        <div class="tx">
          <div class="ellipsis t">{t.title}</div>
          <div class="l2"><span class="ellipsis">{t.artist}</span><span class="d">{fmtTime(t.durationSec, true)}</span></div>
        </div>
      </div>
    {/snippet}
  </VirtualList>
  {/if}
</aside>
<style>
  aside { flex: none; display: flex; flex-direction: column; }
  @media (max-width: 700px) { aside { width: 100% !important; } }
  .tabs { flex: 1; min-width: 0; display: flex; gap: 14px; padding-left: 5px; }
  .tabs button { position: relative; display: flex; align-items: center; gap: 6px; font-size: 16px; line-height: 28px; font-weight: 600; color: var(--text2); }
  .tabs button:hover, .tabs [aria-selected=true] { color: var(--text); }
  .tabs [aria-selected=true]::after { content: ""; position: absolute; left: 0; right: 0; bottom: -11px; height: 2px; background: var(--toggled); }
  .tabs i { width: 6px; height: 6px; border-radius: 50%; background: var(--toggled); }
  .it { position: relative; display: flex; gap: 11px; height: 60px; padding: 12px 14px; cursor: pointer; }
  .alt { background: var(--row-alt); }
  .cur { background: var(--row-current); }
  .it:hover { background: var(--row-hover); }
  .it.sel { background: var(--row-sel); }
  .it.sel.alt { background: var(--row-sel-alt); }
  .it:active { background: var(--row-active); }
  .drag { opacity: .5; }
  .up::before, .dn::before { content: ""; position: absolute; left: 0; right: 0; height: 2px; background: var(--primary); pointer-events: none; z-index: 1; }
  .up::before { top: -1px; } .dn::before { bottom: -1px; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 15px; line-height: 18px; margin-top: -1px; }
  .t { font-weight: 700; }
  aside.flat { flex: 1; min-width: 0; min-height: 0; width: 100%; }
  .flat .it { border-radius: 6px; }
  .flat .alt { background: none; }
  .flat .cur { background: rgb(241 242 244 / .1); }
  .flat .it:hover { background: rgb(241 242 244 / .08); }
  .flat .it.sel { background: rgb(241 242 244 / .18); }
  .flat .it:active { background: rgb(241 242 244 / .14); }
  .l2 { display: flex; font-size: 14px; color: var(--text2); }
  .d { margin-left: auto; padding-left: 6px; }
</style>
