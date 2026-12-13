<script lang="ts">
  // The profile's fixed filters in short, with their switch and a way into the EQ tab.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import { sgn } from "./util";

  let { onpeq }: { onpeq: () => void } = $props();
  const s = $derived(app.settings);
</script>

<div class="sec"><span class="sec-title">EQ</span><label class="sw">On<input class="check" type="checkbox" aria-label="EQ on" bind:checked={s.fixedEnabled} /></label></div>
<button class="link" class:dim={!s.fixedEnabled} onclick={onpeq}>
  <span><b>{s.profiles.find((p) => p.id === s.profileId)?.name}</b><small>{s.fixedFilters.map((f) => `${f.freq} Hz ${sgn(f.gainDb)} dB${f.enabled === false ? " (off)" : ""}`).join(", ") || "None yet"}</small></span>
  <span class="open">Edit in EQ<Icon name="chevron-right" size={16} /></span>
</button>

<style>
  .link { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 14px; text-align: left; font-size: 14px; border: 1px solid var(--line); border-radius: 6px; background: var(--row-alt); }
  .link:hover { background: var(--nav-hover); }
  .link span { display: flex; flex-direction: column; }
  .link .open { flex: none; flex-direction: row; align-items: center; gap: 4px; color: var(--text2); }
  .link:hover .open { color: var(--text); }
  .link b { font-weight: 500; line-height: 20px; }
  .link small { font-size: var(--fs-hint); line-height: var(--lh-hint); color: var(--text2); }
  .sec { display: flex; align-items: center; margin: 0 0 8px; }
  .sw { display: flex; align-items: center; gap: 8px; margin-left: auto; font-size: 14px; color: var(--text); }
  .dim { opacity: .6; }
</style>
