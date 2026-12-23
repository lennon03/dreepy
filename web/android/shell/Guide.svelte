<script lang="ts">
  // The guide, inside the shell so the music goes on: the web's page, its links taken here before they leave the player.
  import Docs from "../../docs/Docs.svelte";
  import PageBar from "./PageBar.svelte";
  let { page }: { page: string } = $props();
</script>
<PageBar title="Guide" />
<div class="doc"><Docs {page} /></div>
<style>
  .doc { flex: 1; min-height: 0; }
  .doc :global(.page) { height: 100%; padding: 0 16px 16px; }
  .doc :global(nav.top) { display: none; } /* the bar above has the way back */
</style>
