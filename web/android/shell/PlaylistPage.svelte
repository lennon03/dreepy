<script lang="ts">
  // A playlist, or Liked Songs (also before it exists): what web/player/PlaylistView.svelte offers. Its songs are reordered and
  // removed in an editing view, with a handle per row, as in Auxio; renaming and deleting are there too.
  import { app, player } from "../../core";
  import type { Track } from "../../../shared/types";
  import { deletePlaylist, moveInPlaylist, playlistMenu, removeFromPlaylist, trackMenu } from "../../player/actions";
  import { lib, LIKED } from "../../player/library.svelte";
  import { fmtTime, nav, plural } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import VirtualList from "../../player/ui/VirtualList.svelte";
  import { fade, shift } from "../../motion";
  import Detail from "./Detail.svelte";
  import { dragRow, shifted, type Drag } from "./drag";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";
  import { ownListing, selectable } from "./views.svelte";

  const ROW = 64;
  let { id }: { id: number | null } = $props(); // null: Liked Songs
  const p = $derived(id === null ? lib.likedPlaylist : (app.playlists.find((x) => x.id === id) ?? null));
  /** Position in the playlist goes along, since missing songs are skipped. */
  const rows = $derived((p?.trackIds ?? []).map((tid, at) => ({ t: lib.trackById.get(tid), at })).filter((r): r is { t: Track; at: number } => !!r.t));
  const tracks = $derived(rows.map((r) => r.t));
  // its own order until another is chosen; that one only for looking: editing and dragging are the playlist's
  const listing = $derived.by(() => ownListing(id === null ? "page:liked" : "page:playlist:" + id, "Tracks", "Playlist order", rows, (r) => r.t, {
    id: (r) => r.at,
    cell: (r, list, i) => ({
      sub: `${r.t.artist} • ${fmtTime(r.t.durationSec)}`,
      menu: (e) => nav.openMenu(e, selectable(trackMenu(r.t, { list, index: i, playlist: p ?? undefined, at: r.at }), String(r.at), () => [r.t])),
    }),
  }));
  const name = $derived(id === null ? LIKED : (p?.name ?? "Playlist"));
  const meta = $derived(`${plural(tracks.length, "track")} • ${fmtTime(tracks.reduce((s, t) => s + t.durationSec, 0))}`);

  // ---------- editing ----------
  let list = $state<HTMLDivElement>();
  let drag = $state<Drag | null>(null);
  const move = (from: number, to: number) => { if (p && rows[from] && rows[to]) moveInPlaylist(p, rows[from].at, rows[to].at); };
  const grab = (e: PointerEvent, i: number) => dragRow(e, i, { view: list!.querySelector<HTMLElement>(".view")!, row: ROW, count: rows.length, set: (d) => (drag = d), move });
  const rename = () => { if (p) nav.popover = { x: 0, y: 0, id: p.id, value: p.name, add: [] }; };
  const remove = () => {
    const x = p;
    if (x) nav.confirm = { title: "Delete playlist?", message: `“${x.name}” is removed. Its songs stay in the library.`, label: "Delete", run: () => { ui.editing = false; void deletePlaylist(x.id); } };
  };
</script>
<Detail type="Playlist" {name} {meta} {listing} current={!!player.current && !!p?.trackIds.includes(player.current.id)} memo={"m:playlist:" + id} section="Tracks"
  empty={id === null ? "Songs you star appear here." : "Hold a song or album and choose Add to playlist."}>
  {#snippet cover()}<div class="box"><Icon name={id === null ? "star" : "playlist"} size={112} /></div>{/snippet}
  {#snippet actions()}
    {#if p}
      <button class="nav-btn press" aria-label="Edit playlist" onclick={() => (ui.editing = true)}><Icon name="pencil" size={20} /></button>
      <button class="nav-btn press" aria-label="More" onclick={(e) => nav.openMenu(e, playlistMenu(p, tracks, { x: 0, y: 0 }))}><Icon name="dots-vertical" size={20} /></button>
    {/if}
  {/snippet}
</Detail>
{#if ui.editing && p}
  <div class="edit" transition:fade>
    <header>
      <button class="nav-btn press" aria-label="Done editing" onclick={() => ui.back()}><Icon name="x" size={20} /></button>
      <h1 class="ellipsis">Editing {name}</h1>
      {#if id !== null}
        <button class="nav-btn press" aria-label="Rename playlist" onclick={rename}><Icon name="pencil" size={20} /></button>
        <button class="nav-btn press" aria-label="Delete playlist" onclick={remove}><Icon name="trash" size={20} /></button>
      {/if}
    </header>
    <div class="items" bind:this={list}>
      <VirtualList items={rows} rowHeight={ROW}>
        {#snippet row(r, i)}
          <div class="item" class:lifted={drag?.from === i} use:shift={{ y: shifted(drag, i, ROW), dragging: !!drag }}>
            <Row art={r.t.hasArt ? r.t.id : null} title={r.t.title} sub={r.t.artist} onpick={() => {}}>
              {#snippet end()}
                <button class="side press" aria-label="Remove {r.t.title}" onclick={(e) => { e.stopPropagation(); removeFromPlaylist(p, r.at); }}><Icon name="x" size={18} /></button>
                <button class="side handle noswipe" aria-label="Move {r.t.title}" onpointerdown={(e) => grab(e, i)} onclick={(e) => e.stopPropagation()}
                  onkeydown={(e) => { if (e.key === "ArrowUp") move(i, i - 1); else if (e.key === "ArrowDown") move(i, i + 1); }}><Icon name="menu-2" size={18} /></button>
              {/snippet}
            </Row>
          </div>
        {/snippet}
      </VirtualList>
      {#if drag}
        {@const r = rows[drag.from]}
        {#if r}<div class="ghost" style:transform="translateY({drag.y}px)"><Row art={r.t.hasArt ? r.t.id : null} title={r.t.title} sub={r.t.artist} onpick={() => {}}>
          {#snippet end()}<span class="side handle"><Icon name="menu-2" size={18} /></span>{/snippet}</Row></div>{/if}
      {/if}
      {#if !rows.length}<div class="none">No songs.</div>{/if}
    </div>
  </div>
{/if}
<style>
  .box { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; border-radius: 12px; background: var(--art-bg); color: var(--text2); box-shadow: var(--shadow-sm); }
  .edit { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg1); }
  header { flex: none; display: flex; align-items: center; gap: 4px; height: 56px; padding: 0 4px; border-bottom: 1px solid var(--border); }
  header button { width: 44px; height: 44px; }
  h1 { flex: 1; font-size: 18px; font-weight: 600; }
  .items { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .item { height: 64px; }
  .lifted { visibility: hidden; }
  .side { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 48px; color: var(--text2); }
  .handle { touch-action: none; }
  .ghost { position: absolute; left: 0; right: 0; top: 0; background: var(--bg3); box-shadow: 0 6px 20px #000a; pointer-events: none; }
  .none { position: absolute; inset: 0; padding: 24px; text-align: center; font-size: 14px; color: var(--text2); }
</style>
