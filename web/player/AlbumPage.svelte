<script lang="ts">
  import { player } from "../core";
  import Art from "./Art.svelte";
  import Icon from "./Icon.svelte";
  import PageHeader from "./PageHeader.svelte";
  import TrackList from "./TrackList.svelte";
  import { lib } from "./library.svelte";
  import { fmtTime, nav, openMenu } from "./nav.svelte";
  let { albumKey }: { albumKey: string } = $props();
  const album = $derived(lib.albumByKey.get(albumKey));
</script>
<PageHeader title="Album" back />
{#if !album}<div class="empty">Album not found.</div>
{:else}
  <div class="hero">
    <Art id={album.artTrack?.id ?? null} size={180} radius={10} />
    <div class="info">
      <button class="artist" onclick={() => nav.go({ kind: "artist", name: album.artist })}>{album.artist}</button>
      <h2 class="ellipsis">{album.title}</h2>
      <div class="actions">
        <button class="btn primary" onclick={() => player.playTracks(album.tracks, 0)}><Icon name="play" size={12} /> Play</button>
        <button class="btn" onclick={() => { player.shuffle = true; player.playTracks(album.tracks, Math.floor(Math.random() * album.tracks.length)); }}><Icon name="shuffle" size={14} /></button>
        <button class="btn" aria-label="More" onclick={(e) => openMenu(e, album.tracks)}><Icon name="more" size={14} /></button>
        <span class="grow"></span>
        <span class="muted">{album.tracks.length} tracks · {fmtTime(album.seconds)}{album.year ? ` · ${album.year}` : ""}</span>
      </div>
    </div>
  </div>
  <div class="list"><TrackList tracks={album.tracks} numbers art={false} album={false} /></div>
{/if}
<style>
  .hero { display: flex; gap: 20px; padding: 20px 16px; align-items: flex-end; flex: none; }
  .info { flex: 1; min-width: 0; }
  h2 { font-size: 36px; font-weight: 800; line-height: 1.15; }
  .artist { background: none; border: 0; padding: 0; color: var(--text-2); font-size: 16px; }
  .artist:hover { color: var(--text); text-decoration: underline; }
  .actions { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
  .grow { flex: 1; }
  .list { flex: 1; min-height: 0; }
</style>
