<script lang="ts">
  // The settings pages except the library. The Sound page is a page of its own; the others are reached from it, in one frame: the header
  // (way back) and the page.
  // "main": Sound, Loudness, Magic finder, Spatial audio, Visualiser, Export and reset, Loudness lab, Advanced and its pages.
  // "tweak": Volume boost, Equalizer, Set by ear.
  import { MAX_BOOST_AMOUNT, boostAmountOf } from "../../shared/math";
  import { hasPlayer } from "../../shared/mode";
  import { app } from "../core";
  import { mobile } from "../core/mobile";
  import { currentPlace } from "../core/mode.svelte";
  import { reveal } from "../motion";
  import { nav } from "../player/nav.svelte";
  import VisPicker from "../player/VisPicker.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import Range from "../ui/Range.svelte";
  import AbStrip from "./AbStrip.svelte";
  import EarHistory from "./EarHistory.svelte";
  import ExportReset from "./ExportReset.svelte";
  import Groups from "./Groups.svelte";
  import ListeningOn from "./ListeningOn.svelte";
  import LoudnessLab from "./LoudnessLab.svelte";
  import NeedsPlayer from "./NeedsPlayer.svelte";
  import Advanced from "./Advanced.svelte";
  import EffectsTable from "../ui/EffectsTable.svelte";
  import Loudness from "./Loudness.svelte";
  import MagicFinder from "./MagicFinder.svelte";
  import Output from "./Output.svelte";
  import PageTitle from "./PageTitle.svelte";
  import Peq from "./Peq.svelte";
  import Preview from "./Preview.svelte";
  import EarCompare from "./EarCompare.svelte";
  import SetByEar from "./SetByEar.svelte";
  import Sound from "./Sound.svelte";
  import Spatial from "./Spatial.svelte";
  import { loud } from "./loud.svelte";
  import { amountWord } from "./util";

  let { page }: { page: "main" | "tweak" } = $props();
  const part = $derived(page === "tweak" ? null : nav.main.page);
  const tab = $derived(page === "tweak" ? nav.eq.tab : null);
  const s = $derived(app.settings);
  const there = $derived(hasPlayer(currentPlace()));
  // "Set markers" in the preview opens the Loudness page at its markers (it takes the flag)
  function toRange() { nav.toRange = true; nav.main.page = "gear"; nav.openTab("main"); }

  const volPct = $derived(app.overWarning);
  const warnText = $derived(`System volume is over your limit: ${volPct}% (limit ${s.volumeWarnPercent}%). The sound is cut.`);
  const effectPage = $derived(page === "tweak" || part === "spatial");
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
{#if part === "sound"}<Sound />{:else}
<header class="panel hd"><div class="set-hd" class:wide={page === "tweak"}>
  <PageTitle />
  {#if effectPage && volPct !== null}<div class="r"><span class="warn" role="alert" aria-label={warnText} use:tip={warnText}><Icon name="alert-triangle" size={18} /></span></div>{/if}
</div></header>
{#if page === "tweak" && !nav.standalone}<AbStrip always={tab === "ear"} />{/if}
{#if tab === "peq"}
  <Peq />
{:else}
  <section class="panel body">
    <Scroll memo={"eq:" + (tab ?? page + ":" + part)} later><div class="set-col" class:wide={page === "tweak"}>
      {#if part === "spatial"}<Spatial />
      {:else if part === "gear"}<Loudness />
      {:else if part === "magic"}
        <section use:reveal class="set-sec"><div class="set-card"><ListeningOn /></div></section>
        <section use:reveal class="set-sec"><MagicFinder /></section>
      {:else if part === "visualiser"}
        {#if there}<VisPicker />{:else}<section use:reveal class="set-sec"><NeedsPlayer at="visualiser" /></section>{/if}
      {:else if part === "export"}<section use:reveal class="set-sec"><ExportReset /></section>
      {:else if part === "lab"}
        <section use:reveal class="set-sec"><p class="sec-sub">Experimental.</p>{#if there}<LoudnessLab />{:else}<NeedsPlayer at="lab" />{/if}</section>
      {:else if part === "advanced"}<Advanced />
      {:else if part === "output"}<Output />
      {:else if part === "about"}
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Dreepy</h3></div><div class="set-card">
          <div class="lab set-row"><div class="t">Guide</div><a class="btn" href="/docs">Open guide</a></div>
        </div></section>
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">What works where</h3></div>{#if mobile}<p class="sec-sub">Browser and Whole computer need a computer.</p>{/if}<div class="set-card pad"><EffectsTable on={currentPlace()} /></div></section>
      {:else if tab === "preview"}
        <section class="set-sec"><div class="set-card"><ListeningOn /></div></section>
        <section use:reveal class="set-sec"><div class="set-card"><div class="set-row amount"><b>Amount</b><div><Range label="Boost amount" value={boostAmountOf(s)} max={MAX_BOOST_AMOUNT} step={0.05} text={amountWord(boostAmountOf(s))} disabled={loud.direct} oninput={(v) => (s.boostAmount = v)} /></div><output>{amountWord(boostAmountOf(s))}</output><Switch label="Volume boost" checked={s.volumeEqEnabled} disabled={loud.direct} onchange={(v) => (s.volumeEqEnabled = v)} /></div></div></section>
        <section use:reveal class="set-sec"><Preview onsetup={toRange} /></section>
        <details><summary><Icon name="chevron-right" size={16} />Fine-tune</summary>
          <div class="fine">
            <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Bands</h3></div><Groups /></section>
          </div></details>
        {#if !nav.standalone && s.earResults.length}<EarHistory />{/if}
      {:else if nav.standalone}
        <section use:reveal class="set-sec"><NeedsPlayer at="ear" /></section>
      {:else}
        <section use:reveal class="set-sec"><div class="way"><Seg label="Way" value={nav.ui.earWay} options={[{ id: "plot", label: "Plot" }, { id: "compare", label: "Compare" }]} onpick={(v) => (nav.ui.earWay = v)} /></div>{#if nav.ui.earWay === "compare"}<EarCompare />{:else}<SetByEar />{/if}</section>
      {/if}
    </div></Scroll>
  </section>
{/if}
{/if}
<style>
  a.btn { text-decoration: none; }
  .hd { flex: none; }
  .way { width: 180px; margin-bottom: 12px; }
  .r { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .warn { display: flex; flex: none; color: var(--error); }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  details > summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 14px; font-weight: 500; line-height: 20px; cursor: pointer; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary > :global(.icon) { color: var(--text2); transition: transform .15s; }
  details[open] > summary > :global(.icon) { transform: rotate(90deg); }
  summary:hover { background: var(--row-hover); }
  .fine { display: flex; flex-direction: column; gap: 32px; margin-top: 24px; }
  .amount { display: flex; align-items: center; gap: 16px; }
  .amount > div { flex: 1; min-width: 60px; }
  .amount output { min-width: 3.5em; text-align: right; font-weight: 600; }
  .amount b { font-weight: 500; }
</style>
