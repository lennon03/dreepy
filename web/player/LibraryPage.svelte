<script lang="ts">
  // Library settings, a page in its own tab like the equalizer.
  import LibrarySettings from "./LibrarySettings.svelte";
  import { nav } from "./nav.svelte";
  import Scroll from "./ui/Scroll.svelte";
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<header class="panel"><h2 class="page-title"><span class="crumb">Settings /</span> Library</h2></header>
<section class="panel"><Scroll memo="settings:library"><div class="pad"><LibrarySettings /></div></Scroll></section>
<style>
  header { flex: none; display: flex; align-items: center; padding: 8px 10px; min-height: 56px; }
  section { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .pad { max-width: 1100px; margin: 0 auto; padding: 16px; }
</style>
