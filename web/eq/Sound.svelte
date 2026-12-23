<script lang="ts">
  // Sound: where the settings open, and the way to every other settings page. Left: the graph, the volume, the boost and "Hold for
  // original". Right: the place, then what shapes the sound (rows with little content open here), then Advanced.
  import { onDestroy } from "svelte";
  import { MAX_BOOST_AMOUNT, boostAmountOf, gearName } from "../../shared/math";
  import { hasPlayer, placeInfo } from "../../shared/mode";
  import { cleanSpatialMode, renderName } from "../../shared/spatial/config";
  import { app } from "../core";
  import { install, installApp } from "../core/install.svelte";
  import { mobile } from "../core/mobile";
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
  import Range from "../ui/Range.svelte";
  import { openEntry } from "./entries";
  import EqRows from "./EqRows.svelte";
  import ListeningOn from "./ListeningOn.svelte";
  import MagicFinder from "./MagicFinder.svelte";
  import { loud } from "./loud.svelte";
  import PlaceNeeds from "./PlaceNeeds.svelte";
  import Preview from "./Preview.svelte";
  import SoundVolume from "./SoundVolume.svelte";
  import SpatialRows from "./SpatialRows.svelte";
  import { amountWord } from "./util";

  const s = $derived(app.settings);
  const place = $derived(currentPlace());
  const amount = $derived(boostAmountOf(s));
  const bands = $derived(s.fixedFilters.filter((f) => f.enabled !== false).length);
  // the place that was picked but lacks something, else the present one when it has lost something
  const short = $derived(wanted.place && wanted.place !== place ? wanted.place : needsSetup() ? place : null);
  // The hold is the player's own chain: not where the extension or the helper does the sound.
  const canHold = $derived(hasPlayer(place) && !app.globalNeutral && !bit.using);
  let open = $state<"eq" | "spatial" | "more" | null>(null);
  const toggle = (id: typeof open) => (open = open === id ? null : id);
  const spatial = $derived(hasPlayer(place) ? renderName(cleanSpatialMode(s.spatialMode)) : place === "computer" ? "Convolution" : "Player only");
  const toRange = () => { nav.toRange = true; openEntry("gear"); };
  const toPlayer = () => (nav.settings = null);
  // standing alone, "Music" switches back to the player's place first
  function music(e: MouseEvent) {
    if (hasPlayer(currentPlace()) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void openPlayer();
  }
  const library = () => (nav.standalone ? void openPlayer("library") : nav.openTab("library"));
  const warn = $derived(app.overWarning === null || bit.using ? "" : `System volume is over your limit: ${app.overWarning}% (limit ${s.volumeWarnPercent}%). The sound is cut.`);
  onDestroy(() => (wanted.place = null));
</script>

{#snippet row(icon: "volume" | "ear" | "adjustments-horizontal" | "cube" | "tool" | "books", label: string, value: string, run: () => void, expanded?: boolean)}
  <button class="row" class:open={expanded} aria-expanded={expanded} onclick={run}>
    <Icon name={icon} size={20} /><span class="t">{label}</span><span class="v ellipsis">{value}</span><span class="chev"><Icon name="chevron-right" size={16} /></span></button>
{/snippet}
{#snippet link(label: string, run: () => void)}
  <button class="more" onclick={run}><span class="t">{label}</span><Icon name="chevron-right" size={16} /></button>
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
            <div class="boost">
              <b>Boost</b>
              <div class="grow"><Range label="Boost amount" value={amount} max={MAX_BOOST_AMOUNT} step={0.05} text={amountWord(amount)} disabled={!s.volumeEqEnabled || !s.eqEnabled || bit.using} oninput={(v) => (s.boostAmount = v)} /></div>
              <output>{amountWord(amount)}</output>
              <Switch label="Volume boost" checked={s.volumeEqEnabled} disabled={!s.eqEnabled || bit.using} onchange={(v) => (s.volumeEqEnabled = v)} />
            </div>
          </div>
          {#if canHold}<HoldButton />{/if}
          <div class="finder"><MagicFinder /></div>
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
          {#if bit.using}<div class="set-card offnote" role="status"><span>Bit-perfect: songs play as they are, without effects</span><button class="btn" onclick={() => openEntry("where")}>Change</button></div>{/if}
          {#if !s.eqEnabled}<div class="set-card offnote" role="status"><span>All effects are off</span><button class="btn" onclick={() => (s.eqEnabled = true)}>Switch on</button></div>{/if}
          <div class="set-card list">
            <ListeningOn />
            {@render row("volume", "Loudness", s.gear.loud ? loud.text : "Not set", () => openEntry("gear"))}
            {@render row("ear", "Set by ear", "", () => openEntry("ear"))}
            <div class="item" class:open={open === "eq"}>
              <button class="row" aria-expanded={open === "eq"} onclick={() => toggle("eq")}>
                <Icon name="adjustments-horizontal" size={20} /><span class="t">Equalizer</span><span class="v">{bands ? `${bands} ${bands === 1 ? "band" : "bands"}` : ""}</span></button>
              <Switch label="Equalizer" checked={s.fixedEnabled} disabled={!s.eqEnabled} onchange={(v) => (s.fixedEnabled = v)} />
              <button class="chev" tabindex="-1" aria-hidden="true" onclick={() => toggle("eq")}><Icon name="chevron-right" size={16} /></button>
            </div>
            {#if open === "eq"}<EqRows />{/if}
            {@render row("cube", "Spatial audio", spatial, () => toggle("spatial"), open === "spatial")}
            {#if open === "spatial"}<SpatialRows />{/if}
            {#if hasPlayer(place)}{@render row("books", "Library", "", library)}{/if}
          </div>
          <div class="set-card list">
            {@render row("tool", "Advanced", "", () => toggle("more"), open === "more")}
            {#if open === "more"}
              <div class="adv">
                <div class="more"><span class="t">All effects</span><Switch label="All effects" checked={s.eqEnabled} onchange={(v) => (s.eqEnabled = v)} /></div>
                {@render link("Volume boost", () => openEntry("preview"))}
                {@render link("Where it works", () => openEntry("where"))}
                {@render link("Visualiser, export and lab", () => openEntry("advanced"))}
                <div class="more"><span class="t">Hear the difference</span><a class="btn" href="/start">Open</a></div>
                {#if install.show}<div class="more"><span class="t">Install Dreepy</span><button class="btn" onclick={installApp}>Install</button></div>{/if}
                {@render link("About", () => openEntry("about"))}
              </div>
            {/if}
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
  .boost { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 20px; border-top: 1px solid var(--line); }
  .boost b { font-weight: 500; }
  .grow { flex: 1; min-width: 0; }
  output { flex: none; min-width: 3em; text-align: right; font-weight: 500; }
  .seg3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); }
  .seg3 button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 68px; border-radius: 9px; font-weight: 500; text-align: center; color: var(--text2); }
  .seg3 button:hover { color: var(--text); }
  .seg3 [aria-checked="true"] { background: var(--bg3); color: var(--text); }
  .seg3 .peek { color: var(--text); box-shadow: inset 0 0 0 1px var(--control-border-hover); }
  .offnote { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; }
  .list { overflow: hidden; }
  .list > :global(* + :is(.row, .item)), .list > :global(:first-child + *) { border-top: 1px solid var(--line); }
  .row, .item, .more { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left; }
  .row { min-height: 56px; padding: 10px 16px; }
  .row:hover, .item:hover, button.more:hover { background: var(--row-hover); }
  .row > :global(.icon) { color: var(--text2); }
  .item { padding-right: 16px; }
  .item .row { flex: 1; min-width: 0; padding-right: 0; }
  .item .row:hover { background: none; }
  .t { flex: 1; min-width: 0; font-weight: 500; }
  .v { flex: 0 1 auto; color: var(--text2); white-space: nowrap; }
  .chev { display: flex; color: var(--text-off); }
  .chev > :global(.icon) { transition: transform .15s; }
  .open > .chev > :global(.icon) { transform: rotate(90deg); }
  .row:focus-visible, button.more:focus-visible { outline-offset: -2px; }
  .adv { padding-bottom: 6px; }
  .more { min-height: 44px; padding: 6px 16px 6px 50px; }
  .more > :global(.icon) { color: var(--text-off); }
  /* one column: the finder goes last, after the rows */
  @container (max-width: 860px) { .cols { display: flex; flex-direction: column; align-items: stretch; gap: 12px; } .left { display: contents; } .finder { order: 1; } }
  @media (max-width: 480px) { .page { padding-inline: 8px; } header { min-height: 56px; padding-inline: 6px; } .boost { padding-inline: 14px; gap: 10px; } .seg3 button { font-size: 13px; } }
</style>
