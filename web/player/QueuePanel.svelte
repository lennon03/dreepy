<script lang="ts">
  import { player } from "../core";
  import Art from "./Art.svelte";
  import Icon from "./Icon.svelte";
  import VirtualList from "./VirtualList.svelte";
  import { fmtTime, nav, openMenu } from "./nav.svelte";
  let list = $state<{ scrollToIndex(i: number): void }>();
  let dragFrom = $state(-1);
  let dragOver = $state(-1);
  $effect(() => { player.index; list?.scrollToIndex(player.index); });
</script>
<aside class="panel q">
  <div class="head"><h2>Queue</h2><span class="grow"></span>
    <button class="btn" onclick={() => player.clear()} disabled={!player.queue.length}><Icon name="trash" size={14} /> Clear</button>
    <button class="icon-btn" onclick={() => (nav.queueOpen = false)} aria-label="Close queue"><Icon name="close" /></button>
  </div>
  <div class="body">
    {#if !player.queue.length}<div class="empty">The queue is empty.</div>
    {:else}
      <VirtualList bind:this={list} items={player.queue} rowHeight={56} overscan={4}>
        {#snippet row(t, i)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item" class:cur={i === player.index} class:over={dragOver === i && dragFrom !== i} draggable="true"
            ondragstart={(e) => { dragFrom = i; e.dataTransfer?.setData("text/plain", String(i)); }}
            ondragover={(e) => { if (dragFrom >= 0) { e.preventDefault(); dragOver = i; } }}
            ondrop={(e) => { e.preventDefault(); if (dragFrom >= 0) player.move(dragFrom, i); dragFrom = dragOver = -1; }}
            ondragend={() => { dragFrom = dragOver = -1; }}
            ondblclick={() => player.jumpTo(i)} oncontextmenu={(e) => openMenu(e, [t])}>
            <Art id={t.hasArt ? t.id : null} size={40} radius={4} />
            <button class="txt" onclick={() => player.jumpTo(i)}><span class="ellipsis t">{t.title}</span><span class="ellipsis muted">{t.artist}</span></button>
            <span class="muted dur">{fmtTime(t.durationSec)}</span>
            <button class="icon-btn rm" onclick={() => player.removeAt(i)} aria-label="Remove from queue"><Icon name="close" size={14} /></button>
          </div>
        {/snippet}
      </VirtualList>
    {/if}
  </div>
</aside>
<style>
  .q { display: flex; flex-direction: column; width: 320px; min-height: 0; }
  .head { display: flex; align-items: center; gap: 8px; padding: 12px; height: 56px; border-bottom: 1px solid var(--border); }
  h2 { font-size: 18px; }
  .grow { flex: 1; }
  .body { flex: 1; min-height: 0; }
  .item { display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 8px 0 12px; }
  .item:hover { background: var(--row-hover); }
  .item.cur { background: var(--row-current); }
  .item.cur .t { color: var(--toggled); }
  .item.over { box-shadow: inset 0 2px 0 var(--primary); }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; background: none; border: 0; text-align: left; padding: 0; }
  .t { font-weight: 600; }
  .dur { font-variant-numeric: tabular-nums; font-size: 13px; }
  .rm { visibility: hidden; width: 26px; height: 26px; }
  .item:hover .rm { visibility: visible; }
</style>
