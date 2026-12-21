<script lang="ts">
  // `/settings` and `/settings/<section>`: the sound settings on a page of their own, without the player. The same pages as in the
  // player (EqSettings), so a change reaches the extension and the helper the same way: init() starts the store, which pushes the
  // settings to the extension and the table to the helper. Nothing here plays audio. Left out: Library, Set by ear and its results,
  // the song strip, the tour (they need the player or a playing song).
  import { init } from "../core";
  import { enter, pressFeedback } from "../motion";
  import { nav } from "../player/nav.svelte";
  import Overlays from "../player/ui/Overlays.svelte";
  import Toasts from "../player/ui/Toasts.svelte";
  import EqSettings from "../eq/EqSettings.svelte";
  import SettingsNav, { entries } from "../eq/SettingsNav.svelte";
  import { settingsPath } from "../router";

  let { section }: { section: string | null } = $props();
  const FIRST = "sound";
  const OLD: Record<string, string> = { mode: "where" }; // addresses of older versions
  const open = (id: string) => (entries.find((e) => e.id === (OLD[id] ?? id) && e.id !== "library" && e.id !== "ear") ?? entries.find((e) => e.id === FIRST)!).open();

  nav.enterStandalone();
  if (nav.eq.tab === "ear") nav.eq.tab = "preview";
  // svelte-ignore state_referenced_locally
  open(section ?? FIRST); // the page is a full load per address, so the section is read once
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
