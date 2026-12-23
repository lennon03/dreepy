<script lang="ts" module>
  // The one place the phone reaches the settings pages through. The list is made from the web's (eq/SettingsNav.svelte), so a new
  // page appears by itself; SHOWN must name every one, so `bun run check` fails until someone decides where it goes.
  import { entries, type EntryId } from "../../eq/SettingsNav.svelte";

  const SHOWN: Record<EntryId, boolean> = {
    sound: true,
    where: false, // the app is the player only: no extension, no whole computer
    gear: true,
    library: true,
    preview: true,
    peq: true,
    spatial: true,
    ear: true,
    advanced: true,
    about: true,
  };
  export const listed = () => entries.filter((e) => SHOWN[e.id]);
</script>
<script lang="ts">
  // The list of settings, or one page of them: the web's own page components.
  import EqSettings from "../../eq/EqSettings.svelte";
  import LibraryPage from "../../player/LibraryPage.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import { nav, type SettingsTab } from "../../player/nav.svelte";
  import Switch from "../../player/ui/Switch.svelte";
  import PageBar from "./PageBar.svelte";
  import { ui } from "./state.svelte";

  /** null: the list. */
  let { page }: { page: SettingsTab | null } = $props();
  const list = listed();
  const top = list.filter((e) => !e.bottom), bottom = list.filter((e) => e.bottom);
</script>
{#snippet row(e: (typeof list)[number])}
  <button class="item press" onclick={() => e.open()}><Icon name={e.icon} size={20} /><span class="ellipsis">{e.label}</span><Icon name="chevron-right" size={18} /></button>
{/snippet}
{#if page === null}
  <PageBar title="Settings" />
  <div class="list">
    {#each top as e, i (e.id)}
      {#if e.group && e.group !== top[i - 1]?.group}<div class="group">{e.group}</div>{/if}
      {@render row(e)}
    {/each}
    <div class="group">Now Playing</div>
    <div class="item look"><span class="ellipsis">Album art in the background</span><Switch label="Album art in the background" checked={ui.backdrop} onchange={(on) => (ui.backdrop = on)} /></div>
    <div class="sep"></div>
    {#each bottom as e (e.id)}{@render row(e)}{/each}
  </div>
{:else}
  <div class="shared">
    <button class="nav-btn back press" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button>
    {#if page === "library"}<LibraryPage />{:else}<EqSettings page={page === "equalizer" ? "tweak" : "main"} />{/if}
  </div>
{/if}
<style>
  .list { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 8px 24px; }
  .item { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 52px; padding: 0 14px; border-radius: 8px; font-size: 15px; font-weight: 500; }
  .item > span { flex: 1; }
  .item > :global(.icon) { color: var(--text2); }
  .item:active { background: var(--row-hover); }
  .look:active { background: none; }
  .look > span { padding-left: 34px; }
  .group { padding: 16px 14px 4px; font-size: 12px; font-weight: 600; color: var(--text2); }
  .sep { height: 1px; margin: 8px 14px; background: var(--line); }
  /* the shared page's own header, with the back button in front of its title */
  .shared { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; position: relative; }
  .back { position: absolute; top: 8px; left: 4px; z-index: 2; width: 40px; height: 40px; }
  .shared :global(.set-hd) { padding-left: 48px; }
  .shared :global(b) { font-weight: 600; }
</style>
