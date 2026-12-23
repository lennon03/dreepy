<script lang="ts">
  // The app's own row on the Sound page (core/host.ts soundRows).
  import Icon from "../../player/ui/Icon.svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import { ui } from "./state.svelte";
</script>

<div class="look"><Icon name="music" size={20} /><span>Album art in the background</span><Switch label="Album art in the background" checked={ui.backdrop} onchange={(on) => (ui.backdrop = on)} /></div>

<style>
  .look { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; border-top: 1px solid var(--line); }
  .look > :global(.icon) { color: var(--text2); }
  span { flex: 1; min-width: 0; font-weight: 500; }
</style>
