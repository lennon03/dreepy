<script lang="ts">
  import "./theme.css";
  import { app, init, player } from "./core";
  import EqPage from "./eq/EqPage.svelte";
  import Sidebar from "./player/Sidebar.svelte";
  import PlayerBar from "./player/PlayerBar.svelte";
  import QueuePanel from "./player/QueuePanel.svelte";
  import ContextMenu from "./player/ContextMenu.svelte";
  import Dialog from "./player/Dialog.svelte";
  import AlbumsPage from "./player/AlbumsPage.svelte";
  import AlbumPage from "./player/AlbumPage.svelte";
  import ArtistsPage from "./player/ArtistsPage.svelte";
  import ArtistPage from "./player/ArtistPage.svelte";
  import TracksPage from "./player/TracksPage.svelte";
  import PlaylistsPage from "./player/PlaylistsPage.svelte";
  import PlaylistPage from "./player/PlaylistPage.svelte";
  import SearchPage from "./player/SearchPage.svelte";
  import SettingsPage from "./player/SettingsPage.svelte";
  import { nav } from "./player/nav.svelte";

  void init();
  const v = $derived(nav.view);


  function typing(t: EventTarget | null) {
    const el = t as HTMLElement | null;
    return !!el && (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
  }
  function onkey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "f")) { e.preventDefault(); nav.search(); return; }
    if (e.key === " " && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target)) {
      e.preventDefault();
      player.toggle();
    }
  }
</script>
<svelte:window onkeydown={onkey} />
<div class="shell">
  {#if app.error}
    <div class="err"><span>{app.error}</span><button class="icon-btn" onclick={() => (app.error = null)} aria-label="Dismiss">x</button></div>
  {/if}
  <div class="main">
    <Sidebar />
    <main class="panel page">
      {#if !app.ready}<div class="empty">Loading your library...</div>{/if}
      {#if app.ready}
        {#if v.kind === "albums"}<AlbumsPage />
        {:else if v.kind === "album"}<AlbumPage albumKey={v.key} />
        {:else if v.kind === "artists"}<ArtistsPage />
        {:else if v.kind === "artist"}<ArtistPage name={v.name} />
        {:else if v.kind === "tracks"}<TracksPage />
        {:else if v.kind === "playlists"}<PlaylistsPage />
        {:else if v.kind === "playlist"}<PlaylistPage id={v.id} />
        {:else if v.kind === "search"}<SearchPage />
        {:else if v.kind === "settings"}<SettingsPage />{/if}
      {/if}
      {#if v.kind === "eq"}<div class="eqwrap"><EqPage /></div>{/if}
    </main>
    {#if nav.queueOpen}<QueuePanel />{/if}
  </div>
  <PlayerBar />
</div>
<ContextMenu />
<Dialog />
<style>
  .shell { display: flex; flex-direction: column; height: 100vh; padding: var(--gap); gap: var(--gap); }
  .main { flex: 1; min-height: 0; display: flex; gap: var(--gap); }
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .eqwrap { flex: 1; min-height: 0; overflow: auto; }

  .err { background: #291817; border: 1px solid #4d2422; color: #f2e8e8; border-radius: 8px; padding: 6px 12px; display: flex; justify-content: space-between; align-items: center; }
</style>
