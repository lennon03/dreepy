<script lang="ts">
  // The phone's player, in web/App.svelte's place (core/host.ts). Only the arrangement is its own: the lists' data, menus, detail
  // pages, settings and panels are the web's.
  import "../../theme.css";
  import { untrack } from "svelte";
  import { app, init, player } from "../../core";
  import AddTo from "../../player/AddTo.svelte";
  import AlbumView from "../../player/AlbumView.svelte";
  import ArtistView from "../../player/ArtistView.svelte";
  import { nav, type SettingsTab, type View } from "../../player/nav.svelte";
  import PlaylistView from "../../player/PlaylistView.svelte";
  import Search from "../../player/Search.svelte";
  import Overlays from "../../player/ui/Overlays.svelte";
  import Toasts from "../../player/ui/Toasts.svelte";
  import { pageIn, pageOut, pressFeedback, recede, swipeY } from "../../motion";
  import { DOCS_INDEX, parseRoute } from "../../router";
  import Guide from "./Guide.svelte";
  import Library from "./Library.svelte";
  import MenuSheet from "./MenuSheet.svelte";
  import MiniPlayer from "./MiniPlayer.svelte";
  import NowPlaying from "./NowPlaying.svelte";
  import SettingsPages from "./SettingsPages.svelte";
  import { ui } from "./state.svelte";

  void init();
  ui.follow();
  $effect(() => pressFeedback());

  // ---------- the page over the library: one at a time ----------
  type Page = { key: string; depth: number } & ({ set: SettingsTab } | { guide: string } | { list: true } | { view: View });
  let was = 0;
  const page = $derived.by((): Page | null => {
    if (ui.guide !== null) return { key: "guide", depth: 1002, guide: ui.guide };
    const set = nav.settings;
    if (set) return { key: `set:${set}:${set === "main" ? nav.main.page : set === "equalizer" ? nav.eq.tab : ""}`, depth: 1001, set };
    if (ui.settings) return { key: "settings", depth: 1000, list: true };
    const view = ui.detail;
    return view ? { key: "view:" + JSON.stringify(view), depth: Math.max(1, nav.stack.length), view } : null;
  });
  // deeper comes in from the right, shallower goes out to it
  const move = $derived.by(() => {
    const depth = page?.depth ?? 0;
    return untrack(() => { const dir = depth < was ? -1 : 1; was = depth; return { dir }; });
  });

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
<div class="shell" onclick={link}>
  <div class="main">
    <div class="stack">
      <div class="base" use:recede={!!page}><Library /></div>
      {#each page ? [page] : [] as p (p.key)}
        <div class="page" in:pageIn|global={move} out:pageOut|global={move}>
          {#if "set" in p}<SettingsPages page={p.set} />
          {:else if "guide" in p}<Guide page={p.guide} />
          {:else if "list" in p}<SettingsPages page={null} />
          {:else if p.view.kind === "album"}<div class="view"><AlbumView key={p.view.key} /></div>
          {:else if p.view.kind === "artist"}<div class="view"><ArtistView name={p.view.name} /></div>
          {:else if p.view.kind === "playlist"}<div class="view"><PlaylistView id={p.view.id} /></div>
          {:else if p.view.kind === "liked"}<div class="view"><PlaylistView id={null} /></div>{/if}
        </div>
      {/each}
    </div>
    {#if app.overWarning !== null}<div class="cut" role="alert">Silent: the system volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%.</div>{/if}
    <div class="minibar" bind:this={mini} use:swipeY={swipe}><MiniPlayer label="Open Now Playing" onopen={() => (ui.now = true)} /></div>
  </div>
  {#if player.current}<NowPlaying bind:this={now} mini={() => mini} />{/if}
</div>
<MenuSheet />
{#if nav.searchOpen}<Search />{/if}
{#if nav.addTo}<AddTo ids={nav.addTo} />{/if}
<Toasts />
<Overlays menus={false} />
<style>
  /* the system bars are outside the page already (Capacitor pads the WebView), so the safe-area variables are only for one that does not */
  .shell { position: fixed; inset: 0; overflow: hidden; background: var(--bg1); padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  .main { height: 100%; display: flex; flex-direction: column; }
  .stack { flex: 1; min-height: 0; position: relative; overflow: hidden; }
  .base, .page { position: absolute; inset: 0; background: var(--bg1); }
  .page { display: flex; flex-direction: column; }
  .view { height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .view > :global(*) { flex: 1; min-height: 0; }
  .page :global(.panel) { border-radius: 0; }
  .minibar { flex: none; border-top: 1px solid var(--border); }
  .minibar:empty { display: none; }
  .cut { flex: none; padding: 6px 12px; font-size: 13px; line-height: 18px; color: var(--error); }
  :global(.toasts) { bottom: 76px !important; }
</style>
