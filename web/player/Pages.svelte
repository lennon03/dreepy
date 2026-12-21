<script lang="ts">
  // The three list pages: albums (grid or table), artists and tracks.
  import { app, player } from "../core";
  import type { Track } from "../../shared/types";
  import { albumMenu, artistMenu, trackMenu } from "./actions";
  import AlbumGrid from "./AlbumGrid.svelte";
  import { lib, type Album, type Artist } from "./library.svelte";
  import { fmtTime, nav, plural } from "./nav.svelte";
  import Table, { type Col } from "./Table.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  let { kind }: { kind: "albums" | "artists" | "tracks" } = $props();

  const albumCols: Col<Album>[] = [
    { id: "title", label: "Title", width: 300, phone: 190, text: (a) => a.title, by: (a) => a.title },
    { id: "artist", label: "Artist", width: 200, phone: 110, text: (a) => a.artist, by: (a) => a.artist },
    { id: "date", label: "Date", width: 125, text: (a) => (a.year ? String(a.year) : ""), by: (a) => a.year ?? 0 },
    { id: "count", label: "Tracks", width: 100, text: (a) => String(a.tracks.length), by: (a) => a.tracks.length },
    { id: "length", label: "Length", width: 100, text: (a) => fmtTime(a.seconds), by: (a) => a.seconds },
  ];
  const artistCols: Col<Artist>[] = [
    { id: "name", label: "Name", width: 400, phone: 240, text: (a) => a.name, by: (a) => a.name },
    { id: "albums", label: "# of Albums", width: 150, text: (a) => String(a.albums.length), by: (a) => a.albums.length },
    { id: "tracks", label: "# of Tracks", width: 150, phone: 100, text: (a) => String(a.trackCount), by: (a) => a.trackCount },
  ];
  const trackCols: Col<Track>[] = [
    { id: "no", label: "#", width: 75, text: (t) => (t.trackNo ? String(t.trackNo) : ""), by: (t) => (t.discNo ?? 1) * 1000 + (t.trackNo ?? 0) },
    { id: "title", label: "Title", width: 350, phone: 190, text: (t) => t.title + (t.spatial ? "  (Spatial)" : "") + (t.capped ? "  (capped)" : ""), by: (t) => t.title },
    { id: "album", label: "Album", width: 250, text: (t) => t.album, by: (t) => t.album },
    { id: "artist", label: "Artist", width: 225, phone: 110, text: (t) => t.artist, by: (t) => t.artist },
    { id: "length", label: "Length", width: 100, text: (t) => fmtTime(t.durationSec), by: (t) => t.durationSec },
  ];
  const grid = $derived(nav.ui.albumGrid);
  // the grid follows the order chosen in the table
  const gridAlbums = $derived.by(() => {
    const s = nav.ui.sort.albums, c = albumCols.find((x) => x.id === s?.col);
    if (!s || !c || (c.id === "artist" && !s.desc)) return lib.albums;
    const d = s.desc ? -1 : 1;
    return [...lib.albums].sort((a, b) => { const x = c.by(a), y = c.by(b); return d * (typeof x === "number" ? x - (y as number) : x.localeCompare(String(y), undefined, { sensitivity: "base", numeric: true })); });
  });
</script>
<div class="page">
  {#if kind === "albums"}
    <ViewHeader title="Albums">
      {#snippet rights()}
        <div class="nav-group">
          <button class="nav-btn" class:on={!grid} aria-pressed={!grid} onclick={() => (nav.ui.albumGrid = false)} use:tip={"List View"}><Icon name={grid ? "layout-list-inactive" : "layout-list"} /></button>
          <button class="nav-btn" class:on={grid} aria-pressed={grid} onclick={() => (nav.ui.albumGrid = true)} use:tip={"Grid View"}><Icon name={grid ? "layout-grid" : "layout-grid-inactive"} /></button>
        </div>
      {/snippet}
    </ViewHeader>
  {:else}<ViewHeader title={kind === "artists" ? "Artists" : "Tracks"} />{/if}

  {#if !app.ready}<div class="empty">Loading your library...</div>
  {:else if !app.tracks.length}
    <div class="empty">
      <div>{app.scan.running ? "Scanning your music..." : "No music yet."}</div>
      <button class="btn primary lg" onclick={() => nav.openTab("library")}><Icon name="circle-plus" size={14} />Add Folders</button>
    </div>
  {:else if kind === "albums"}
    {#if grid}<AlbumGrid albums={gridAlbums} sub={(a) => a.artist} memo="albums-grid" />
    {:else}<Table id="albums" cols={albumCols} rows={lib.albums} sort="artist" art={(a) => a.artTrack?.id ?? null}
      onopen={(a) => nav.go({ kind: "album", key: a.key })} onmenu={(e, a) => nav.openMenu(e, albumMenu(a))} />{/if}
  {:else if kind === "artists"}
    <Table id="artists" cols={artistCols} rows={lib.artists} sort="name"
      onopen={(a) => nav.go({ kind: "artist", name: a.name })} onmenu={(e, a) => nav.openMenu(e, artistMenu(a))} />
  {:else}
    <Table id="tracks" cols={trackCols} rows={lib.sortedTracks} sort="artist" art={(t) => (t.hasArt ? t.id : null)} current={(t) => t.id === player.current?.id}
      ondbl={(list, i) => player.playTracks(list, i)} onmenu={(e, t, list, index) => nav.openMenu(e, trackMenu(t, { list, index }))} />
  {/if}
</div>
<style>
  .page { width: 100%; max-width: 1000px; height: 100%; margin: 0 auto; display: flex; flex-direction: column; }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; font-size: 14px; color: var(--text2); }
</style>
