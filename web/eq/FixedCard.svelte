<script lang="ts">
  // The profile's fixed filters in short, with their switch and a way into the EQ tab.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { sgn } from "./util";

  let { onpeq }: { onpeq: () => void } = $props();
  const s = $derived(app.settings);
</script>

<section class="set-sec">
<div class="set-sec-hd"><h3 class="sec-title">EQ</h3><span class="sw">On<Switch label="EQ on" checked={s.fixedEnabled} onchange={(v) => (s.fixedEnabled = v)} /></span></div>
<button class="set-card set-row link" class:dim={!s.fixedEnabled} onclick={onpeq}>
  <span><b>{s.profiles.find((p) => p.id === s.profileId)?.name}</b><small>{s.fixedFilters.map((f) => `${f.freq} Hz ${sgn(f.gainDb)} dB${f.enabled === false ? " (off)" : ""}`).join(", ") || "None yet"}</small></span>
  <span class="open">Edit in EQ<Icon name="chevron-right" size={16} /></span>
</button>
</section>

<style>
  .link { justify-content: space-between; width: 100%; text-align: left; }
  .link:hover { background: var(--nav-hover); }
  .link span { display: flex; flex-direction: column; }
  .link .open { flex: none; flex-direction: row; align-items: center; gap: 4px; color: var(--text2); }
  .link:hover .open { color: var(--text); }
  .link b { font-weight: 500; line-height: 20px; }
  .link small { font-size: var(--fs-hint); line-height: var(--lh-hint); color: var(--text2); }
  .sw { display: flex; align-items: center; gap: 8px; margin-left: auto; font-size: 14px; color: var(--text); }
  .dim { opacity: .6; }
</style>
