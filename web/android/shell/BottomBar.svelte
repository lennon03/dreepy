<script lang="ts">
  // The floating tab bar of the library's screens: Library, Sound, Search, Queue. Icons only: the names are for screen readers.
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
<nav class="glass float" aria-label="Main">
  {#each items as b (b.id)}
    <button class="press" aria-label={b.id === "sound" ? "Sound settings" : b.label} aria-current={here === b.id ? "page" : undefined} disabled={b.id === "queue" && !player.current} onclick={b.go}>
      <Icon name={b.icon} size={25} />
    </button>
  {/each}
</nav>
<style>
  nav { display: flex; justify-content: space-around; align-items: center; height: 56px; margin: 0 12px; padding: 0 6px; border-radius: 28px; }
  button { flex: 1; display: flex; align-items: center; justify-content: center; height: 44px; max-width: 72px; border-radius: 22px; color: #ffffffa8; }
  button[aria-current] { color: #4da3ff; background: #ffffff1c; box-shadow: inset 0 1px 0 #ffffff24; }
  button:disabled { opacity: .4; }
</style>
