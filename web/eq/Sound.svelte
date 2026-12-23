<script lang="ts">
  // Sound: where the settings open, and the way to every other settings page. Left: the graph, the volume, the boost and "Hold for
  // original". Right: the place, then every page as a row (rows with little content open here).
  import { onDestroy } from "svelte";
  import { hasPlayer, placeInfo } from "../../shared/mode";
  import { cleanSpatialMode, renderName } from "../../shared/spatial/config";
  import { app } from "../core";
  import { host } from "../core/host";
  import { mobile } from "../core/mobile";
  import { features } from "../core/platform";
  import { currentPlace } from "../core/mode.svelte";
  import { bit } from "../core/output.svelte";
  import { PLACE_ICON, needsSetup, openPlayer, pickPlace, places, wanted } from "../core/places.svelte";
  import { enter } from "../motion";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import HoldButton from "../ui/HoldButton.svelte";
  import { openEntry } from "./entries";
  import EqRows from "./EqRows.svelte";
  import ListeningOn from "./ListeningOn.svelte";
  import PlaceNeeds from "./PlaceNeeds.svelte";
  import Preview from "./Preview.svelte";
  import SoundVolume from "./SoundVolume.svelte";
  import SpatialRows from "./SpatialRows.svelte";
  import { groupColor } from "./util";
  import GroupSlider from "./GroupSlider.svelte";

  const s = $derived(app.settings);
  const place = $derived(currentPlace());
  const boosted = $derived(s.groups.filter((g) => g.enabled !== false));
  const SHOWN = 4; // the rest are on the Volume boost page
  const bands = $derived(s.fixedFilters.filter((f) => f.enabled !== false).length);
  // the place that was picked but lacks something, else the present one when it has lost something
  const short = $derived(wanted.place && wanted.place !== place ? wanted.place : needsSetup() ? place : null);
  // The hold is the player's own chain: not where the extension or the helper does the sound.
  const canHold = $derived(hasPlayer(place) && !app.globalNeutral && !bit.using);
  let open = $state<"eq" | "spatial" | null>(null);
  const toggle = (id: typeof open) => (open = open === id ? null : id);
  const spatial = $derived(hasPlayer(place) ? renderName(cleanSpatialMode(s.spatialMode)).replace(/^Headphones \((.*)\)$/, "$1") : place === "computer" ? "Room file" : "Player only");
  const toRange = () => { nav.toRange = true; openEntry("gear"); };
  const toPlayer = () => (nav.settings = null);
  // standing alone, "Music" switches back to the player's place first
  function music(e: MouseEvent) {
    if (hasPlayer(currentPlace()) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void openPlayer();
  }
  const library = () => (nav.standalone ? void openPlayer("library") : nav.openTab("library"));
  const warn = $derived(app.overWarning === null || bit.using ? "" : `${features.volumeLabel} is over your limit: ${app.overWarning}% (limit ${s.volumeWarnPercent}%). The sound is cut.`);
  onDestroy(() => (wanted.place = null));
</script>

{#snippet row(icon: "volume" | "ear" | "search" | "cube" | "books" | "chart-line" | "download" | "adjustments" | "tool", label: string, value: string, run: () => void, expanded?: boolean)}
  <button class="row" class:open={expanded} aria-expanded={expanded} onclick={run}>
    <Icon name={icon} size={20} /><span class="t">{label}</span><span class="v ellipsis">{value}</span><span class="chev"><Icon name="chevron-right" size={16} /></span></button>
{/snippet}

<section class="panel sound">
  <Scroll memo="eq:main:sound" later>
    <div class="page" use:enter>
      <header>
        <svelte:element this={nav.standalone ? "a" : "span"} class="brand" href={nav.standalone ? "/" : undefined}><img src="/icon.svg" alt="" width="24" height="24"><h2>Sound</h2></svelte:element>
        {#if warn}<span class="warn" role="alert" aria-label={warn} use:tip={warn}><Icon name="alert-triangle" size={18} /></span>{/if}
        {#if nav.standalone}<a class="btn lg" href="/player" onclick={music}><Icon name="music" size={16} />Music</a>
        {:else}<button class="btn lg" onclick={toPlayer}><Icon name="music" size={16} />Music</button>{/if}
      </header>
      <div class="cols">
        <div class="left">
          <div class="set-card stage">
            <div class="graph"><Preview bare height={230} onsetup={toRange} /></div>
            {#if nav.standalone}<SoundVolume />{/if}
            <div class="boost" role="group" aria-label="Boost">
              <b>Boost</b>
              {#each boosted.slice(0, SHOWN) as g (g.id)}
                <div class="gain"><i style:background={groupColor(s.groups.indexOf(g))}></i><span class="ellipsis" title={g.name}>{g.name}</span>
                  <GroupSlider {g} disabled={!s.volumeEqEnabled || bit.using} /></div>
              {/each}
              {#if boosted.length > SHOWN || !boosted.length}<button class="btn minimal more" onclick={() => openEntry("preview")}>All groups</button>{/if}
            </div>
          </div>
          {#if canHold}<HoldButton />{/if}
        </div>
        <div class="right">
          {#if !mobile}
            <div class="seg3" role="radiogroup" aria-label="Where Dreepy works">
              {#each places as p (p.id)}
                <button role="radio" aria-checked={place === p.id} class:peek={short === p.id && place !== p.id} data-place={p.id} onclick={() => void pickPlace(p.id)}>
                  <Icon name={PLACE_ICON[p.id]} size={20} />{p.id === "player" ? "Player" : placeInfo(p.id).title}</button>
              {/each}
            </div>
          {/if}
          {#if place === "browser" && !short}<p class="tabs">Click the Dreepy icon in each tab that plays sound.</p>{/if}
          {#if short}{#key short}<PlaceNeeds place={short} />{/key}{/if}
          {#if bit.using}<div class="set-card offnote" role="status"><span>Bit-perfect: songs play as they are, without effects</span><button class="btn" onclick={() => openEntry("advanced")}>Change</button></div>{/if}
          <div class="set-card list">
            <ListeningOn />
            {@render row("volume", "Loudness", "", () => openEntry("gear"))}
            {@render row("ear", "Set by ear", "", () => openEntry("ear"))}
            {@render row("search", "Magic finder", "", () => openEntry("magic"))}
            <div class="item" class:open={open === "eq"}>
              <button class="row" aria-expanded={open === "eq"} onclick={() => toggle("eq")}>
                <Icon name="adjustments-horizontal" size={20} /><span class="t">Equalizer</span><span class="v bands">{bands ? `${bands} ${bands === 1 ? "band" : "bands"}` : ""}</span></button>
              <span class="pair"><span aria-hidden="true">EQ</span><Switch label="EQ: the equalizer" checked={s.fixedEnabled} onchange={(v) => (s.fixedEnabled = v)} /></span>
              <span class="pair"><span aria-hidden="true">By volume</span><Switch label="By volume: volume boost" checked={s.volumeEqEnabled} disabled={bit.using} onchange={(v) => (s.volumeEqEnabled = v)} /></span>
              <button class="chev" tabindex="-1" aria-hidden="true" onclick={() => toggle("eq")}><Icon name="chevron-right" size={16} /></button>
            </div>
            {#if open === "eq"}<EqRows />{/if}
            {@render row("cube", "Spatial audio", spatial, () => toggle("spatial"), open === "spatial")}
            {#if open === "spatial"}<SpatialRows />{/if}
            {#if hasPlayer(place)}{@render row("books", "Library", "", library)}{/if}
          </div>
          <div class="set-card list">
            {#if !host.app}{@render row("chart-line", "Visualiser", "", () => openEntry("visualiser"))}{/if}<!-- the sidebar's: a phone has none -->
            {@render row("download", "Export and reset", "", () => openEntry("export"))}
            {@render row("adjustments", "Loudness lab", "", () => openEntry("lab"))}
            {@render row("tool", "Advanced", "", () => openEntry("advanced"))}
            {#if host.soundRows}<host.soundRows />{/if}
          </div>
        </div>
      </div>
    </div>
  </Scroll>
</section>

<style>
  .sound { container-type: inline-size; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .page { width: 100%; max-width: 1180px; margin: 0 auto; padding: 0 24px 32px; user-select: text; font-size: 14px; line-height: 20px; }
  header { display: flex; align-items: center; gap: 12px; min-height: 68px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-right: auto; color: var(--text); text-decoration: none; }
  h2 { font-size: 16px; font-weight: 600; }
  a.btn { text-decoration: none; }
  .tabs { font-size: 13px; color: var(--text2); }
  .warn { display: flex; color: var(--error); }
  .cols { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  .left, .right { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .stage { overflow: hidden; }
  .boost { display: grid; gap: 4px; padding: 12px 20px; border-top: 1px solid var(--line); }
  .boost b { font-weight: 500; }
  .gain { display: grid; grid-template-columns: 10px minmax(0, 5.5em) minmax(0, 1fr); align-items: center; gap: 10px; min-height: 32px; }
  .gain i { width: 10px; height: 10px; border-radius: 50%; }
  .more { justify-self: start; margin-left: -8px; color: var(--text2); }
  .seg3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); }
  .seg3 button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 68px; border-radius: 9px; font-weight: 500; text-align: center; color: var(--text2); }
  .seg3 button:hover { color: var(--text); }
  .seg3 [aria-checked="true"] { background: var(--bg3); color: var(--text); }
  .seg3 .peek { color: var(--text); box-shadow: inset 0 0 0 1px var(--control-border-hover); }
  .offnote { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; }
  .list { overflow: hidden; }
  .list > :global(* + :is(.row, .item)), .list > :global(:first-child + *) { border-top: 1px solid var(--line); }
  .row, .item { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left; }
  .row { min-height: 56px; padding: 10px 16px; }
  .row:hover, .item:hover { background: var(--row-hover); }
  .row > :global(.icon) { color: var(--text2); }
  .item { padding-right: 16px; }
  .item .row { flex: 1; min-width: 0; padding-right: 0; }
  .item .row:hover { background: none; }
  .t { flex: 1 0 auto; font-weight: 500; white-space: nowrap; }
  .v { flex: 0 1 auto; min-width: 0; color: var(--text2); white-space: nowrap; }
  .chev { display: flex; color: var(--text-off); }
  .chev > :global(.icon) { transition: transform .15s; }
  .open > .chev > :global(.icon) { transform: rotate(90deg); }
  .row:focus-visible { outline-offset: -2px; }
  .pair { display: flex; flex: none; align-items: center; gap: 6px; font-size: 13px; color: var(--text2); white-space: nowrap; }
  .list { container-type: inline-size; }
  /* the equalizer's two switches need the room of its band count */
  @container (max-width: 440px) { .bands { display: none; } .item { gap: 10px; padding-right: 12px; } }
  @container (max-width: 860px) { .cols { display: flex; flex-direction: column; align-items: stretch; gap: 12px; } }
  @media (max-width: 480px) { .page { padding-inline: 8px; } header { min-height: 56px; padding-inline: 6px; } .boost { padding-inline: 14px; gap: 10px; } .seg3 button { font-size: 13px; } }
</style>
