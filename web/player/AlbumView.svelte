<script lang="ts">
  // release_view.rs, single column
  import { player } from "../core";
  import type { Track } from "../../shared/types";
  import { albumMenu, allLiked, toggleLike, trackMenu } from "./actions";
  import { albumKeyOf, lib } from "./library.svelte";
  import { fmtTime, nav, plural } from "./nav.svelte";
  import PlayButtons from "./PlayButtons.svelte";
  import TrackRow from "./TrackRow.svelte";
  import Art from "./ui/Art.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  let { key }: { key: string } = $props();
  const a = $derived(lib.albumByKey.get(key));
  type Row = { disc: number } | { t: Track; i: number };
  const rows = $derived.by(() => {
    const out: Row[] = [];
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
  const digits = $derived(Math.max(1, ...(a?.tracks.map((t) => String(t.trackNo ?? 0).length) ?? [])));
</script>
<div class="detail">
  <div class="top"><ViewHeader /></div>
  {#if !a}<div class="gone">This album is no longer in the library.</div>
  {:else}
    <VirtualList items={rows} rowHeight={39} memo={"album:" + key}>
      {#snippet header()}
        <div class="head">
          <div class="cover"><Art id={a.artTrack?.id ?? null} size={140} radius={10} /></div>
          <div class="info">
            <button class="ellipsis by" onclick={() => nav.go({ kind: "artist", name: a.artist })}>{a.artist}</button>
            <h1 class="ellipsis">{a.title}</h1>
            <div class="ctl">
              <PlayButtons tracks={a.tracks} current={!!player.current && albumKeyOf(player.current) === key} menu={() => albumMenu(a)}>
                <button class="star" class:liked onclick={() => toggleLike(ids)} use:tip={liked ? "Unlike all" : "Like all"}><Icon name={liked ? "star-filled" : "star"} /></button>
              </PlayButtons>
              <span class="sum">{plural(a.tracks.length, "track")} • {fmtTime(a.seconds)}</span>
            </div>
          </div>
        </div>
      {/snippet}
      {#snippet row(r)}
        {#if "disc" in r}<div class="disc">Disc {r.disc}</div>
        {:else}
          <TrackRow track={r.t} index={r.i} number={r.t.trackNo ?? r.i + 1} numWidth={digits} artist={r.t.artist !== a.artist}
            onplay={() => player.playTracks(a.tracks, r.i)} onmenu={(e) => nav.openMenu(e, trackMenu(r.t, { list: a.tracks, index: r.i }))} />
        {/if}
      {/snippet}
      {#snippet footer()}<div class="rel">{a.year ? `Released ${a.year}` : ""}</div>{/snippet}
    </VirtualList>
  {/if}
</div>
<style>
  .detail { position: relative; width: 100%; max-width: 1000px; height: 100%; margin: 0 auto; display: flex; flex-direction: column; }
  .top { flex: none; }
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .head { display: flex; border-bottom: 1px solid var(--border); }
  .cover { flex: none; margin: 12px; border-radius: 10px; box-shadow: var(--shadow-sm); }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; padding: 0 12px 12px 0; }
  .by { align-self: flex-start; max-width: 100%; margin-bottom: 3px; font-size: 15px; line-height: 19px; color: var(--text2); }
  .by:hover { color: var(--text); }
  h1 { margin-bottom: 11px; font-size: 40px; line-height: 44px; font-weight: 800; }
  .ctl { display: flex; align-items: center; gap: 10px; }
  .star { padding: 8px; border-radius: 4px; color: var(--text2); }
  .star:hover { background: var(--nav-hover); }
  .star.liked { color: var(--primary); }
  .sum { margin-left: auto; font-size: 14px; color: var(--text2); white-space: nowrap; }
  @media (max-width: 700px) {
    .head { flex-direction: column; }
    .cover { align-self: flex-start; margin-bottom: 8px; }
    .info { flex: none; padding: 0 12px 12px; }
    h1 { font-size: 26px; line-height: 32px; }
  }
  .disc { height: 39px; padding: 12px 12px; font-size: 14px; line-height: 14px; font-weight: 600; color: var(--text2); border-bottom: 1px solid var(--border); }
  .rel { margin: 0; padding: 11px 12px 12px; font-size: 14px; color: var(--text2); border-top: 1px solid var(--border); }
  .rel:empty { padding: 0; }
</style>
