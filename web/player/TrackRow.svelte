<script lang="ts">
  // track_listing/track_item.rs
  import { player } from "../core";
  import type { Track } from "../../shared/types";
  import { toggleLike } from "./actions";
  import { lib } from "./library.svelte";
  import { fmtTime, touch } from "./nav.svelte";
  import Art from "./ui/Art.svelte";
  import Icon from "./ui/Icon.svelte";
  import SpatialBadge from "./ui/SpatialBadge.svelte";
  let { track: t, index, number, numWidth = 1, art = false, artist = true, height = 39, onplay, onmenu, move }: {
    track: Track; index: number; number?: number; numWidth?: number; art?: boolean; artist?: boolean; height?: number;
    onplay: () => void; onmenu: (e: MouseEvent) => void; move?: (from: number, to: number) => void;
  } = $props();
  const liked = $derived(lib.liked.has(t.id));
  let over = $state(0); // -1 above, 1 below
  const TYPE = "text/x-sev-row";
</script>
<div class="row" class:alt={index % 2 === 1} class:cur={player.current?.id === t.id} class:up={over < 0} class:dn={over > 0} style:height="{height}px"
  role="button" tabindex="0" draggable={!!move && !touch()}
  ondragstart={(e) => e.dataTransfer?.setData(TYPE, String(index))}
  ondragover={(e) => { if (!move || !e.dataTransfer?.types.includes(TYPE)) return; e.preventDefault(); over = e.offsetY < height / 2 ? -1 : 1; }}
  ondragleave={() => (over = 0)}
  ondrop={(e) => {
    const from = Number(e.dataTransfer?.getData(TYPE) || NaN);
    const to = index + (over > 0 ? 1 : 0);
    over = 0;
    if (move && Number.isInteger(from)) { e.preventDefault(); move(from, to > from ? to - 1 : to); }
  }}
  onclick={() => { if (touch()) onplay(); }} ondblclick={() => { if (!touch()) onplay(); }} onkeydown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onplay(); }} oncontextmenu={onmenu}>
  {#if number !== undefined}<span class="num" style:min-width="{numWidth}ch">{number}</span>{/if}
  {#if art}<span class="art"><Art id={t.hasArt ? t.id : null} size={22} radius={3} /></span>{/if}
  <span class="ellipsis title">{t.title}</span>
  {#if artist}<span class="ellipsis artist">{t.artist}</span>{/if}
  {#if t.spatial}<SpatialBadge />{/if}
  {#if t.capped}<span class="capped" title="Clipping protection held this song's gain back, so it plays quieter than the others">capped</span>{/if}
  <button class="star" class:liked aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} onclick={(e) => { e.stopPropagation(); toggleLike([t.id]); }} ondblclick={(e) => e.stopPropagation()}>
    <Icon name={liked ? "star-filled" : "star"} size={14} />
  </button>
  <span class="time">{fmtTime(t.durationSec)}</span>
</div>
<style>
  .row { position: relative; display: flex; align-items: center; padding: 6px 12px; line-height: 26px; }
  .alt { background: var(--row-alt); }
  .cur { background: var(--row-current); }
  .row:hover { background: var(--row-hover); }
  .up::before, .dn::before { content: ""; position: absolute; left: 0; right: 0; height: 2px; background: var(--primary); pointer-events: none; }
  .up::before { top: -1px; } .dn::before { bottom: -1px; }
  .num { flex: none; margin-right: 12px; text-align: right; color: var(--text2); }
  .art { margin-right: 12px; }
  .title { margin-right: auto; font-weight: 600; }
  .artist { margin-left: 12px; font-size: 14px; font-weight: 300; color: var(--text2); flex-shrink: 2; }
  .capped { flex: none; margin-left: 10px; padding: 0 6px; font-size: 11px; line-height: 16px; border: 1px solid var(--warn); border-radius: 4px; color: var(--warn); }
  .star { flex: none; display: flex; align-items: center; justify-content: center; width: 27px; height: 27px; margin-left: 10px; border-radius: 4px; color: var(--text2); }
  .star:hover { background: var(--nav-hover); }
  .star.liked { color: var(--primary); }
  .time { flex: none; min-width: 60px; margin-left: 10px; padding-left: 10px; text-align: right; border-left: 1px solid var(--border); }
</style>
