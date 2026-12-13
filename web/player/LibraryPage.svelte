<script lang="ts">
  // Library settings, a page in its own tab like the equalizer.
  import LibrarySettings from "./LibrarySettings.svelte";
  import { nav } from "./nav.svelte";
  import Scroll from "./ui/Scroll.svelte";
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<header class="panel"><div class="set-hd"><h2 class="page-title"><span class="crumb">Settings /</span> Library</h2></div></header>
<section class="panel"><Scroll memo="settings:library"><div class="set-col"><LibrarySettings /></div></Scroll></section>
<style>
  header { flex: none; }
  section { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
</style>
