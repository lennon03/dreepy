<script lang="ts">
  // Search, full screen after Auxio: back and the field, filter chips, grouped results. It finds what the web's search finds.
  import { player } from "../../core";
  import { albumMenu, artistMenu, playlistMenu, trackMenu } from "../../player/actions";
  import { lib } from "../../player/library.svelte";
  import { nav, plural } from "../../player/nav.svelte";
  import { searchLibrary, searchTerms } from "../../player/search";
  import Icon from "../../player/ui/Icon.svelte";
  import type { Track } from "../../../shared/types";
  import ListActions from "./ListActions.svelte";
  import Row from "./Row.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import { albumListing, artistListing, foundAlbums, foundArtists, foundPlaylists, ownListing, playlistListing, selectable, songListing, sortMenu, viewMenu, type Listing } from "./views.svelte";
  import ZoomList from "./ZoomList.svelte";
  import { ui } from "./state.svelte";
  import TrackBadges from "./TrackBadges.svelte";

  const KINDS = [["tracks", "Tracks"], ["albums", "Albums"], ["artists", "Artists"], ["playlists", "Playlists"]] as const;
  let terms = $state.raw(searchTerms(ui.query));
  $effect(() => {
    const q = ui.query;
    const t = setTimeout(() => (terms = searchTerms(q)), 80);
    return () => clearTimeout(t);
  });
  // one kind alone has the screen to itself: all of it, in a list that sorts and zooms like the library's
  const found = $derived(searchLibrary(terms, ui.filter ? Infinity : 30));
  const show = (k: (typeof KINDS)[number][0]) => !!terms.length && (!ui.filter || ui.filter === k);
  const artists = $derived(show("artists") ? found.artists : []);
  const albums = $derived(show("albums") ? found.albums : []);
  const tracks = $derived(show("tracks") ? found.tracks : []);
  const playlists = $derived(show("playlists") ? found.playlists : []);
  const songs = (ids: number[]) => ids.map((i) => lib.trackById.get(i)).filter((t) => !!t);
  const alone = $derived.by(() => {
    if (!terms.length) return null;
    if (ui.filter === "tracks") return songListing("search:tracks", "Tracks", tracks, "title", false, "No results");
    if (ui.filter === "albums") return albumListing("search:albums", "Albums", albums, 2, "No results");
    if (ui.filter === "artists") return artistListing("search:artists", "Artists", artists, "No results");
    if (ui.filter === "playlists") return playlistListing("search:playlists", playlists);
    return null;
  });
  // unfiltered: each group sorts by itself
  const groups = $derived({ artists: foundArtists(artists), albums: foundAlbums(albums), playlists: foundPlaylists(playlists), tracks: ownListing("search:all:tracks", "Tracks", "Relevance", tracks, (t) => t, { id: (t) => t.id }) });
  const marked = (key: string) => !!ui.selected?.has(key);
  /** A tap: while selecting it picks, else it goes there. */
  const tapped = (key: string, of: () => Track[], go: () => void) => { if (ui.selected) ui.toggleSelected(key, of); else go(); };
  const ofArtist = (a: (typeof artists)[number]) => a.albums.flatMap((x) => x.tracks);
  let input: HTMLInputElement;
  // not after coming back from a result: the keyboard would cover what was found
  $effect(() => { if (!ui.query) input.focus(); });
</script>
{#snippet heading(l: Listing)}
  <div class="bar"><h2>{l.title}</h2><button class="nav-btn press" aria-label="Sort {l.title.toLowerCase()}" onclick={() => { input.blur(); sortMenu(l); }}><Icon name="selector" size={20} /></button></div>
{/snippet}
<header>
  <button class="circ glass press" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>
  <input bind:this={input} bind:value={ui.query} type="text" placeholder="Search your library" aria-label="Search" enterkeyhint="search" autocomplete="off"
    onkeydown={(e) => { if (e.key === "Enter") input.blur(); else if (e.key === "Escape") ui.back(); }} />
  {#if ui.query}<button class="nav-btn press" aria-label="Clear search" onclick={() => { ui.query = ""; input.focus(); }}><Icon name="x" size={18} /></button>{/if}
</header>
<div class="chips">
  {#each KINDS as [id, label] (id)}
    <button class="press" aria-pressed={ui.filter === id} onclick={() => { ui.selected = null; ui.filter = ui.filter === id ? null : id; }}>{#if ui.filter === id}<Icon name="check" size={14} />{/if}{label}</button>
  {/each}
</div>
{#if alone?.items.length}
  <div class="alone" role="presentation" ontouchmove={() => input.blur()}>
    <div class="bar">
      <h2>{alone.title}</h2>
      <button class="nav-btn press" aria-label="Sort" onclick={() => { input.blur(); sortMenu(alone); }}><Icon name="selector" size={20} /></button>
      <button class="nav-btn press" aria-label="View" onclick={() => { input.blur(); viewMenu(alone); }}><Icon name="layout-grid" size={20} /></button>
    </div>
    <ListActions songs={alone.songs} count={alone.items.length} />
    <ZoomList items={alone.items} of={alone.of} id={alone.id} view={alone.view} level={alone.level} name={alone.name} label={alone.label} />
  </div>
  {#if ui.selected}<SelectionBar />{/if}
{:else}
<div class="results" role="presentation" ontouchmove={() => input.blur()}>
  {#if artists.length}
    <section>{@render heading(groups.artists)}
      {#each groups.artists.items as a (a.name)}
        <Row art={a.artTrack?.id ?? null} round title={a.name} sub="{plural(a.albums.length, 'album')} • {plural(a.trackCount, 'track')}" picked={marked(a.name)}
          onpick={() => tapped(a.name, () => ofArtist(a), () => nav.go({ kind: "artist", name: a.name }))} onmore={(e) => nav.openMenu(e, selectable(artistMenu(a), a.name, () => ofArtist(a)))} />
      {/each}
    </section>
  {/if}
  {#if albums.length}
    <section>{@render heading(groups.albums)}
      {#each groups.albums.items as a (a.key)}
        <Row art={a.artTrack?.id ?? null} title={a.title} sub={a.artist} picked={marked(a.key)}
          onpick={() => tapped(a.key, () => a.tracks, () => nav.go({ kind: "album", key: a.key }))} onmore={(e) => nav.openMenu(e, selectable(albumMenu(a), a.key, () => a.tracks))} />
      {/each}
    </section>
  {/if}
  {#if playlists.length}
    <section>{@render heading(groups.playlists)}
      {#each groups.playlists.items as p (p.id)}
        <Row icon={p.id === lib.likedPlaylist?.id ? "star" : "playlist"} title={p.name} sub={plural(p.trackIds.length, "track")} picked={marked(String(p.id))}
          onpick={() => tapped(String(p.id), () => songs(p.trackIds), () => nav.go(p.id === lib.likedPlaylist?.id ? { kind: "liked" } : { kind: "playlist", id: p.id }))}
          onmore={(e) => nav.openMenu(e, selectable(playlistMenu(p, songs(p.trackIds), { x: 0, y: 0 }), String(p.id), () => songs(p.trackIds)))} />
      {/each}
    </section>
  {/if}
  {#if tracks.length}
    {@const shown = groups.tracks.songs()}
    <section>{@render heading(groups.tracks)}
      <ListActions songs={groups.tracks.songs} count={shown.length} />
      {#each shown as t, i (t.id)}
        <Row art={t.hasArt ? t.id : null} title={t.title} sub={t.artist} current={t.id === player.current?.id} picked={marked(String(t.id))}
          onpick={() => { input.blur(); tapped(String(t.id), () => [t], () => player.playTracks(shown, i)); }} onmore={(e) => { input.blur(); nav.openMenu(e, selectable(trackMenu(t, { list: shown, index: i }), String(t.id), () => [t])); }}>
          {#snippet badge()}<TrackBadges track={t} />{/snippet}
        </Row>
      {/each}
    </section>
  {/if}
  {#if !artists.length && !albums.length && !tracks.length && !playlists.length}
    <div class="none">{terms.length ? "No results" : "Artists, albums, tracks and playlists"}</div>
  {/if}
</div>
{#if ui.selected}<SelectionBar />{/if}
{/if}
<style>
  .alone { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .bar { flex: none; display: flex; align-items: center; padding-right: 8px; }
  .bar h2 { flex: 1; }
  .bar button { width: 40px; height: 40px; }
  header { flex: none; display: flex; align-items: center; gap: 8px; height: 60px; padding: 0 16px; }
  header .nav-btn { width: 40px; height: 40px; }
  input { flex: 1; min-width: 0; height: 44px; padding: 0 16px; background: #ffffff14; border: 0; border-radius: 22px; font-size: 16px; user-select: text; }
  input:focus-visible { outline: none; }
  input::placeholder { color: var(--text-off); }
  .chips { flex: none; display: flex; gap: 8px; padding: 4px 16px 10px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--border); }
  .chips button { flex: none; display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: 1px solid #ffffff1f; border-radius: 17px; font-size: 13px; font-weight: 600; }
  .chips [aria-pressed=true] { background: var(--bg3); border-color: var(--toggled); color: var(--toggled); }
  .results { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  section + section { border-top: 1px solid var(--border); }
  h2 { padding: 12px 16px 4px; font-size: 13px; font-weight: 700; color: var(--text2); }
  .none { padding: 48px 24px; text-align: center; font-size: 14px; color: var(--text2); }
</style>
