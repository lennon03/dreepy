<script lang="ts">
  // Search, full screen after Auxio: back and the field, filter chips, grouped results. It finds what the web's search finds.
  import { player } from "../../core";
  import { albumMenu, artistMenu, playlistMenu, trackMenu } from "../../player/actions";
  import { lib } from "../../player/library.svelte";
  import { nav, plural } from "../../player/nav.svelte";
  import { searchLibrary, searchTerms } from "../../player/search";
  import Icon from "../../player/ui/Icon.svelte";
  import Row from "./Row.svelte";
  import { ui } from "./state.svelte";
  import TrackBadges from "./TrackBadges.svelte";

  const KINDS = [["tracks", "Tracks"], ["albums", "Albums"], ["artists", "Artists"], ["playlists", "Playlists"]] as const;
  let terms = $state.raw(searchTerms(ui.query));
  $effect(() => {
    const q = ui.query;
    const t = setTimeout(() => (terms = searchTerms(q)), 80);
    return () => clearTimeout(t);
  });
  // one kind alone has the screen to itself, so more of it
  const found = $derived(searchLibrary(terms, ui.filter ? 200 : 30));
  const show = (k: (typeof KINDS)[number][0]) => !!terms.length && (!ui.filter || ui.filter === k);
  const artists = $derived(show("artists") ? found.artists : []);
  const albums = $derived(show("albums") ? found.albums : []);
  const tracks = $derived(show("tracks") ? found.tracks : []);
  const playlists = $derived(show("playlists") ? found.playlists : []);
  const songs = (ids: number[]) => ids.map((i) => lib.trackById.get(i)).filter((t) => !!t);
  let input: HTMLInputElement;
  // not after coming back from a result: the keyboard would cover what was found
  $effect(() => { if (!ui.query) input.focus(); });
</script>
<header>
  <button class="circ glass press" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>
  <input bind:this={input} bind:value={ui.query} type="text" placeholder="Search your library" aria-label="Search" enterkeyhint="search" autocomplete="off"
    onkeydown={(e) => { if (e.key === "Enter") input.blur(); else if (e.key === "Escape") ui.back(); }} />
  {#if ui.query}<button class="nav-btn press" aria-label="Clear search" onclick={() => { ui.query = ""; input.focus(); }}><Icon name="x" size={18} /></button>{/if}
</header>
<div class="chips">
  {#each KINDS as [id, label] (id)}
    <button class="press" aria-pressed={ui.filter === id} onclick={() => (ui.filter = ui.filter === id ? null : id)}>{#if ui.filter === id}<Icon name="check" size={14} />{/if}{label}</button>
  {/each}
</div>
<div class="results" role="presentation" ontouchmove={() => input.blur()}>
  {#if artists.length}
    <section><h2>Artists</h2>
      {#each artists as a (a.name)}
        <Row art={a.artTrack?.id ?? null} round title={a.name} sub="{plural(a.albums.length, 'album')} • {plural(a.trackCount, 'track')}"
          onpick={() => nav.go({ kind: "artist", name: a.name })} onmore={(e) => nav.openMenu(e, artistMenu(a))} />
      {/each}
    </section>
  {/if}
  {#if albums.length}
    <section><h2>Albums</h2>
      {#each albums as a (a.key)}
        <Row art={a.artTrack?.id ?? null} title={a.title} sub={a.artist} onpick={() => nav.go({ kind: "album", key: a.key })} onmore={(e) => nav.openMenu(e, albumMenu(a))} />
      {/each}
    </section>
  {/if}
  {#if playlists.length}
    <section><h2>Playlists</h2>
      {#each playlists as p (p.id)}
        <Row icon={p.id === lib.likedPlaylist?.id ? "star" : "playlist"} title={p.name} sub={plural(p.trackIds.length, "track")}
          onpick={() => nav.go(p.id === lib.likedPlaylist?.id ? { kind: "liked" } : { kind: "playlist", id: p.id })}
          onmore={(e) => nav.openMenu(e, playlistMenu(p, songs(p.trackIds), { x: 0, y: 0 }))} />
      {/each}
    </section>
  {/if}
  {#if tracks.length}
    <section><h2>Tracks</h2>
      {#each tracks as t, i (t.id)}
        <Row art={t.hasArt ? t.id : null} title={t.title} sub={t.artist} current={t.id === player.current?.id}
          onpick={() => { input.blur(); player.playTracks(tracks, i); }} onmore={(e) => { input.blur(); nav.openMenu(e, trackMenu(t, { list: tracks, index: i })); }}>
          {#snippet badge()}<TrackBadges track={t} />{/snippet}
        </Row>
      {/each}
    </section>
  {/if}
  {#if !artists.length && !albums.length && !tracks.length && !playlists.length}
    <div class="none">{terms.length ? "No results" : "Artists, albums, tracks and playlists"}</div>
  {/if}
</div>
<style>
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
