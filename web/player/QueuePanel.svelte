<script lang="ts">
  // queue.rs: click selects, double click plays, drag moves
  import { player } from "../core";
  import { queueMenu } from "./actions";
  import { fmtTime, nav, touch } from "./nav.svelte";
  import Art from "./ui/Art.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  const TYPE = "text/x-sev-queue";
  let list = $state<{ reveal(i: number): void }>();
  let picked = $state(-1);
  let from = $state(-1);
  let over = $state<{ i: number; below: boolean } | null>(null);
  $effect(() => { list?.reveal(player.index); });
  $effect(() => { player.queue.length; picked = -1; });
  function drop(e: DragEvent, i: number) {
    e.preventDefault();
    const f = from, to = i + (over?.below ? 1 : 0);
    from = -1; over = null;
    if (f >= 0) { player.move(f, to > f ? to - 1 : to); picked = -1; }
  }
</script>
<aside class="panel" style:width="{nav.ui.size.queue}px" aria-label="Queue">
  <ViewHeader title="Queue" back={false}>
    {#snippet rights()}
      <div class="nav-group"><button class="btn lg minimal" onclick={() => player.clear()} disabled={!player.queue.length}><Icon name="trash" size={14} />Clear</button></div>
      <div class="nav-group"><button class="nav-btn" onclick={() => nav.togglePanel("queue")} use:tip={"Close"}><Icon name="x" /></button></div>
    {/snippet}
  </ViewHeader>
  <VirtualList bind:this={list} items={player.queue} rowHeight={60}>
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
</aside>
<style>
  aside { flex: none; display: flex; flex-direction: column; }
  @media (max-width: 700px) { aside { width: 100% !important; } }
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
  .l2 { display: flex; font-size: 14px; color: var(--text2); }
  .d { margin-left: auto; padding-left: 6px; }
</style>
