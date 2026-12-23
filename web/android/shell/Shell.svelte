<script lang="ts">
  // The phone's player, in web/App.svelte's place (core/host.ts). Only the arrangement is its own: the lists' data, menus, actions,
  // settings and panels are the web's.
  import "../../theme.css";
  import "./glass.css";
  import { untrack } from "svelte";
  import { app, init, player } from "../../core";
  import { host } from "../../core/host";
  import { recordPlays } from "../../core/plays.svelte";
  import { nav, type SettingsTab, type View } from "../../player/nav.svelte";
  import Theatre from "../../player/theatre/Theatre.svelte";
  import { theatre } from "../../player/theatre/state.svelte";
  import { theatreScreen } from "../shims/media";
  import Overlays from "../../player/ui/Overlays.svelte";
  import Toasts from "../../player/ui/Toasts.svelte";
  import { enterOver, pageIn, pageOut, pressFeedback, recede, setPace, swipeY } from "../../motion";
  import { DOCS_INDEX, parseRoute } from "../../router";
  import AddSongs from "./AddSongs.svelte";
  import AlbumPage from "./AlbumPage.svelte";
  import ArtistPage from "./ArtistPage.svelte";
  import BottomBar from "./BottomBar.svelte";
  import Dialogs from "./Dialogs.svelte";
  import Guide from "./Guide.svelte";
  import Library from "./Library.svelte";
  import MenuSheet from "./MenuSheet.svelte";
  import MiniPlayer from "./MiniPlayer.svelte";
  import NowPlaying from "./NowPlaying.svelte";
  import PlaylistPage from "./PlaylistPage.svelte";
  import SearchPage from "./SearchPage.svelte";
  import SettingsPages from "./SettingsPages.svelte";
  import SyncPage from "./SyncPage.svelte";
  import { ui } from "./state.svelte";

  ui.follow(); // first: its saved choices are read before the library is
  host.seekLevels = () => ui.seek === "bars";
  void init();
  recordPlays();
  $effect(() => pressFeedback());
  // theatre mode takes the whole screen, and holds it on while a song plays
  $effect(() => theatreScreen(theatre.open, theatre.open && player.playing));
  // Android's Back (MainActivity.java) asks here; false: nothing is open, so the app goes to the background
  Object.assign(window, { dreepyBack: () => ui.back() });

  // ---------- the page over the library: one at a time ----------
  type Page = { key: string; depth: number } & ({ sync: true } | { set: SettingsTab } | { guide: string } | { view: View });
  let was = 0;
  const page = $derived.by((): Page | null => {
    if (ui.guide !== null) return { key: "guide", depth: 1002, guide: ui.guide };
    if (ui.sync) return { key: "sync", depth: 1003, sync: true };
    const set = nav.settings;
    if (set) return { key: `set:${set}:${set === "main" ? nav.main.page : set === "equalizer" ? nav.eq.tab : ""}`, depth: 1001, set };
    const view = ui.detail;
    return view ? { key: "view:" + JSON.stringify(view), depth: Math.max(1, nav.stack.length), view } : null;
  });
  // deeper comes in from the right, shallower goes out to it
  const move = $derived.by(() => {
    const depth = page?.depth ?? 0;
    return untrack(() => { const dir = depth < was ? -1 : 1; was = depth; return { dir }; });
  });
  // what floats over the foot of the screen: the lists end above it
  let dock = $state(0);
  $effect(() => { document.documentElement.classList.toggle("solid-glass", ui.solid); });
  $effect(() => setPace(ui.fast ? 2 : 1));

  let mini = $state<HTMLDivElement>();
  let now = $state<NowPlaying>();
  const swipe = {
    start: (down: boolean) => { if (down || !now) return false; now.begin(); return true; },
    move: (dy: number) => now?.follow(dy),
    end: (_: number, vy: number) => now?.release(vy),
  };
  // the guide's links are pages of the web app: they stay in the shell, or the player (and the music) would be left behind
  function link(e: MouseEvent) {
    const a = (e.target as Element).closest("a"), href = a?.getAttribute("href");
    if (!href?.startsWith("/") || href.startsWith("/docs-img")) return;
    const route = parseRoute(href);
    if (route.view === "docs") ui.guide = route.page || DOCS_INDEX;
    else if (route.view === "player") ui.guide = null;
    else return;
    e.preventDefault();
  }
</script>
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="shell" style:--under="{dock}px" inert={theatre.open} onclick={link}>
  <div class="main">
    <div class="stack">
      <div class="base" class:covered={!!page || nav.searchOpen} use:recede={!!page}><Library /></div>
      {#each page ? [page] : [] as p (p.key)}
        <div class="page" class:covered={nav.searchOpen} in:pageIn|global={move} out:pageOut|global={move}>
          {#if "sync" in p}<SyncPage />
          {:else if "set" in p}<SettingsPages page={p.set} />
          {:else if "guide" in p}<Guide page={p.guide} />
          {:else if p.view.kind === "album"}<AlbumPage key={p.view.key} />
          {:else if p.view.kind === "artist"}<ArtistPage name={p.view.name} />
          {:else if p.view.kind === "playlist"}<PlaylistPage id={p.view.id} />
          {:else if p.view.kind === "liked"}<PlaylistPage id={null} />{/if}
        </div>
      {/each}
      {#if nav.searchOpen}<div class="search" transition:enterOver><SearchPage /></div>{/if}
    </div>
    <div class="dock" bind:clientHeight={dock}>
      {#if app.overWarning !== null}<div class="cut glass float" role="alert">Silent: the phone volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%. <button class="change press" onclick={() => ui.openSound("gear")}>Change limit</button></div>{/if}
      <div class="minibar" bind:this={mini} use:swipeY={swipe}><MiniPlayer label="Open Now Playing" onopen={() => (ui.now = true)} /></div>
      <BottomBar />
    </div>
  </div>
  {#if player.current}<NowPlaying bind:this={now} mini={() => mini} />{/if}
</div>
{#if theatre.open}<Theatre />{/if}
{#if ui.adding}<AddSongs />{/if}
<MenuSheet />
<Dialogs />
<Toasts />
<Overlays menus={false} />
<style>
  .change { font-weight: 600; color: var(--link); }
  /* deep black behind the library and its pages. The system bars are outside the page already (Capacitor pads the WebView),
     so the safe-area variables are only for one that does not */
  .shell { --bg1: #000; --row-current: #ffffff14; position: fixed; inset: 0; overflow: hidden; background: var(--bg1); padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  .main { position: relative; height: 100%; }
  .stack { position: absolute; inset: 0; overflow: hidden; }
  .base, .page { position: absolute; inset: 0; background: var(--bg1); }
  .page { display: flex; flex-direction: column; }
  .search { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg1); }
  .page :global(.panel) { border-radius: 0; background: var(--bg1); }
  /* content scrolls under the floating bars; its end rests above them */
  .stack :global(.view > .in), .stack :global(.results), .stack :global(.front), .stack :global(.doc .page), .stack :global(.body) { padding-bottom: var(--under); }
  .dock { position: absolute; left: 0; right: 0; bottom: 0; z-index: 21; display: flex; flex-direction: column; gap: 8px; padding: 6px 0 8px; pointer-events: none; }
  .dock > :global(*) { pointer-events: auto; }
  .minibar { margin: 0 12px; }
  .minibar:empty { display: none; }
  .cut { margin: 0 12px; padding: 8px 14px; border-radius: 16px; font-size: 13px; line-height: 18px; color: var(--error); }
  :global(.toasts) { bottom: 150px !important; }
</style>
