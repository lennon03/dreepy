<script lang="ts">
  import { api, app } from "../core";
  import Icon from "./Icon.svelte";
  import PageHeader from "./PageHeader.svelte";
  import { nav } from "./nav.svelte";
  import { newPlaylist } from "./actions";
</script>
<PageHeader title="Playlists">
  <button class="btn primary" onclick={() => newPlaylist()}><Icon name="plus" size={14} /> New playlist</button>
</PageHeader>
<div class="body">
  {#each app.playlists as p (p.id)}
    <button class="item" onclick={() => nav.go({ kind: "playlist", id: p.id })}>
      <span class="ic"><Icon name="playlists" /></span>
      <span class="n ellipsis">{p.name}</span><span class="muted">{p.trackIds.length} tracks</span>
    </button>
  {:else}<div class="empty">No playlists yet. Create one, then add songs from any track's menu.</div>{/each}
</div>
<style>
  .body { flex: 1; min-height: 0; overflow-y: auto; }
  .item { display: flex; align-items: center; gap: 12px; width: 100%; height: 52px; padding: 0 16px; background: none; border: 0; text-align: left; }
  .item:nth-child(even) { background: var(--row-alt); }
  .item:hover { background: var(--row-hover); }
  .ic { width: 36px; height: 36px; display: grid; place-items: center; background: var(--art-bg); border-radius: 6px; color: var(--text-2); }
  .n { flex: 1; font-weight: 600; }
</style>
