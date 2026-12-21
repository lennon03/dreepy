<script lang="ts">
  // artist_detail_view.rs: name, buttons, album grid, liked tracks
  import { player } from "../core";
  import { artistMenu, trackMenu } from "./actions";
  import AlbumGrid from "./AlbumGrid.svelte";
  import { lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
  import PlayButtons from "./PlayButtons.svelte";
  import TrackRow from "./TrackRow.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  let { name }: { name: string } = $props();
  const a = $derived(lib.artistByName.get(name));
  const tracks = $derived(a?.albums.flatMap((x) => x.tracks) ?? []);
  const liked = $derived(tracks.filter((t) => lib.liked.has(t.id)));
</script>
<div class="detail">
  <ViewHeader />
  {#if !a}<div class="gone">This artist has no albums in the library.</div>
  {:else}
    <VirtualList items={liked} rowHeight={40} memo={"artist:" + name}>
      {#snippet header()}
        <div class="head">
          <h1 class="ellipsis">{a.name}</h1>
          <div class="ctl"><PlayButtons {tracks} current={!!player.current && tracks.includes(player.current)} menu={() => artistMenu(a)} /></div>
        </div>
        <div class="sec">Albums</div>
        <AlbumGrid albums={a.albums} plain sub={(x) => (x.year ? String(x.year) : "")} />
        {#if liked.length}<div class="sec list">Liked Tracks</div>{/if}
      {/snippet}
      {#snippet row(t, i)}
        <TrackRow track={t} index={i} art artist={false} height={40} onplay={() => player.playTracks(liked, i)} onmenu={(e) => nav.openMenu(e, trackMenu(t, { list: liked, index: i }))} />
      {/snippet}
    </VirtualList>
  {/if}
</div>
<style>
  .detail { width: 100%; max-width: 1000px; height: 100%; margin: 0 auto; display: flex; flex-direction: column; }
  .gone { margin: auto; font-size: 14px; color: var(--text2); }
  .head { padding: 12px; }
  h1 { padding-bottom: 10px; font-size: 40px; line-height: 54px; font-weight: 800; }
  @media (max-width: 700px) { h1 { font-size: 26px; line-height: 32px; } }
  .ctl { display: flex; gap: 10px; }
  .sec { padding: 10px 12px 5px; font-size: 18px; font-weight: 700; border-top: 1px solid var(--border); }
  .list { padding-bottom: 13px; border-bottom: 1px solid var(--border); }
</style>
