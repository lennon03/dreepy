<script lang="ts">
  import "./theme.css";
  import { app, init, player } from "./core";
  import { host } from "./core/host";
  import AddTo from "./player/AddTo.svelte";
  import EqSettings from "./eq/EqSettings.svelte";
  import AlbumView from "./player/AlbumView.svelte";
  import ArtistView from "./player/ArtistView.svelte";
  import { nav } from "./player/nav.svelte";
  import Pages from "./player/Pages.svelte";
  import PlayerBar from "./player/PlayerBar.svelte";
  import PlaylistView from "./player/PlaylistView.svelte";
  import LyricsPanel from "./player/LyricsPanel.svelte";
  import QueuePanel from "./player/QueuePanel.svelte";
  import SpatialView from "./player/spatial/SpatialView.svelte";
  import Search from "./player/Search.svelte";
  import LibraryPage from "./player/LibraryPage.svelte";
  import Sidebar from "./player/Sidebar.svelte";
  import Theatre from "./player/theatre/Theatre.svelte";
  import { theatre } from "./player/theatre/state.svelte";
  import Handle from "./player/ui/Handle.svelte";
  import Overlays from "./player/ui/Overlays.svelte";
  import Toasts from "./player/ui/Toasts.svelte";
  import { enter, pressFeedback } from "./motion";

  void init();
  $effect(() => pressFeedback()); // Motion: buttons squeeze under the pointer
  const v = $derived(nav.view);

  const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
  // A focused control takes Space itself (A1), but only when the keyboard moved focus there; a control
  // focused by a mouse click still lets Space play / pause.
  const pressable = "button, a[href], summary, [role=switch], [role=tab], [role=slider], [role=checkbox], [role=radio], [role=menuitem]";
  let down: Node | null = null; // where the last mouse / touch press landed
  let clicked: EventTarget | null = null; // the control that press focused (not one focused by code after it)
  const pressing = (t: EventTarget | null) => {
    const el = (t as HTMLElement | null)?.closest?.(pressable);
    return !!el && t !== clicked;
  };
  function onkey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "f")) { e.preventDefault(); nav.searchOpen = true; }
    // Hummingbird's Ctrl+T opens a tab in a browser: Alt+T, by the key (a Mac types another letter with Alt)
    else if (e.altKey && e.code === "KeyT" && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); if (!e.repeat) theatre.toggle(); }
    else if (e.key === " " && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target) && !pressing(e.target)) { e.preventDefault(); if (!e.repeat) player.toggle(); }
    else if (e.key === "Escape" && nav.drawer) nav.drawer = false;
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); nav.back(); }
    else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); nav.forward(); }
  }
</script>
<svelte:window onkeydown={onkey} onpointerdowncapture={(e) => (down = e.target as Node)}
  onfocusin={(e) => { clicked = down && (e.target as Node).contains(down) ? e.target : null; down = null; }} onmouseup={(e) => { if (e.button === 3) { if (!theatre.open) nav.back(); } // in theatre mode the browser's own Back leaves it
     else if (e.button === 4) nav.forward(); }} />
<div class="app" inert={theatre.open}>
  <!-- The settings are whole pages of their own, reached from the Sound page; the player bar stays. -->
  {#snippet page()}{#if nav.settings === "equalizer"}<EqSettings page="tweak" />{:else if nav.settings === "main"}<EqSettings page="main" />{:else}<LibraryPage />{/if}{/snippet}
  {#if nav.settings}
  <div class="tabpage" use:enter>{@render page()}</div>
  {:else}
  <div class="main" use:enter>
    {#if !nav.phone}<Sidebar />{#if nav.ui.collapsed}<div class="gap"></div>{:else}<Handle panel="sidebar" side="left" />{/if}{/if}
    {#if !nav.phone || !nav.panel}<main class="panel">
      {#key v}
        <!-- Motion: each view fades and rises in when it opens -->
        <div class="view" use:enter={{ y: 6, duration: 0.2 }}>
          {#if v.kind === "album"}<AlbumView key={v.key} />
          {:else if v.kind === "artist"}<ArtistView name={v.name} />
          {:else if v.kind === "playlist"}<PlaylistView id={v.id} />
          {:else if v.kind === "liked"}<PlaylistView id={null} />
          {:else if v.kind === "spatial"}<SpatialView />
          {:else}<Pages kind={v.kind} />{/if}
        </div>
      {/key}
    </main>{/if}
    {#if nav.panel}{#if !nav.phone}<Handle panel="queue" side="right" />{/if}{#if nav.panel === "queue"}<QueuePanel />{:else}<LyricsPanel />{/if}{/if}
  </div>
  {/if}
  <PlayerBar />
</div>
{#if nav.phone && nav.drawer}
  <button class="shade" aria-label="Close menu" onclick={() => (nav.drawer = false)}></button>
  <div class="drawer"><Sidebar /></div>
{/if}
{#if theatre.open}<Theatre />{/if}
{#if nav.searchOpen}<Search />{/if}
{#if nav.addTo}<AddTo ids={nav.addTo} />{/if}
<Toasts />
<Overlays />
<style>
  .app { height: 100vh; height: 100dvh; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .shade { position: fixed; inset: 0; z-index: 60; background: #0000009e; }
  .drawer { position: fixed; inset: 6px auto 6px 6px; z-index: 61; display: flex; max-width: calc(100vw - 60px); }
  .main { flex: 1; min-height: 0; display: flex; }
  .gap { flex: none; width: 6px; }
  .tabpage { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .tabpage :global(b) { font-weight: 600; } /* G4: one semibold in the settings, no 700 */
  .tabpage :global(*) { scrollbar-width: thin; scrollbar-color: #686871 transparent; } /* G5: any native scrollbar in the settings is thin, like the floating one */
  main { flex: 1; min-width: 0; }
  .view { height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .view > :global(*) { flex: 1; min-height: 0; }
</style>
