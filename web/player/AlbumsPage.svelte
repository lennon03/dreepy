<script lang="ts">
  import { app } from "../core";
  import AlbumGrid from "./AlbumGrid.svelte";
  import PageHeader from "./PageHeader.svelte";
  import { lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
</script>
<PageHeader title="Albums" />
<div class="body">
  {#if lib.albums.length}<AlbumGrid albums={lib.albums} />
  {:else if app.scan.running}<div class="empty">Scanning your library...</div>
  {:else}<div class="empty">No music yet.<br /><br /><button class="btn primary" onclick={() => nav.go({ kind: "settings" })}>Add a music folder</button></div>{/if}
</div>
<style>.body { flex: 1; min-height: 0; padding-top: 16px; }</style>
