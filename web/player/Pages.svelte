<script lang="ts">
  // The three list pages: albums (grid or table), artists and tracks.
  import { app, player } from "../core";
  import { albumMenu, artistMenu, trackMenu } from "./actions";
  import AlbumGrid from "./AlbumGrid.svelte";
  import { albumCols, artistCols, sortRows, trackCols } from "./columns";
  import { lib } from "./library.svelte";
  import { nav } from "./nav.svelte";
  import Table from "./Table.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  import ViewHeader from "./ViewHeader.svelte";
  let { kind }: { kind: "albums" | "artists" | "tracks" } = $props();

  const grid = $derived(nav.ui.albumGrid);
  // the grid follows the order chosen in the table
  const gridAlbums = $derived(sortRows(lib.albums, albumCols, nav.ui.sort.albums ?? { col: "artist", desc: false }));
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
