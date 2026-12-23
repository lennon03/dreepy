<script lang="ts">
  // An artist: what web/player/ArtistView.svelte offers (albums, liked tracks), as rows.
  import { player } from "../../core";
  import type { Track } from "../../../shared/types";
  import { albumMenu, artistMenu, trackMenu } from "../../player/actions";
  import { lib, type Album } from "../../player/library.svelte";
  import { fmtTime, nav, plural } from "../../player/nav.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Detail from "./Detail.svelte";
  import PageBar from "./PageBar.svelte";
  import Row from "./Row.svelte";
  import TrackBadges from "./TrackBadges.svelte";

  let { name }: { name: string } = $props();
  const a = $derived(lib.artistByName.get(name));
  const tracks = $derived(a?.albums.flatMap((x) => x.tracks) ?? []);
  const liked = $derived(tracks.filter((t) => lib.liked.has(t.id)));
  type Item = { album: Album } | { head: string } | { t: Track; i: number };
  const items = $derived<Item[]>([
    ...(a?.albums ?? []).map((album) => ({ album })),
    ...(liked.length ? [{ head: "Liked Tracks" }, ...liked.map((t, i) => ({ t, i }))] : []),
  ]);
</script>
{#if !a}<PageBar title="Artist" /><div class="gone">This artist has no albums in the library.</div>
{:else}
  <Detail type="Artist" name={a.name} meta="{plural(a.albums.length, 'album')} • {plural(a.trackCount, 'track')}" {tracks}
    current={!!player.current && tracks.includes(player.current)} memo={"m:artist:" + name} {items} section="Albums">
    {#snippet cover()}<Art id={a.artTrack?.id ?? null} size={264} radius={132} />{/snippet}
    {#snippet actions()}
      <button class="nav-btn press" aria-label="More" onclick={(e) => nav.openMenu(e, artistMenu(a))}><Icon name="dots-vertical" size={20} /></button>
    {/snippet}
    {#snippet row(r)}
      {#if "head" in r}<div class="sec">{r.head}</div>
      {:else if "album" in r}
        <Row art={r.album.artTrack?.id ?? null} title={r.album.title} sub="{r.album.year ? `${r.album.year} • ` : ''}{plural(r.album.tracks.length, 'track')}"
          onpick={() => nav.go({ kind: "album", key: r.album.key })} onmore={(e) => nav.openMenu(e, albumMenu(r.album, false))} />
      {:else}
        <Row art={r.t.hasArt ? r.t.id : null} title={r.t.title} sub="{r.t.album} • {fmtTime(r.t.durationSec)}" current={r.t.id === player.current?.id}
          onpick={() => player.playTracks(liked, r.i)} onmore={(e) => nav.openMenu(e, trackMenu(r.t, { list: liked, index: r.i }))}>
          {#snippet badge()}<TrackBadges track={r.t} />{/snippet}
        </Row>
      {/if}
    {/snippet}
  </Detail>
{/if}
<style>
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .sec { display: flex; align-items: flex-end; height: 64px; padding: 0 16px 8px; font-size: 13px; font-weight: 700; color: var(--text2); }
</style>
