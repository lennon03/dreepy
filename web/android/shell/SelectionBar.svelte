<script lang="ts">
  // What to do with the picked songs.
  import { player } from "../../core";
  import { nav, plural } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import { ui } from "./state.svelte";

  const songs = () => {
    const all = new Map([...(ui.selected?.values() ?? [])].flatMap((f) => f()).map((t) => [t.id, t]));
    return [...all.values()];
  };
  const count = $derived(songs().length);
  function act(run: () => void) { run(); ui.selected = null; }
</script>
<div class="bar glass float" role="toolbar" aria-label="Selection">
  <button class="press" aria-label="Cancel selection" onclick={() => (ui.selected = null)}><Icon name="x" size={20} /></button>
  <span class="ellipsis">{plural(count, "track")} selected</span>
  <button class="press" aria-label="Play selected" disabled={!count} onclick={() => act(() => player.playTracks(songs()))}><Icon name="player-play" size={20} /></button>
  <button class="press" aria-label="Add selected to queue" disabled={!count} onclick={() => act(() => player.addToQueue(songs()))}><Icon name="menu-2" size={20} /></button>
  <button class="press" aria-label="Add selected to playlist" disabled={!count} onclick={() => act(() => (nav.addTo = songs().map((t) => t.id)))}><Icon name="playlist-add" size={20} /></button>
</div>
<style>
  .bar { position: absolute; left: 12px; right: 12px; bottom: calc(var(--under, 0px) + 4px); z-index: 6; display: flex; align-items: center; gap: 2px; height: 52px; padding: 0 6px; border-radius: 26px; }
  span { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; }
  button { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 22px; }
  button:disabled { opacity: .4; }
</style>
