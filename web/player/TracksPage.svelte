<script lang="ts">
  import { app } from "../core";
  import PageHeader from "./PageHeader.svelte";
  import TrackList from "./TrackList.svelte";
  import { lib } from "./library.svelte";
  import { player } from "../core";
</script>
<PageHeader title="Tracks">
  <span class="muted">{app.tracks.length} tracks</span>
  <button class="btn" disabled={!app.tracks.length} onclick={() => { player.shuffle = true; player.playTracks(lib.sortedTracks, Math.floor(Math.random() * lib.sortedTracks.length)); }}>Shuffle all</button>
</PageHeader>
<div class="body"><TrackList tracks={lib.sortedTracks} empty="No tracks yet. Add a folder in Settings." /></div>
<style>.body { flex: 1; min-height: 0; }</style>
