<script lang="ts">
  // Library and Equalizer as two browser-style tabs; shown while the equalizer is open.
  import { nav } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  const onEq = $derived(nav.settings === "equalizer");
</script>
<div class="strip" role="tablist" aria-label="Pages">
  <div class="tab" class:on={!onEq}>
    <button role="tab" aria-selected={!onEq} onclick={() => (nav.settings = null)}><Icon name="books" size={16} />Library</button>
  </div>
  <div class="tab" class:on={onEq} onauxclick={(e) => { if (e.button === 1) nav.closeEq(); }} role="presentation">
    <button role="tab" aria-selected={onEq} onclick={() => nav.openEq()}><Icon name="adjustments" size={16} />Equalizer</button>
    <button class="x" aria-label="Close equalizer" onclick={() => nav.closeEq()}><Icon name="x" size={14} /></button>
  </div>
</div>
<style>
  .strip { flex: none; display: flex; align-items: flex-end; height: 34px; margin-bottom: -6px; }
  .tab { position: relative; display: flex; align-items: center; width: 170px; height: 34px; border-radius: 8px 8px 0 0; font-size: 14px; color: var(--text2); }
  .tab:hover { background: var(--nav-hover); }
  .tab.on { background: var(--bg1); color: var(--text); z-index: 1; }
  .tab button[role="tab"] { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 28px 0 12px; border-radius: 8px 8px 0 0; color: inherit; white-space: nowrap; }
  .x { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; color: inherit; }
  .x:hover { background: var(--nav-hover); }
</style>
