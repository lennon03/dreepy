<script lang="ts">
  // Library, Library settings, Equalizer and Main settings as browser-style tabs; shown while one of the others is open.
  import { nav } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  const extra = $derived([
    ...(nav.open.library ? [{ id: "library", label: "Library settings", icon: "folder-search" }] as const : []),
    ...(nav.open.equalizer ? [{ id: "equalizer", label: "Equalizer", icon: "adjustments" }] as const : []),
    ...(nav.open.main ? [{ id: "main", label: "Main settings", icon: "settings" }] as const : []),
    ...(nav.open.volume ? [{ id: "volume", label: "Find my volume", icon: "volume" }] as const : []),
  ]);
</script>
<div class="strip" role="tablist" aria-label="Pages">
  <div class="tab" class:on={!nav.settings}>
    <button role="tab" aria-selected={!nav.settings} onclick={() => (nav.settings = null)}><Icon name="books" size={16} />Library</button>
  </div>
  {#each extra as t (t.id)}
    <div class="tab" class:on={nav.settings === t.id} onauxclick={(e) => { if (e.button === 1) nav.closeTab(t.id); }} role="presentation">
      <button role="tab" aria-selected={nav.settings === t.id} onclick={() => nav.openTab(t.id)}><Icon name={t.icon} size={16} />{t.label}</button>
      <button class="x" aria-label="Close {t.label}" onclick={() => nav.closeTab(t.id)}><Icon name="x" size={14} /></button>
    </div>
  {/each}
</div>
<style>
  .strip { flex: none; display: flex; align-items: flex-end; height: 34px; margin-bottom: -6px; }
  .tab { position: relative; display: flex; align-items: center; width: 170px; height: 34px; border-radius: 8px 8px 0 0; font-size: 14px; color: var(--text2); }
  .tab:hover { background: var(--nav-hover); }
  .tab.on { background: var(--bg1); color: var(--text); z-index: 1; }
  .tab button[role="tab"] { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 32px 0 12px; border-radius: 8px 8px 0 0; color: inherit; white-space: nowrap; }
  .x { position: absolute; right: 5px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; color: inherit; }
  .x:hover { background: var(--nav-hover); }
</style>
