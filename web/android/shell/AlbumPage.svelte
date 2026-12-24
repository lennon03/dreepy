<script lang="ts">
  // An album: what web/player/AlbumView.svelte offers, in the phone's arrangement.
  import { player } from "../../core";
  import { albumMenu, allLiked, toggleLike } from "../../player/actions";
  import { albumKeyOf, lib } from "../../player/library.svelte";
  import { fmtTime, nav, plural } from "../../player/nav.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Detail from "./Detail.svelte";
  import PageBar from "./PageBar.svelte";
  import { ownListing } from "./views.svelte";

  let { key }: { key: string } = $props();
  const a = $derived(lib.albumByKey.get(key));
  const discs = $derived(new Set(a?.tracks.map((t) => t.discNo ?? 1)).size > 1);
  const listing = $derived.by(() => ownListing("page:album", "Tracks", "Track number", a?.tracks ?? [], (t) => t, {
    id: (t) => t.id,
    cell: (t) => ({
      number: t.trackNo ?? a!.tracks.indexOf(t) + 1,
      sub: `${discs ? `Disc ${t.discNo ?? 1} • ` : ""}${t.artist !== a!.artist ? `${t.artist} • ` : ""}${fmtTime(t.durationSec)}`,
    }),
  }));
  const ids = $derived(a?.tracks.map((t) => t.id) ?? []);
  const liked = $derived(allLiked(ids));
</script>
{#if !a}<PageBar title="Album" /><div class="gone">This album is no longer in the library.</div>
{:else}
  <Detail type="Album" name={a.title} meta="{a.year ? `${a.year} • ` : ''}{plural(a.tracks.length, 'track')} • {fmtTime(a.seconds)}" {listing}
    current={!!player.current && albumKeyOf(player.current) === key} memo={"m:album:" + key} section="Tracks">
    {#snippet cover()}<Art id={a.artTrack?.id ?? null} size={264} radius={12} />{/snippet}
    {#snippet by()}<button class="by ellipsis press" onclick={() => nav.go({ kind: "artist", name: a.artist })}>{a.artist}</button>{/snippet}
    {#snippet actions()}
      <button class="nav-btn press" class:liked aria-label={liked ? "Unlike all" : "Like all"} aria-pressed={liked} onclick={() => toggleLike(ids)}><Icon name={liked ? "star-filled" : "star"} size={20} /></button>
      <button class="nav-btn press" aria-label="More" onclick={(e) => nav.openMenu(e, albumMenu(a))}><Icon name="dots-vertical" size={20} /></button>
    {/snippet}
  </Detail>
{/if}
<style>
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .liked { color: var(--primary); }
</style>
