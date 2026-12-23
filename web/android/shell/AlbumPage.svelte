<script lang="ts">
  // An album: what web/player/AlbumView.svelte offers, in the phone's arrangement.
  import { player } from "../../core";
  import type { Track } from "../../../shared/types";
  import { albumMenu, allLiked, toggleLike, trackMenu } from "../../player/actions";
  import { albumKeyOf, lib } from "../../player/library.svelte";
  import { fmtTime, nav, plural } from "../../player/nav.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Detail from "./Detail.svelte";
  import PageBar from "./PageBar.svelte";
  import Row from "./Row.svelte";
  import TrackBadges from "./TrackBadges.svelte";

  let { key }: { key: string } = $props();
  const a = $derived(lib.albumByKey.get(key));
  type Item = { disc: number } | { t: Track; i: number };
  const items = $derived.by(() => {
    const out: Item[] = [];
    if (!a) return out;
    const discs = new Set(a.tracks.map((t) => t.discNo ?? 1)).size > 1;
    let last = -1;
    a.tracks.forEach((t, i) => {
      const d = t.discNo ?? 1;
      if (discs && d !== last) out.push({ disc: d });
      last = d;
      out.push({ t, i });
    });
    return out;
  });
  const ids = $derived(a?.tracks.map((t) => t.id) ?? []);
  const liked = $derived(allLiked(ids));
</script>
{#if !a}<PageBar title="Album" /><div class="gone">This album is no longer in the library.</div>
{:else}
  <Detail type="Album" name={a.title} meta="{a.year ? `${a.year} • ` : ''}{plural(a.tracks.length, 'track')} • {fmtTime(a.seconds)}" tracks={a.tracks}
    current={!!player.current && albumKeyOf(player.current) === key} memo={"m:album:" + key} {items} section="Tracks">
    {#snippet cover()}<Art id={a.artTrack?.id ?? null} size={264} radius={12} />{/snippet}
    {#snippet by()}<button class="by ellipsis press" onclick={() => nav.go({ kind: "artist", name: a.artist })}>{a.artist}</button>{/snippet}
    {#snippet actions()}
      <button class="nav-btn press" class:liked aria-label={liked ? "Unlike all" : "Like all"} aria-pressed={liked} onclick={() => toggleLike(ids)}><Icon name={liked ? "star-filled" : "star"} size={20} /></button>
      <button class="nav-btn press" aria-label="More" onclick={(e) => nav.openMenu(e, albumMenu(a))}><Icon name="dots-vertical" size={20} /></button>
    {/snippet}
    {#snippet row(r)}
      {#if "disc" in r}<div class="disc">Disc {r.disc}</div>
      {:else}
        <Row number={r.t.trackNo ?? r.i + 1} title={r.t.title} sub="{r.t.artist !== a.artist ? `${r.t.artist} • ` : ''}{fmtTime(r.t.durationSec)}" current={r.t.id === player.current?.id}
          onpick={() => player.playTracks(a.tracks, r.i)} onmore={(e) => nav.openMenu(e, trackMenu(r.t, { list: a.tracks, index: r.i }))}>
          {#snippet badge()}<TrackBadges track={r.t} />{/snippet}
        </Row>
      {/if}
    {/snippet}
  </Detail>
{/if}
<style>
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .liked { color: var(--primary); }
  .disc { display: flex; align-items: flex-end; height: 64px; padding: 0 16px 10px; font-size: 13px; font-weight: 700; color: var(--text2); border-bottom: 1px solid var(--border); }
</style>
