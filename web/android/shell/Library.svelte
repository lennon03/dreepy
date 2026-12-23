<script lang="ts">
  // The library: top bar, the four tabs (swipeable), their lists, and the shuffle button. Arranged after Auxio.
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
  import { reduced } from "../../motion";
  import FastScroll from "./FastScroll.svelte";
  import { TABS, type Tab } from "./layout";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";

  const sortOf = (id: "tracks" | "albums" | "artists") => nav.ui.sort[id] ?? { col: id === "artists" ? "name" : "artist", desc: false };
  const tracks = $derived(sortRows(lib.sortedTracks, trackCols, sortOf("tracks")));
  const albums = $derived(sortRows(lib.albums, albumCols, sortOf("albums")));
  const artists = $derived(sortRows(lib.artists, artistCols, sortOf("artists")));
  type List = Playlist | "liked" | "new";
  const lists = $derived<List[]>(["liked", ...app.playlists.filter((p) => p.id !== lib.likedPlaylist?.id), "new"]);
  const songs = (p: Playlist) => p.trackIds.map((i) => lib.trackById.get(i)).filter((t) => !!t);

  // the fast scroll's bubble: what the sorted column says at that place, its first letter for a name
  function letter<T>(rows: T[], cols: Col<T>[], col: string, i: number) {
    const r = rows[i], c = cols.find((x) => x.id === col);
    if (!r || !c) return "";
    const s = c.text(r).trim();
    return typeof c.by(r) === "number" ? s : (Array.from(s)[0] ?? "").toLocaleUpperCase();
  }

  // ---------- tabs: a row of panes that snaps; the underline follows the scroll ----------
  let pager: HTMLDivElement, line: HTMLSpanElement;
  let width = $state(0);
  const index = $derived(TABS.findIndex((t) => t.id === ui.tab));
  const onscroll = () => {
    if (!width) return;
    const x = pager.scrollLeft / width;
    line.style.transform = `translateX(${x * 100}%)`;
    const t = TABS[Math.round(x)];
    if (t && t.id !== ui.tab && !jumping) ui.tab = t.id;
  };
  let jumping = false; // a tapped tab passes others on the way
  function show(t: Tab, smooth = true) {
    const i = TABS.findIndex((x) => x.id === t);
    ui.tab = t;
    if (!width || Math.abs(pager.scrollLeft - i * width) < 2) return;
    jumping = smooth && !reduced();
    pager.scrollTo({ left: i * width, behavior: jumping ? "smooth" : "auto" });
  }
  // a tab picked elsewhere (a link, a restart) and a turn of the phone: the pager goes there at once
  $effect(() => {
    width;
    const i = index;
    if (!jumping && width && Math.round(pager.scrollLeft / width) !== i) pager.scrollLeft = i * width;
  });

  // ---------- menus ----------
  const open = (items: Menu) => (nav.menu = { x: 0, y: 0, items });
  function sortMenu() {
    const id = ui.tab;
    if (id === "playlists") return;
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
    { label: "Settings", icon: "settings", run: () => (ui.settings = true) },
    { label: "Guide", icon: "book", run: () => (ui.guide = "index") },
  ]);
  const newList = () => (nav.popover = { x: 24, y: 200, id: null, value: "", add: [] });
</script>
<div class="library">
  <header>
    <div class="name">
      <h1>Dreepy</h1>
      {#if app.scan.running}<span>Scanning {app.scan.done} / {app.scan.total || "?"}</span>{/if}
    </div>
    <button class="nav-btn press" aria-label="Search" onclick={() => (nav.searchOpen = true)}><Icon name="search" size={20} /></button>
    <button class="nav-btn press" aria-label="Sort" disabled={ui.tab === "playlists"} onclick={sortMenu}><Icon name="selector" size={20} /></button>
    <button class="nav-btn press" aria-label="More" onclick={overflow}><Icon name="dots-vertical" size={20} /></button>
  </header>
  <div class="tabs" role="tablist" aria-label="Library">
    {#each TABS as t (t.id)}<button class="press" role="tab" aria-selected={ui.tab === t.id} onclick={() => show(t.id)}>{t.label}</button>{/each}
    <span class="line" bind:this={line}></span>
  </div>
  {#if app.ready && !app.tracks.length}
    <div class="empty">
      <div>{app.scan.running ? "Scanning your music..." : "No music yet."}</div>
      <button class="btn primary lg" onclick={() => { ui.settings = true; nav.openTab("library"); }}><Icon name="circle-plus" size={14} />Add Folders</button>
    </div>
  {/if}
  <div class="pager" class:gone={app.ready && !app.tracks.length} bind:this={pager} bind:clientWidth={width} {onscroll} onscrollend={() => (jumping = false)} ontouchstart={() => (jumping = false)} role="presentation">
    <section aria-label="Tracks">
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
  </div>
  {#if app.tracks.length}
    <button class="shuffle press" aria-label="Shuffle all" onclick={() => shuffle(tracks)}><Icon name="arrows-shuffle" size={22} /></button>
  {/if}
</div>
<style>
  .library { position: relative; height: 100%; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 2px; height: 56px; padding: 0 4px 0 16px; }
  .name { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 10px; }
  h1 { font-size: 22px; font-weight: 800; }
  .name span { font-size: 12px; color: var(--text2); }
  header button { width: 44px; height: 44px; }
  .tabs { flex: none; position: relative; z-index: 1; display: flex; border-bottom: 1px solid var(--border); }
  .tabs button { flex: 1; height: 44px; text-align: center; font-size: 14px; font-weight: 600; color: var(--text2); }
  .tabs [aria-selected=true] { color: var(--text); }
  .line { position: absolute; left: 0; bottom: -1px; width: 25%; height: 3px; display: flex; justify-content: center; pointer-events: none; }
  .line::before { content: ""; width: 40%; height: 100%; border-radius: 3px 3px 0 0; background: var(--toggled); }
  .pager { flex: 1; min-height: 0; display: flex; overflow: auto hidden; scroll-snap-type: x mandatory; overscroll-behavior: contain; scrollbar-width: none; }
  .pager::-webkit-scrollbar { display: none; }
  .gone { display: none; }
  section { flex: 0 0 100%; min-width: 0; display: flex; flex-direction: column; scroll-snap-align: start; scroll-snap-stop: always; }
  .grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .grid :global(.pad) { padding: 8px 8px 88px; }
  /* room to scroll the last row out from under the shuffle button */
  section :global(.in) { padding-bottom: 88px; }
  .grid :global(.in) { padding-bottom: 0; }
  .foot { padding: 12px 16px; font-size: 12px; color: var(--text2); }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; font-size: 14px; color: var(--text2); }
  .shuffle { position: absolute; right: 16px; bottom: 16px; display: flex; align-items: center; justify-content: center; width: 56px; height: 56px; border-radius: 12px; background: var(--primary); color: var(--primary-text); box-shadow: 0 4px 12px #0008; }
</style>
