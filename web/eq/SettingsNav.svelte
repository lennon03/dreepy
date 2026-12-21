<script lang="ts" module>
  // G0: one Settings window with a left nav, like T3's settings. Each entry mounts the existing page
  // (LibraryPage, EqSettings, FindVolume); only the frame is new.
  import { nav, type EqTab, type MainPage } from "../player/nav.svelte";
  import type { IconName } from "../player/ui/icons";

  export interface Entry { id: string; label: string; icon: IconName; group?: string; bottom?: boolean; on: () => boolean; open: () => void }
  const main = (page: MainPage) => () => { nav.main.page = page; nav.openTab("main"); };
  const eq = (tab: EqTab) => () => { nav.eq.tab = tab; nav.openTab("equalizer"); };
  const isMain = (page: MainPage) => () => nav.settings === "main" && nav.main.page === page;
  const isEq = (tab: EqTab) => () => nav.settings === "equalizer" && nav.eq.tab === tab;
  export const entries: Entry[] = [
    // the one mode choice: the extension, the helper and all system sound live here
    { id: "mode", label: "Mode", icon: "layout-grid", on: isMain("mode"), open: main("mode") },
    { id: "library", label: "Library", icon: "books", on: () => nav.settings === "library", open: () => nav.openTab("library") },
    { id: "gear", label: "Gear & volume", icon: "headphones", on: () => isMain("gear")() || nav.settings === "volume", open: main("gear") },
    { id: "preview", label: "Volume boost", icon: "chart-line", group: "Equalizer", on: isEq("preview"), open: eq("preview") },
    { id: "peq", label: "EQ bands", icon: "adjustments-horizontal", group: "Equalizer", on: isEq("peq"), open: eq("peq") },
    { id: "ear", label: "Set by ear", icon: "ear", group: "Equalizer", on: isEq("ear"), open: eq("ear") },
    { id: "advanced", label: "Advanced", icon: "tool", bottom: true, on: isMain("advanced"), open: main("advanced") },
    { id: "about", label: "About", icon: "info-circle", bottom: true, on: isMain("about"), open: main("about") },
  ];
  /** What needs the player or the library: not on the page of its own (/settings). */
  const NEEDS_PLAYER = ["library", "ear"];
  /** The breadcrumb after "Settings": its parents (with a way back) and the page. */
  export function crumbs(): { parents: { label: string; open?: () => void }[]; page: string } {
    if (nav.settings === "volume") return { parents: [{ label: "Gear & volume", open: main("gear") }], page: "Find my volume" };
    const e = entries.find((x) => x.on());
    return { parents: e?.group ? [{ label: e.group }] : [], page: e?.label ?? "" };
  }
</script>
<script lang="ts">
  import Icon from "../player/ui/Icon.svelte";
  import ModeMenu from "../player/ModeMenu.svelte";

  let width = $state(innerWidth);
  const rail = $derived(width < 1000); // at 800 px the column needs the room: icons only, names in tooltips
  const shown = $derived(entries.filter((e) => !(nav.standalone && NEEDS_PLAYER.includes(e.id))));
  const top = $derived(shown.filter((e) => !e.bottom));
  const bottom = $derived(shown.filter((e) => e.bottom));
  // in the rail the name shows to the right of the icon, as in the player's collapsed sidebar
  let fly = $state<{ x: number; y: number; label: string } | null>(null);
  const enter = (ev: PointerEvent, label: string) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); fly = { x: r.right + 8, y: r.top, label }; };
</script>
<svelte:window bind:innerWidth={width} />
{#snippet item(e: Entry | null)}
  {@const label = e ? e.label : "Back to library"}
  {#if rail}
    <button class="item" class:on={e?.on()} aria-current={e?.on() ? "page" : null} aria-label={label} onclick={() => (e ? e.open() : (nav.settings = null))}
      onpointerenter={(ev) => enter(ev, label)} onpointerleave={() => (fly = null)}>
      <Icon name={e ? e.icon : "arrow-left"} size={16} /></button>
  {:else}
    <button class="item" class:on={e?.on()} aria-current={e?.on() ? "page" : null} onclick={() => (e ? e.open() : (nav.settings = null))}>
      <Icon name={e ? e.icon : "arrow-left"} size={16} /><span class="ellipsis">{label}</span></button>
  {/if}
{/snippet}
<nav class="panel" class:rail aria-label="Settings">
  {#if nav.standalone}
    {#each [["/", "Home", "arrow-left"], ["/player", "Music player", "music"]] as const as [href, label, icon]}
      {#if rail}
        <a class="item" {href} aria-label={label} onpointerenter={(ev) => enter(ev, label)} onpointerleave={() => (fly = null)}><Icon name={icon} size={16} /></a>
      {:else}
        <a class="item" {href}><Icon name={icon} size={16} /><span class="ellipsis">{label}</span></a>
      {/if}
    {/each}
  {:else}{@render item(null)}{/if}
  <div class="sep"></div>
  {#each top as e, i (e.id)}
    {#if e.group && e.group !== top[i - 1]?.group}
      {#if rail}<div class="sep" role="presentation"></div>{:else}<div class="group">{e.group}</div>{/if}
    {/if}
    {@render item(e)}
  {/each}
  <div class="fill"></div>
  {#each bottom as e (e.id)}{@render item(e)}{/each}
  <ModeMenu collapsed={rail} look="item" />
</nav>
{#if rail && fly}<div class="elev fly" style:left="{fly.x}px" style:top="{fly.y}px">{fly.label}</div>{/if}
<style>
  /* T3 (settings-general, measured): nav 240 wide, 8 padding, items 32 tall and 4 apart, padding 6/10, radius 8, icon 16,
     8 to the label, 14/500, muted until active; group labels 12/500 muted, 16 above, 4 below. */
  nav { flex: none; width: 240px; display: flex; flex-direction: column; gap: 4px; padding: 8px; overflow-y: auto; scrollbar-width: none; }
  nav.rail { width: 52px; padding: 8px 6px; align-items: center; }
  .item { flex: none; display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 6px 10px; border-radius: 8px; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--text2); }
  a.item { text-decoration: none; }
  .item > :global(.icon) { color: var(--text-off); }
  .item:hover { background: var(--nav-hover); color: var(--text); }
  .item.on { background: var(--bg3); color: var(--text); }
  .item:is(:hover, .on) > :global(.icon) { color: var(--text); }
  .item:focus-visible { outline-offset: -2px; } /* a full-width row: an outside ring would be cut */
  .rail .item { width: 40px; padding: 0; justify-content: center; }
  .group { flex: none; margin-top: 12px; padding: 0 10px; font-size: 12px; font-weight: 500; line-height: 16px; color: var(--text2); }
  .sep { flex: none; align-self: stretch; height: 1px; margin: 4px 0; background: var(--line); }
  .fly { position: fixed; z-index: 50; padding: 6px 12px; font-size: 14px; line-height: 20px; border-radius: 6px; white-space: nowrap; pointer-events: none; box-shadow: var(--shadow-sm); }
  .fill { flex: 1; min-height: 12px; }
</style>
