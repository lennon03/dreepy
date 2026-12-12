<script lang="ts">
  import { player } from "../core";
  import AlbumGrid from "./AlbumGrid.svelte";
  import PageHeader from "./PageHeader.svelte";
  import { lib } from "./library.svelte";
  let { name }: { name: string } = $props();
  const artist = $derived(lib.artistByName.get(name));
  const all = $derived(artist ? artist.albums.flatMap((a) => a.tracks) : []);
</script>
<PageHeader title={name} back>
  {#if artist}<span class="muted">{artist.albums.length} albums · {artist.trackCount} tracks</span>
  <button class="btn primary" onclick={() => player.playTracks(all, 0)}>Play all</button>{/if}
</PageHeader>
<div class="body">
  {#if artist}<AlbumGrid albums={artist.albums} showArtist={false} />{:else}<div class="empty">Artist not found.</div>{/if}
</div>
<style>.body { flex: 1; min-height: 0; padding-top: 16px; }</style>
