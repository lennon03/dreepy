<script lang="ts">
  // Over a list of songs: play them, shuffle them, pick some.
  import { player } from "../../core";
  import { shuffle } from "../../player/actions";
  import Icon from "../../player/ui/Icon.svelte";
  import type { Track } from "../../../shared/types";
  import { ui } from "./state.svelte";
  let { songs, count }: { songs: () => Track[]; count: number } = $props();
</script>
<div class="acts">
  <button class="btn lg press" disabled={!count} onclick={() => { player.shuffle = false; player.playTracks(songs()); }}><Icon name="player-play" />Play</button>
  <button class="btn lg press" aria-label="Shuffle all" disabled={!count} onclick={() => shuffle(songs())}><Icon name="arrows-shuffle" />Shuffle</button>
  <button class="btn lg press pick" aria-label="Select" aria-pressed={!!ui.selected} disabled={!count} onclick={() => (ui.selected = ui.selected ? null : new Map())}><Icon name="check" /></button>
</div>
<style>
  .acts { display: flex; gap: 8px; padding: 2px 16px 10px; }
  .btn { flex: 1; justify-content: center; height: 40px; border-radius: 12px; font-weight: 600; }
  .pick { flex: none; width: 48px; }
  .pick[aria-pressed=true] { color: #4da3ff; }
</style>
