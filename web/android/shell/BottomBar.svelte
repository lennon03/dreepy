<script lang="ts">
  // The big buttons at the foot of every screen: Library, Sound, Search, Queue.
  import { player } from "../../core";
  import { nav } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import { ui } from "./state.svelte";

  const here = $derived(ui.queue ? "queue" : ui.now ? "" : nav.searchOpen ? "search" : nav.settings ? (nav.settings === "library" ? "" : "sound") : "library");
  const items = [
    { id: "library", label: "Library", icon: "books", go: () => ui.openLibrary() },
    { id: "sound", label: "Sound", icon: "adjustments", go: () => ui.openSound() },
    { id: "search", label: "Search", icon: "search", go: () => ui.openSearch() },
    { id: "queue", label: "Queue", icon: "playlist", go: () => ui.openQueue() },
  ] as const;
</script>
<nav aria-label="Main">
  {#each items as b (b.id)}
    <button class="press" aria-label={b.id === "sound" ? "Sound settings" : b.label} aria-current={here === b.id ? "page" : undefined} disabled={b.id === "queue" && !player.current} onclick={b.go}>
      <Icon name={b.icon} size={24} /><span>{b.label}</span>
    </button>
  {/each}
</nav>
<style>
  nav { flex: none; position: relative; z-index: 21; display: flex; gap: 4px; height: var(--bar); padding: 6px 8px; background: var(--surface, var(--bg1)); border-top: 1px solid var(--border); }
  button { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border-radius: 14px; font-size: 11px; font-weight: 600; color: var(--text2); }
  button[aria-current] { color: var(--text); background: var(--bg3); }
  button:disabled { opacity: .4; }
</style>
