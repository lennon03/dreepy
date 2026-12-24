<script lang="ts">
  // The frame of an album, artist or playlist page, arranged after Auxio: back and actions on top; then the cover, what it is, its
  // name, a line or two, Play, Shuffle and Select; then the list, with the library's sort, densities, letters and selection. The name
  // moves up into the top bar once it has scrolled away.
  import type { Snippet } from "svelte";
  import { player } from "../../core";
  import { shuffle } from "../../player/actions";
  import { nav } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import { ui } from "./state.svelte";
  import { sortMenu, viewMenu, type Listing } from "./views.svelte";
  import ZoomList from "./ZoomList.svelte";
  let { type, name, meta, listing, current, memo, cover, by, actions, section, footer, empty: emptyText = "" }: {
    type: string; name: string; meta: string; listing: Listing; /** The song that plays is one of these. */ current: boolean; memo: string;
    cover: Snippet; by?: Snippet; actions: Snippet; section: string; footer?: Snippet; empty?: string;
  } = $props();
  const tracks = $derived(listing.songs());
  const on = $derived(current && player.playing);
  let title: HTMLHeadingElement | undefined = $state();
  let away = $state(false);
  const onscroll = (e: Event) => { away = !!title && (e.target as HTMLElement).scrollTop > title.offsetTop + title.offsetHeight - 8; };
  // scroll does not bubble: caught on the way down
  const watch = (n: HTMLElement) => { n.addEventListener("scroll", onscroll, true); return { destroy: () => n.removeEventListener("scroll", onscroll, true) }; };
</script>
<header>
  <button class="circ glass press" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>
  <span class="ellipsis small" class:away aria-hidden="true">{name}</span>
  <div class="group glass">{@render actions()}</div>
</header>
<div class="list" use:watch>
  <ZoomList items={listing.items} of={listing.of} id={listing.id} view={listing.view} level={listing.level} name={listing.name} label={listing.label} {memo} {footer}>
    {#snippet header()}
      <div class="head">
        <div class="cover">{@render cover()}</div>
        <div class="type">{type}</div>
        <h1 bind:this={title}>{name}</h1>
        {@render by?.()}
        <div class="meta">{meta}</div>
        <div class="buttons">
          <button class="btn lg press" disabled={!tracks.length} onclick={() => (current ? player.toggle() : player.playTracks(tracks))}><Icon name={on ? "player-pause" : "player-play"} />{on ? "Pause" : "Play"}</button>
          <button class="btn lg primary press" disabled={!tracks.length} onclick={() => shuffle(tracks)}><Icon name="arrows-shuffle" />Shuffle</button>
          <button class="btn lg press pick" aria-label="Select" aria-pressed={!!ui.selected} disabled={!tracks.length} onclick={() => (ui.selected = ui.selected ? null : new Map())}><Icon name="check" /></button>
        </div>
      </div>
      {#if listing.items.length}
        <div class="section">
          <h2>{section}</h2>
          <button class="nav-btn press" aria-label="Sort" onclick={() => sortMenu(listing)}><Icon name="selector" size={20} /></button>
          <button class="nav-btn press" aria-label="View" onclick={() => viewMenu(listing)}><Icon name="layout-grid" size={20} /></button>
        </div>
      {/if}
    {/snippet}
    {#snippet empty()}<div class="none">{emptyText}</div>{/snippet}
  </ZoomList>
</div>
{#if ui.selected && !nav.searchOpen}<SelectionBar />{/if}
<style>
  header { flex: none; display: flex; align-items: center; gap: 4px; height: 60px; padding: 0 16px; }
  .group { flex: none; display: flex; padding: 0 4px; border-radius: 23px; }
  .group:not(:has(button)) { display: none; }
  .group :global(button) { width: 44px; height: 44px; border-radius: 22px; }
  .small { flex: 1; padding: 0 8px; font-size: 17px; font-weight: 600; opacity: 0; transition: opacity .16s; }
  .small.away { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { .small { transition: none; } }
  .list { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .head { display: flex; flex-direction: column; align-items: flex-start; padding: 0 16px 16px; border-bottom: 1px solid var(--border); }
  .cover { align-self: center; width: min(264px, 68vw); aspect-ratio: 1; margin: 4px 0 20px; }
  .cover > :global(.art) { width: 100% !important; height: 100% !important; box-shadow: var(--shadow-sm); }
  .type { font-size: 12px; font-weight: 700; color: var(--toggled); }
  h1 { max-width: 100%; font-size: 24px; font-weight: 800; line-height: 30px; overflow-wrap: anywhere; }
  .head > :global(.by) { max-width: 100%; font-size: 15px; line-height: 22px; color: var(--text2); }
  .meta { font-size: 13px; line-height: 20px; color: var(--text2); }
  .buttons { align-self: stretch; display: flex; gap: 8px; margin-top: 14px; }
  .buttons .btn { flex: 1; justify-content: center; height: 46px; border-radius: 14px; font-weight: 600; }
  .buttons .pick { flex: none; width: 52px; }
  .pick[aria-pressed=true] { color: #4da3ff; }
  .section { display: flex; align-items: center; padding-right: 8px; }
  .section button { width: 40px; height: 40px; }
  h2 { flex: 1; padding: 14px 16px 6px; font-size: 13px; font-weight: 700; color: var(--text2); }
  .none { padding: 24px; text-align: center; font-size: 14px; color: var(--text2); }
</style>
