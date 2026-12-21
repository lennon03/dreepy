<script lang="ts">
  // playlist_view.rs. Liked Songs is shown here too, also before it exists.
  import { app, player } from "../core";
  import type { Track } from "../../shared/types";
  import { playlistMenu, setPlaylistTracks, trackMenu } from "./actions";
  import { lib, LIKED } from "./library.svelte";
  import { fmtTime, nav, plural } from "./nav.svelte";
  import PlayButtons from "./PlayButtons.svelte";
  import TrackRow from "./TrackRow.svelte";
  import Icon from "./ui/Icon.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  let { id }: { id: number | null } = $props(); // null: Liked Songs
  const p = $derived(id === null ? lib.likedPlaylist : (app.playlists.find((x) => x.id === id) ?? null));
  /** Position in the playlist goes along, since missing songs are skipped. */
  const rows = $derived((p?.trackIds ?? []).map((tid, at) => ({ t: lib.trackById.get(tid), at })).filter((r): r is { t: Track; at: number } => !!r.t));
  const tracks = $derived(rows.map((r) => r.t));
  const total = $derived(tracks.reduce((s, t) => s + t.durationSec, 0));
  const inList = $derived(!!player.current && !!p?.trackIds.includes(player.current.id));
  function move(from: number, to: number) {
    if (!p || from === to || !rows[from] || !rows[to]) return;
    const ids = [...p.trackIds];
    const [x] = ids.splice(rows[from].at, 1);
    ids.splice(rows[to].at, 0, x);
    void setPlaylistTracks(p.id, ids);
  }
</script>
<div class="detail">
  <ViewHeader />
  <VirtualList items={rows} rowHeight={40} memo={"playlist:" + id}>
    {#snippet header()}
      <div class="head">
        <div class="box"><Icon name={id === null ? "star" : "playlist"} size={100} /></div>
        <div class="info">
          <h1 class="ellipsis">{id === null ? LIKED : (p?.name ?? "Playlist")}</h1>
          <div class="ctl">
            <PlayButtons {tracks} current={inList} menu={() => (p ? playlistMenu(p, tracks, { x: 400, y: 200 }) : [])} />
            <span class="sum">{plural(tracks.length, "track")} • {fmtTime(total)}</span>
          </div>
        </div>
      </div>
    {/snippet}
    {#snippet row(r, i)}
      <TrackRow track={r.t} index={i} art height={40} onplay={() => player.playTracks(tracks, i)} {move}
        onmenu={(e) => nav.openMenu(e, trackMenu(r.t, { list: tracks, index: i, playlist: p ?? undefined, at: r.at }))} />
    {/snippet}
    {#snippet footer()}{#if !rows.length}<div class="none">{id === null ? "Songs you star appear here." : "Right click a song or album and choose Add to playlist."}</div>{/if}{/snippet}
  </VirtualList>
</div>
<style>
  .detail { width: 100%; max-width: 1000px; height: 100%; margin: 0 auto; display: flex; flex-direction: column; }
  .head { display: flex; padding: 12px; border-bottom: 1px solid var(--border); }
  .box { flex: none; display: flex; align-items: center; justify-content: center; width: 132px; height: 132px; border-radius: 8px; background: var(--art-bg); box-shadow: var(--shadow-sm); }
  .info { flex: 1; min-width: 0; margin: auto 0 0 16px; }
  h1 { margin-bottom: 11px; font-size: 40px; line-height: 48px; font-weight: 800; }
  .ctl { display: flex; align-items: center; gap: 10px; }
  .sum { margin-left: auto; font-size: 14px; color: var(--text2); white-space: nowrap; }
  @media (max-width: 700px) { .box { display: none; } .info { margin: 0; } h1 { font-size: 26px; line-height: 32px; } }
  .none { padding: 24px; text-align: center; font-size: 14px; color: var(--text2); }
</style>
