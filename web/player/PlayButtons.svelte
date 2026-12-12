<script lang="ts">
  // playback_controls.rs: Play or Pause, Shuffle, menu, and what the page adds.
  import type { Snippet } from "svelte";
  import { player } from "../core";
  import type { Track } from "../../shared/types";
  import { shuffle } from "./actions";
  import { nav, type Menu } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  let { tracks, current, menu, children }: { tracks: Track[]; current: boolean; menu: () => Menu; children?: Snippet } = $props();
  const on = $derived(current && player.playing);
</script>
<button class="btn lg primary" style="font-weight:600" disabled={!tracks.length} onclick={() => (current ? player.toggle() : player.playTracks(tracks))}>
  <Icon name={on ? "player-pause" : "player-play"} />{on ? "Pause" : "Play"}
</button>
<button class="btn lg" disabled={!tracks.length} onclick={() => shuffle(tracks)} use:tip={"Shuffle"}><Icon name="arrows-shuffle" /></button>
<button class="btn lg" onclick={(e) => nav.openMenuAt(e, menu())} use:tip={"More"}><Icon name="dots-vertical" /></button>
{@render children?.()}
