<script lang="ts">
  import "./theme.css";
  import { api, app, init, player } from "./core";
  import { report } from "./player/actions";
  import AddTo from "./player/AddTo.svelte";
  import EqSettings from "./eq/EqSettings.svelte";
  import FindVolume from "./eq/FindVolume.svelte";
  import SettingsNav from "./eq/SettingsNav.svelte";
  import AlbumView from "./player/AlbumView.svelte";
  import ArtistView from "./player/ArtistView.svelte";
  import { nav } from "./player/nav.svelte";
  import Pages from "./player/Pages.svelte";
  import PlayerBar from "./player/PlayerBar.svelte";
  import PlaylistView from "./player/PlaylistView.svelte";
  import QueuePanel from "./player/QueuePanel.svelte";
  import Search from "./player/Search.svelte";
  import LibraryPage from "./player/LibraryPage.svelte";
  import Sidebar from "./player/Sidebar.svelte";
  import TabStrip from "./player/TabStrip.svelte";
  import Handle from "./player/ui/Handle.svelte";
  import Icon from "./player/ui/Icon.svelte";
  import Overlays from "./player/ui/Overlays.svelte";
  import VariantPanel from "./dev/VariantPanel.svelte";
  import { variant } from "./dev/variants.svelte";

  void init();
  const v = $derived(nav.view);
  $effect(() => { document.documentElement.dataset.g8 = variant("G8"); }); // G8: picks the edge tokens in theme.css
  $effect(() => { document.documentElement.dataset.g4 = variant("G4"); document.documentElement.dataset.g4r = variant("G4R"); }); // G4: the type scale tokens in theme.css
  $effect(() => { document.documentElement.dataset.g5 = variant("G5"); }); // G5: the Equalizer's column width in theme.css

  const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
  // A focused control takes Space itself (A1). Option A: only when the keyboard moved focus there; a control
  // focused by a mouse click still lets Space play / pause. Option B: always.
  const pressable = "button, a[href], summary, [role=switch], [role=tab], [role=slider], [role=checkbox], [role=radio], [role=menuitem]";
  let down: Node | null = null; // where the last mouse / touch press landed
  let clicked: EventTarget | null = null; // the control that press focused (not one focused by code after it)
  const pressing = (t: EventTarget | null) => {
    const el = (t as HTMLElement | null)?.closest?.(pressable);
    return !!el && (variant("A1") === "B" || t !== clicked);
  };
  function onkey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "f")) { e.preventDefault(); nav.searchOpen = true; }
    else if (e.key === " " && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target) && !pressing(e.target)) { e.preventDefault(); if (!e.repeat) player.toggle(); }
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); nav.back(); }
    else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); nav.forward(); }
  }
</script>
<svelte:window onkeydown={onkey} onpointerdowncapture={(e) => (down = e.target as Node)}
  onfocusin={(e) => { clicked = down && (e.target as Node).contains(down) ? e.target : null; down = null; }} onmouseup={(e) => { if (e.button === 3) nav.back(); else if (e.button === 4) nav.forward(); }} />
<div class="app">
  <!-- G0: option A is one Settings window with a left nav and no tab strip; option B, a tab per settings page -->
  {#if variant("G0") !== "A" && (nav.open.library || nav.open.equalizer || nav.open.main || nav.open.volume)}<TabStrip />{/if}
  <!-- The settings are whole pages of their own; the player bar stays. -->
  {#snippet page()}{#if nav.settings === "equalizer"}<EqSettings page="tweak" />{:else if nav.settings === "main"}<EqSettings page="main" />{:else if nav.settings === "volume"}<FindVolume />{:else}<LibraryPage />{/if}{/snippet}
  {#if nav.settings && variant("G0") === "A"}
  <div class="frame"><SettingsNav /><div class="tabpage">{@render page()}</div></div>
  {:else if nav.settings}
  <div class="tabpage">{@render page()}</div>
  {:else}
  <div class="main">
    <Sidebar />
    {#if nav.ui.collapsed}<div class="gap"></div>{:else}<Handle panel="sidebar" side="left" />{/if}
    <main class="panel">
      {#key v}
        {#if v.kind === "album"}<AlbumView key={v.key} />
        {:else if v.kind === "artist"}<ArtistView name={v.name} />
        {:else if v.kind === "playlist"}<PlaylistView id={v.id} />
        {:else if v.kind === "liked"}<PlaylistView id={null} />
        {:else}<Pages kind={v.kind} />{/if}
      {/key}
    </main>
    {#if nav.ui.queueOpen}<Handle panel="queue" side="right" /><QueuePanel />{/if}
  </div>
  {/if}
  <PlayerBar />
</div>
{#if nav.searchOpen}<Search />{/if}
{#if nav.addTo}<AddTo ids={nav.addTo} />{/if}
{#if app.error}
  <div class="toast" role="alert"><span>{app.error}</span><button class="nav-btn" onclick={() => (app.error = null)} aria-label="Dismiss"><Icon name="x" size={14} /></button></div>
{/if}
{#if app.update?.phase === "ready" && !app.updateToastClosed}
  <div class="toast quiet" class:up={app.error} role="status">
    <span>Dreepy {app.update.available?.label} is installed. It starts the next time you open the app.</span>
    <button class="btn sm" onclick={() => api.restartUpdate().catch(report)}>Restart now</button>
    <button class="nav-btn" onclick={() => (app.updateToastClosed = true)} aria-label="Dismiss"><Icon name="x" size={14} /></button>
  </div>
{/if}
<Overlays />
<VariantPanel />
<style>
  .app { height: 100vh; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .main { flex: 1; min-height: 0; display: flex; }
  .gap { flex: none; width: 6px; }
  .tabpage { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .frame { flex: 1; min-height: 0; display: flex; gap: 6px; }
  :is(.tabpage, .frame) :global(b) { font-weight: 600; } /* G4: one semibold in the settings, no 700 */
  :is(.tabpage, .frame) :global(*) { scrollbar-width: thin; scrollbar-color: #686871 transparent; } /* G5: any native scrollbar in the settings is thin, like the floating one */
  main { flex: 1; min-width: 0; }
  .toast { position: fixed; right: 12px; bottom: 78px; z-index: 75; max-width: 420px; display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; font-size: 14px; background: #291817; border: 1px solid #3f2423; border-radius: 6px; color: #f2e8e8; user-select: text; box-shadow: var(--shadow-md); }
  .toast.quiet { background: var(--bg2); border-color: var(--border); color: var(--text); user-select: none; }
  .toast.up { bottom: 138px; }
</style>
