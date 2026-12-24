<script lang="ts">
  // An artist: what web/player/ArtistView.svelte offers (albums, liked tracks), as rows.
  import { player } from "../../core";
  import type { Track } from "../../../shared/types";
  import { artistMenu, trackMenu } from "../../player/actions";
  import { lib } from "../../player/library.svelte";
  import { fmtTime, nav, plural } from "../../player/nav.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Detail from "./Detail.svelte";
  import PageBar from "./PageBar.svelte";
  import Row from "./Row.svelte";
  import TrackBadges from "./TrackBadges.svelte";
  import { ui } from "./state.svelte";
  import { artistAlbums, selectable } from "./views.svelte";

  let { name }: { name: string } = $props();
  const a = $derived(lib.artistByName.get(name));
  const listing = $derived(artistAlbums("page:artist", a?.albums ?? [], "Release order"));
  const tracks = $derived(listing.songs());
  const liked = $derived(tracks.filter((t) => lib.liked.has(t.id)));
  const pick = (t: Track, i: number) => (ui.selected ? ui.toggleSelected(String(t.id), () => [t]) : player.playTracks(liked, i));
</script>
{#if !a}<PageBar title="Artist" /><div class="gone">This artist has no albums in the library.</div>
{:else}
  <Detail type="Artist" name={a.name} meta="{plural(a.albums.length, 'album')} • {plural(a.trackCount, 'track')}" {listing}
    current={!!player.current && tracks.includes(player.current)} memo={"m:artist:" + name} section="Albums">
    {#snippet cover()}<Art id={a.artTrack?.id ?? null} size={264} radius={132} />{/snippet}
    {#snippet actions()}
      <button class="nav-btn press" aria-label="More" onclick={(e) => nav.openMenu(e, artistMenu(a))}><Icon name="dots-vertical" size={20} /></button>
    {/snippet}
    {#snippet footer()}
      {#if liked.length}
        <div class="sec">Liked Tracks</div>
        {#each liked as t, i (t.id)}
          <Row art={t.hasArt ? t.id : null} title={t.title} sub="{t.album} • {fmtTime(t.durationSec)}" current={t.id === player.current?.id} picked={!!ui.selected?.has(String(t.id))}
            onpick={() => pick(t, i)} onmore={(e) => nav.openMenu(e, selectable(trackMenu(t, { list: liked, index: i }), String(t.id), () => [t]))}>
            {#snippet badge()}<TrackBadges track={t} />{/snippet}
          </Row>
        {/each}
      {/if}
    {/snippet}
  </Detail>
{/if}
<style>
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .sec { display: flex; align-items: flex-end; height: 64px; padding: 0 16px 8px; font-size: 13px; font-weight: 700; color: var(--text2); }
</style>
