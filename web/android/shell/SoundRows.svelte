<script lang="ts">
  // The app's own row on the Sound page (core/host.ts soundRows).
  import Icon from "../../player/ui/Icon.svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import { ui } from "./state.svelte";
</script>

<div class="look"><Icon name="music" size={20} /><span>Album art in the background</span><Switch label="Album art in the background" checked={ui.backdrop} onchange={(on) => (ui.backdrop = on)} /></div>

<div class="look"><Icon name="microphone-2" size={20} /><span id="seek-style">Seek bar</span>
  <div class="pick" role="radiogroup" aria-labelledby="seek-style">
    {#each [["bars", "Loudness bars"], ["line", "Thin line"]] as const as [id, name] (id)}
      <button class="press" role="radio" aria-checked={ui.seek === id} onclick={() => (ui.seek = id)}>{name}</button>
    {/each}
  </div>
</div>

<div class="look"><Icon name="eye-off" size={20} /><span>Reduce glass effects</span><Switch label="Reduce glass effects" checked={ui.solid} onchange={(on) => (ui.solid = on)} /></div>

<div class="look"><Icon name="refresh" size={20} /><span>Fast animations</span><Switch label="Fast animations" checked={ui.fast} onchange={(on) => (ui.fast = on)} /></div>

<style>
  .look { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; border-top: 1px solid var(--line); }
  .look > :global(.icon) { color: var(--text2); }
  span { flex: 1; min-width: 0; font-weight: 500; }
  .pick { display: flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--bg2); }
  .pick button { min-height: 36px; padding: 0 10px; border-radius: 8px; font-size: 13px; font-weight: 600; color: var(--text2); }
  .pick [aria-checked=true] { background: var(--primary); color: var(--primary-text); }
</style>
