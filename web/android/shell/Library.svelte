<script lang="ts">
  // The library: its front page (a row per list) and the lists, each with a big title and a glass group of buttons.
  import { app, player } from "../../core";
  import { albumMenu, artistMenu, playlistMenu, shuffle, trackMenu } from "../../player/actions";
  import AlbumGrid from "../../player/AlbumGrid.svelte";
  import { albumCols, artistCols, sortRows, trackCols, type Col } from "../../player/columns";
  import { lib, LIKED } from "../../player/library.svelte";
  import { fmtTime, nav, plural, type Menu } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import SpatialBadge from "../../player/ui/SpatialBadge.svelte";
  import VirtualList from "../../player/ui/VirtualList.svelte";
  import type { Playlist } from "../../../shared/types";
  import { pageIn, pageOut } from "../../motion";
  import FastScroll from "./FastScroll.svelte";
  import { LISTS } from "./layout";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";

  const sortOf = (id: "tracks" | "albums" | "artists") => nav.ui.sort[id] ?? { col: id === "artists" ? "name" : "artist", desc: false };
  const tracks = $derived(sortRows(lib.sortedTracks, trackCols, sortOf("tracks")));
  const albums = $derived(sortRows(lib.albums, albumCols, sortOf("albums")));
  const artists = $derived(sortRows(lib.artists, artistCols, sortOf("artists")));
  type Entry = Playlist | "liked" | "new";
  const lists = $derived<Entry[]>(["liked", ...app.playlists.filter((p) => p.id !== lib.likedPlaylist?.id), "new"]);
  const songs = (p: Playlist) => p.trackIds.map((i) => lib.trackById.get(i)).filter((t) => !!t);

  // the fast scroll's bubble: what the sorted column says at that place, its first letter for a name
  function letter<T>(rows: T[], cols: Col<T>[], col: string, i: number) {
    const r = rows[i], c = cols.find((x) => x.id === col);
    if (!r || !c) return "";
    const s = c.text(r).trim();
    return typeof c.by(r) === "number" ? s : (Array.from(s)[0] ?? "").toLocaleUpperCase();
  }

  // ---------- menus ----------
  const open = (items: Menu) => (nav.menu = { x: 0, y: 0, items });
  function sortMenu() {
    const id = ui.list;
    if (!id || id === "playlists") return;
    const cols: { id: string; label: string }[] = id === "tracks" ? trackCols : id === "albums" ? albumCols : artistCols;
    const s = sortOf(id);
    const set = (col: string, desc: boolean) => (nav.ui.sort[id] = { col, desc });
    const grid: Menu = id === "albums" ? ["sep", { label: "Grid", checked: nav.ui.albumGrid, run: () => (nav.ui.albumGrid = true) }, { label: "List", checked: !nav.ui.albumGrid, run: () => (nav.ui.albumGrid = false) }] : [];
    open([
      ...cols.map((c) => ({ label: c.label, checked: s.col === c.id, run: () => set(c.id, false) })),
      "sep",
      { label: "Ascending", checked: !s.desc, run: () => set(s.col, false) },
      { label: "Descending", checked: s.desc, run: () => set(s.col, true) },
      ...grid,
    ]);
  }
  const overflow = () => open([
    { label: "Settings", icon: "settings", run: () => ui.openSound() },
    { label: "Guide", icon: "book", run: () => (ui.guide = "index") },
  ]);
  const newList = () => (nav.popover = { x: 24, y: 200, id: null, value: "", add: [] });
</script>
<div class="library">
  {#key ui.list}
  <div class="screen" in:pageIn={{ dir: ui.list ? 1 : -1, through: true }} out:pageOut={{ dir: ui.list ? 1 : -1, through: true }}>
    <header>
      {#if ui.list}<button class="circ glass press back" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>{/if}
      <h1 class="ellipsis">{LISTS.find((l) => l.id === ui.list)?.label ?? "Library"}</h1>
      <div class="group glass">
        {#if ui.list === null || ui.list === "tracks"}<button class="press" aria-label="Shuffle all" disabled={!app.tracks.length} onclick={() => shuffle(tracks)}><Icon name="arrows-shuffle" size={20} /></button>{/if}
        {#if ui.list === null}<button class="press" aria-label="Add playlist" onclick={newList}><Icon name="plus" size={20} /></button>
        {:else if ui.list !== "playlists"}<button class="press" aria-label="Sort" onclick={sortMenu}><Icon name="selector" size={20} /></button>{/if}
        <button class="press" aria-label="More" onclick={overflow}><Icon name="settings" size={20} /></button>
      </div>
    </header>
    {#if app.scan.running}<div class="scan">Scanning {app.scan.done} / {app.scan.total || "?"}</div>{/if}
    {#if app.ready && !app.tracks.length}
      <div class="empty">
        <div>{app.scan.running ? "Scanning your music..." : "No music yet."}</div>
        <button class="btn primary lg" onclick={() => nav.openTab("library")}><Icon name="circle-plus" size={14} />Add Folders</button>
      </div>
    {:else if ui.list === null}
      <div class="front">
        {#each LISTS as l (l.id)}
          <button class="view-row press" onclick={() => (ui.list = l.id)}><Icon name={l.icon} size={24} /><span><b>{l.label}</b><Icon name="chevron-right" size={18} /></span></button>
        {/each}
        <button class="view-row press" onclick={() => nav.go({ kind: "liked" })}><Icon name="star" size={24} /><span><b>Liked</b><Icon name="chevron-right" size={18} /></span></button>
      </div>
    {:else if ui.list === "tracks"}
      <section aria-label="Songs">
      <FastScroll count={tracks.length} label={(i) => letter(tracks, trackCols, sortOf("tracks").col, i)}>
        <VirtualList items={tracks} rowHeight={64} memo="m:tracks">
          {#snippet row(t, i)}
            <Row art={t.hasArt ? t.id : null} title={t.title} sub={t.artist} current={t.id === player.current?.id}
              onpick={() => player.playTracks(tracks, i)} onmore={(e) => nav.openMenu(e, trackMenu(t, { list: tracks, index: i }))}>
              {#snippet badge()}{#if t.spatial}<SpatialBadge />{/if}{/snippet}
            </Row>
          {/snippet}
          {#snippet footer()}<div class="foot">{app.ready ? plural(tracks.length, "track") : ""}</div>{/snippet}
        </VirtualList>
      </FastScroll>
    </section>
    {:else if ui.list === "albums"}
      <section aria-label="Albums">
      <FastScroll count={albums.length} label={(i) => letter(albums, albumCols, sortOf("albums").col, i)}>
        {#if nav.ui.albumGrid}<div class="grid"><AlbumGrid {albums} sub={(a) => a.artist} memo="albums-grid" /></div>
        {:else}
          <VirtualList items={albums} rowHeight={64} memo="m:albums">
            {#snippet row(a)}
              <Row art={a.artTrack?.id ?? null} title={a.title} sub={a.artist} onpick={() => nav.go({ kind: "album", key: a.key })} onmore={(e) => nav.openMenu(e, albumMenu(a))} />
            {/snippet}
          </VirtualList>
        {/if}
      </FastScroll>
    </section>
    {:else if ui.list === "artists"}
      <section aria-label="Artists">
      <FastScroll count={artists.length} label={(i) => letter(artists, artistCols, sortOf("artists").col, i)}>
        <VirtualList items={artists} rowHeight={64} memo="m:artists">
          {#snippet row(a)}
            <Row art={a.artTrack?.id ?? null} round title={a.name} sub="{plural(a.albums.length, 'album')} • {plural(a.trackCount, 'track')}"
              onpick={() => nav.go({ kind: "artist", name: a.name })} onmore={(e) => nav.openMenu(e, artistMenu(a))} />
          {/snippet}
        </VirtualList>
      </FastScroll>
    </section>
    {:else}
      <section aria-label="Playlists">
      <VirtualList items={lists} rowHeight={64} memo="m:playlists">
        {#snippet row(p)}
          {#if p === "new"}<Row icon="plus" title="New Playlist" onpick={newList} />
          {:else if p === "liked"}
            {@const liked = lib.likedPlaylist}
            <Row icon="star" title={LIKED} sub={plural(lib.liked.size, "track")} onpick={() => nav.go({ kind: "liked" })}
              onmore={liked ? (e) => nav.openMenu(e, playlistMenu(liked, songs(liked), { x: 24, y: 200 })) : undefined} />
          {:else}
            <Row icon="playlist" title={p.name} sub="{plural(p.trackIds.length, 'track')} • {fmtTime(songs(p).reduce((s, t) => s + t.durationSec, 0))}"
              onpick={() => nav.go({ kind: "playlist", id: p.id })} onmore={(e) => nav.openMenu(e, playlistMenu(p, songs(p), { x: 24, y: 200 }))} />
          {/if}
        {/snippet}
      </VirtualList>
    </section>
    {/if}
  </div>
  {/key}
</div>
<style>
  .library { position: relative; height: 100%; overflow: hidden; }
  .screen { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg1); }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 68px; padding: 8px 16px 6px 20px; }
  h1 { flex: 1; min-width: 0; font-size: 32px; font-weight: 800; line-height: 40px; }
  .back { margin-left: -6px; }
  .group { flex: none; display: flex; padding: 0 4px; border-radius: 23px; }
  .group button { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 22px; }
  .group button:disabled { opacity: .4; }
  .scan { flex: none; padding: 0 20px 6px; font-size: 12px; color: var(--text2); }
  section { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
  .front { flex: 1; min-height: 0; overflow-y: auto; }
  .view-row { display: flex; align-items: center; gap: 18px; width: 100%; height: 54px; padding-left: 20px; text-align: left; }
  .view-row span { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; height: 100%; margin-right: 20px; border-bottom: 1px solid #ffffff24; font-size: 17px; }
  .view-row b { font-weight: 500; }
  .view-row span :global(.icon) { color: #ffffff59; }
  .grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .grid :global(.pad) { padding: 0 16px; }
  .grid :global(.tile) { padding: 0 3px 14px; }
  .grid :global(.tile .art .art) { border-radius: 10px !important; }
  .grid :global(.t) { font-weight: 600; }
  .foot { padding: 12px 20px; font-size: 12px; color: var(--text2); }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; font-size: 14px; color: var(--text2); }
</style>
