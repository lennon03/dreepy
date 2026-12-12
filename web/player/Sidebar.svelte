<script lang="ts">
  import Icon from "./Icon.svelte";
  import { nav } from "./nav.svelte";
  const items = [
    { k: "albums", icon: "albums", label: "Albums" },
    { k: "artists", icon: "artists", label: "Artists" },
    { k: "tracks", icon: "tracks", label: "Tracks" },
    { k: "playlists", icon: "playlists", label: "Playlists" },
    { k: "eq", icon: "eq", label: "Equalizer" },
  ];
  const active = (k: string) => {
    const v = nav.view.kind;
    return v === k || (k === "albums" && v === "album") || (k === "artists" && v === "artist") || (k === "playlists" && v === "playlist");
  };
</script>
<nav class="panel sb">
  <button class="nb" class:on={nav.view.kind === "search"} title="Search (Ctrl+K)" aria-label="Search" onclick={() => nav.search()}><Icon name="search" size={20} /></button>
  <div class="sep"></div>
  {#each items as it (it.k)}
    <button class="nb" class:on={active(it.k)} title={it.label} aria-label={it.label} onclick={() => nav.go({ kind: it.k } as any)}><Icon name={it.icon} size={20} /></button>
  {/each}
  <div class="grow"></div>
  <button class="nb" class:on={nav.view.kind === "settings"} title="Settings" aria-label="Settings" onclick={() => nav.go({ kind: "settings" })}><Icon name="settings" size={20} /></button>
</nav>
<style>
  .sb { width: 56px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 0; flex: none; background: var(--bg-primary); }
  .nb { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 8px; border: 1px solid transparent; background: none; color: var(--text-2); }
  .nb:hover { background: var(--nav-hover); color: var(--text); }
  .nb.on { background: var(--nav-pressed); color: var(--toggled); border-color: var(--border); }
  .sep { height: 1px; width: 28px; background: var(--border); margin: 4px 0; }
  .grow { flex: 1; }
</style>
