<script lang="ts">
  // `/settings` and `/settings/<section>`: the sound settings on a page of their own, without the player. The same pages as in the
  // player (EqSettings), so a change reaches the extension and the helper the same way: init() starts the store, which pushes the
  // settings to the extension and the table to the helper. Nothing here plays a song. Left out: Library, Set by ear and its results,
  // the song strip, the tour (they need the player or a playing song). Outside the player's place this page also stands in for the player
  // (Root.svelte); Set by ear is then listed and says what it needs.
  import { hasPlayer, hiddenEntries } from "../../shared/mode";
  import { init } from "../core";
  import { currentPlace } from "../core/mode.svelte";
  import { enter, pressFeedback } from "../motion";
  import { nav } from "../player/nav.svelte";
  import Overlays from "../player/ui/Overlays.svelte";
  import Toasts from "../player/ui/Toasts.svelte";
  import EqSettings from "../eq/EqSettings.svelte";
  import SettingsNav, { entries } from "../eq/SettingsNav.svelte";
  import { settingsPath } from "../router";

  let { section, instead = false }: { section: string | null; instead?: boolean } = $props();
  const FIRST = "sound";
  const OLD: Record<string, string> = { mode: "where" }; // addresses of older versions
  const hidden = hiddenEntries(true, currentPlace());
  const open = (id: string) => (entries.find((e) => e.id === (OLD[id] ?? id) && !hidden.includes(e.id)) ?? entries.find((e) => e.id === FIRST)!).open();

  // standing in for the player: the settings page it showed stays, and the player comes back to the library, not to that page
  // svelte-ignore state_referenced_locally
  const was = instead && nav.settings ? entries.find((e) => e.on())?.id : undefined;
  // svelte-ignore state_referenced_locally
  if (instead) { nav.settings = null; nav.menu = null; nav.popover = null; nav.searchOpen = false; }
  nav.enterStandalone();
  if (nav.eq.tab === "ear" && hasPlayer(currentPlace())) nav.eq.tab = "preview";
  // svelte-ignore state_referenced_locally
  open(section ?? was ?? FIRST); // the page is a full load per address, so the section is read once
  void init();
  $effect(() => pressFeedback());
  // the address follows the part that shows, so a reload or a shared link comes back to it
  $effect(() => {
    const id = entries.find((e) => e.on())?.id;
    if (id) history.replaceState(null, "", settingsPath(id));
  });
  $effect(() => { document.title = "Sound settings - Dreepy"; return () => { document.title = "Dreepy"; }; });
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<div class="app">
  <div class="frame">
    <SettingsNav />
    <div class="tabpage" use:enter>{#if nav.settings === "equalizer"}<EqSettings page="tweak" />{:else}<EqSettings page="main" />{/if}</div>
  </div>
</div>
<Toasts />
<Overlays />
<style>
  .app { height: 100vh; height: 100dvh; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .frame { flex: 1; min-height: 0; display: flex; gap: 6px; }
  .tabpage { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  :is(.tabpage, .frame) :global(b) { font-weight: 600; }
  :is(.tabpage, .frame) :global(*) { scrollbar-width: thin; scrollbar-color: #686871 transparent; }
</style>
