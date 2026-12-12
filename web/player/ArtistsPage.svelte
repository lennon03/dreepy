<script lang="ts">
  import Art from "./Art.svelte";
  import PageHeader from "./PageHeader.svelte";
  import VirtualList from "./VirtualList.svelte";
  import { lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
</script>
<PageHeader title="Artists" />
<div class="body">
  {#if !lib.artists.length}<div class="empty">No artists yet.</div>
  {:else}
    <VirtualList items={lib.artists} rowHeight={56}>
      {#snippet row(a, i)}
        <button class="item" class:alt={i % 2 === 1} onclick={() => nav.go({ kind: "artist", name: a.name })}>
          <Art id={a.artTrack?.id ?? null} size={40} radius={20} />
          <span class="n ellipsis">{a.name}</span>
          <span class="muted">{a.albums.length} {a.albums.length === 1 ? "album" : "albums"} · {a.trackCount} tracks</span>
        </button>
      {/snippet}
    </VirtualList>
  {/if}
</div>
<style>
  .body { flex: 1; min-height: 0; }
  .item { display: flex; align-items: center; gap: 12px; width: 100%; height: 56px; padding: 0 16px; background: none; border: 0; text-align: left; }
  .item.alt { background: var(--row-alt); }
  .item:hover { background: var(--row-hover); }
  .n { flex: 1; font-weight: 600; }
</style>
