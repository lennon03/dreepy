<script lang="ts">
  // The library: its front page (a row per view) and the lists, each with a big title and a glass group of buttons.
  import { app } from "../../core";
  import { shuffle } from "../../player/actions";
  import { lib } from "../../player/library.svelte";
  import { nav, type Menu } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import { pageIn, pageOut } from "../../motion";
  import { LISTS } from "./layout";
  import ListActions from "./ListActions.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import { ui } from "./state.svelte";
  import { listing } from "./views.svelte";
  import { LEVELS } from "./zoom";
  import ZoomList from "./ZoomList.svelte";

  const shown = $derived(ui.list ? listing(ui.list, ui.inside) : null);

  const open = (items: Menu) => (nav.menu = { x: 0, y: 0, items });
  function sortMenu() {
    const l = shown;
    if (!l) return;
    const set = (by: string, desc: boolean) => (ui.sorts = { ...ui.sorts, [l.view]: { by, desc } });
    open([
      ...l.sorts.map((c) => ({ label: c.label, checked: l.by === c.id, run: () => set(c.id, false) })),
      "sep",
      { label: "Ascending", checked: !l.desc, run: () => set(l.by, false) },
      { label: "Descending", checked: l.desc, run: () => set(l.by, true) },
    ]);
  }
  const viewMenu = () => open(LEVELS.map((label, i) => ({ label, checked: (ui.zoom[shown!.view] ?? shown!.level) === i, run: () => (ui.zoomAsk = i) })));
  const overflow = () => open([
    { label: "Settings", icon: "settings", run: () => ui.openSound() },
    { label: "Guide", icon: "book", run: () => (ui.guide = "index") },
  ]);
  const newList = () => (nav.popover = { x: 24, y: 200, id: null, value: "", add: [] });
  const pick = (id: (typeof LISTS)[number]["id"]) => (id === "liked" ? nav.go({ kind: "liked" }) : id === "queue" ? ui.openQueue() : ui.openList(id));
  const depth = $derived(ui.list ? 1 + ui.inside.length : 0);
  let was = 0;
  const dir = $derived.by(() => { const d = depth < was ? -1 : 1; was = depth; return d; });
</script>
<div class="library">
  {#key `${ui.list}/${ui.inside.join("/")}`}
  <div class="screen" in:pageIn={{ dir, through: true }} out:pageOut={{ dir, through: true }}>
    <header>
      {#if ui.list}<button class="circ glass press back" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>{/if}
      <h1 class="ellipsis" class:long={!!shown}>{shown?.title ?? "Library"}</h1>
      <div class="group glass">
        {#if !shown}
          <button class="press" aria-label="Shuffle all" disabled={!app.tracks.length} onclick={() => shuffle(lib.sortedTracks)}><Icon name="arrows-shuffle" size={20} /></button>
          <button class="press" aria-label="Add playlist" onclick={newList}><Icon name="plus" size={20} /></button>
        {:else}
          {#if shown.sorts.length}<button class="press" aria-label="Sort" onclick={sortMenu}><Icon name="selector" size={20} /></button>{/if}
          <button class="press" aria-label="View" onclick={viewMenu}><Icon name="layout-grid" size={20} /></button>
        {/if}
        <button class="press" aria-label="More" onclick={overflow}><Icon name="settings" size={20} /></button>
      </div>
    </header>
    {#if app.scan.running}<div class="scan">Scanning {app.scan.done} / {app.scan.total || "?"}</div>{/if}
    {#if app.ready && !app.tracks.length}
      <div class="empty">
        <div>{app.scan.running ? "Scanning your music..." : "No music yet."}</div>
        <button class="btn primary lg" onclick={() => nav.openTab("library")}><Icon name="circle-plus" size={14} />Add Folders</button>
      </div>
    {:else if !shown}
      <div class="front">
        {#each LISTS as l (l.id)}
          <button class="view-row press" onclick={() => pick(l.id)}><Icon name={l.icon} size={24} /><span><b>{l.label}</b><Icon name="chevron-right" size={18} /></span></button>
        {/each}
      </div>
    {:else}
      <section aria-label={ui.list === "tracks" ? "Songs" : LISTS.find((l) => l.id === ui.list)?.label}>
        {#if ui.list !== "playlists"}<ListActions songs={shown.songs} count={shown.items.length} />{/if}
        <ZoomList items={shown.items} of={shown.of} id={shown.id} view={shown.view} level={shown.level} name={shown.name} label={shown.label}>
          {#snippet empty()}<div class="none">{app.ready ? shown!.empty : ""}</div>{/snippet}
        </ZoomList>
      </section>
    {/if}
  </div>
  {/key}
  {#if ui.selected}<SelectionBar />{/if}
</div>
<style>
  .library { position: relative; height: 100%; overflow: hidden; }
  .screen { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg1); }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 68px; padding: 8px 16px 6px 20px; }
  h1 { flex: 1; min-width: 0; font-size: 32px; font-weight: 800; line-height: 40px; }
  h1.long { font-size: 24px; }
  .back { margin-left: -6px; }
  .group { flex: none; display: flex; padding: 0 4px; border-radius: 23px; }
  .group button { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 22px; }
  .group button:disabled { opacity: .4; }
  .scan { flex: none; padding: 0 20px 6px; font-size: 12px; color: var(--text2); }
  section { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
  .front { flex: 1; min-height: 0; overflow-y: auto; }
  .view-row { display: flex; align-items: center; gap: 18px; width: 100%; height: 54px; padding-left: 20px; text-align: left; }
  .view-row span { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; height: 100%; margin-right: 20px; border-bottom: 1px solid #ffffff24; font-size: 17px; }
  .view-row b { font-weight: 500; }
  .view-row span :global(.icon) { color: #ffffff59; }
  .none { padding: 48px 32px; text-align: center; font-size: 14px; line-height: 20px; color: var(--text2); }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; font-size: 14px; color: var(--text2); }
</style>
