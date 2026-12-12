<script lang="ts">
  import { player } from "../core";
  import type { Track } from "../../shared/types";
  import VirtualList from "./VirtualList.svelte";
  import Art from "./Art.svelte";
  import Icon from "./Icon.svelte";
  import { fmtTime, nav, openMenu } from "./nav.svelte";

  let { tracks, numbers = false, art = true, album = true, playlistId, onplay, onmove, empty = "No tracks" }: {
    tracks: Track[]; numbers?: boolean; art?: boolean; album?: boolean; playlistId?: number;
    onplay?: (i: number) => void; onmove?: (from: number, to: number) => void; empty?: string;
  } = $props();

  let dragFrom = $state(-1);
  let dragOver = $state(-1);
  const play = (i: number) => (onplay ? onplay(i) : player.playTracks(tracks, i));
  function drop(i: number) {
    if (dragFrom >= 0 && dragFrom !== i) onmove?.(dragFrom, i);
    dragFrom = dragOver = -1;
  }
</script>
{#if tracks.length === 0}
  <div class="empty">{empty}</div>
{:else}
  <div class="tl" class:noalbum={!album}>
    <div class="head row">
      <span class="num">{numbers ? "#" : ""}</span><span>Title</span><span class="artist">Artist</span>{#if album}<span class="album">Album</span>{/if}<span class="dur">Time</span><span></span>
    </div>
    <div class="body">
      <VirtualList items={tracks} rowHeight={44}>
        {#snippet row(t, i)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="row item" class:cur={player.current?.id === t.id} class:alt={i % 2 === 1} class:over={dragOver === i && dragFrom !== i}
            draggable={!!onmove} ondragstart={(e) => { dragFrom = i; e.dataTransfer?.setData("text/plain", String(i)); }}
            ondragover={(e) => { if (dragFrom >= 0) { e.preventDefault(); dragOver = i; } }} ondrop={(e) => { e.preventDefault(); drop(i); }}
            ondragend={() => { dragFrom = dragOver = -1; }}
            ondblclick={() => play(i)} oncontextmenu={(e) => openMenu(e, [t], { playlistId, index: i })}>
            <span class="num">
              {#if player.current?.id === t.id && player.playing}<Icon name="volume" size={14} />{:else if numbers}{t.trackNo ?? i + 1}{:else}<button class="pbtn" onclick={() => play(i)} aria-label="Play"><Icon name="play" size={12} /></button>{/if}
            </span>
            <span class="title">{#if art}<Art id={t.hasArt ? t.id : null} size={32} radius={4} />{/if}<span class="ellipsis">{t.title}</span></span>
            <span class="artist ellipsis muted">{t.artist}</span>
            {#if album}<span class="album ellipsis muted">{t.album}</span>{/if}
            <span class="dur muted">{fmtTime(t.durationSec)}</span>
            <button class="icon-btn" aria-label="More" onclick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenu(new MouseEvent("contextmenu", { clientX: r.left, clientY: r.bottom }), [t], { playlistId, index: i }); }}><Icon name="more" size={16} /></button>
          </div>
        {/snippet}
      </VirtualList>
    </div>
  </div>
{/if}
<style>
  .tl { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .body { flex: 1; min-height: 0; }
  .row { display: grid; grid-template-columns: 44px minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr) 56px 36px; gap: 10px; align-items: center; padding: 0 12px; height: 44px; }
  .noalbum .row { grid-template-columns: 44px minmax(0, 2fr) minmax(0, 1.2fr) 56px 36px; }
  .head { height: 32px; color: var(--text-2); font-weight: 600; border-bottom: 1px solid var(--border); font-size: 13px; }
  .item.alt { background: var(--row-alt); }
  .item:hover { background: var(--row-hover); }
  .item.cur { background: var(--row-current); }
  .item.cur .title { color: var(--toggled); }
  .item.over { box-shadow: inset 0 2px 0 var(--primary); }
  .num { text-align: center; color: var(--text-2); }
  .title { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .dur { text-align: right; font-variant-numeric: tabular-nums; }
  .pbtn { background: none; border: 0; color: var(--text-2); display: none; padding: 4px; }
  .item:hover .pbtn { display: inline-grid; }
  .item .icon-btn { visibility: hidden; }
  .item:hover .icon-btn { visibility: visible; }
</style>
