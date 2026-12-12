<script lang="ts">
  import { app, player } from "../core";
  import Icon from "./Icon.svelte";
  import PageHeader from "./PageHeader.svelte";
  import TrackList from "./TrackList.svelte";
  import { lib } from "./library.svelte";
  import { deletePlaylist, renamePlaylist, setPlaylistTracks } from "./actions";
  let { id }: { id: number } = $props();
  const pl = $derived(app.playlists.find((p) => p.id === id));
  const tracks = $derived(pl ? pl.trackIds.map((i) => lib.trackById.get(i)).filter((t) => !!t) : []);
  function move(from: number, to: number) {
    const ids = tracks.map((t) => t!.id);
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x);
    setPlaylistTracks(id, ids);
  }
</script>
<PageHeader title={pl?.name ?? "Playlist"} back>
  {#if pl}
    <span class="muted">{tracks.length} tracks</span>
    <button class="btn primary" disabled={!tracks.length} onclick={() => player.playTracks(tracks as any, 0)}><Icon name="play" size={12} /> Play</button>
    <button class="btn" onclick={() => renamePlaylist(pl.id, pl.name)}><Icon name="edit" size={14} /> Rename</button>
    <button class="btn danger" onclick={() => deletePlaylist(pl.id, pl.name)}><Icon name="trash" size={14} /> Delete</button>
  {/if}
</PageHeader>
<div class="body">
  {#if !pl}<div class="empty">Playlist not found.</div>
  {:else}<TrackList tracks={tracks as any} playlistId={id} onmove={move} empty="This playlist is empty. Use a track's menu to add songs." />{/if}
</div>
<style>.body { flex: 1; min-height: 0; }</style>
