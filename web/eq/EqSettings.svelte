<script lang="ts">
  // The settings pages except the library, inside one frame: the header (page name, level, the switch for all effects) and the page the nav picked.
  // "main": Sound, Where it works, Headphones & volume, Spatial & convolution, Advanced, About. "tweak": Volume boost, Equalizer, Set by ear.
  import { tick } from "svelte";
  import { MAX_BOOST_AMOUNT, boostAmountOf } from "../../shared/math";
  import { hasPlayer } from "../../shared/mode";
  import { app } from "../core";
  import { host } from "../core/host";
  import { install, installApp } from "../core/install.svelte";
  import { currentPlace } from "../core/mode.svelte";
  import { reveal } from "../motion";
  import { SIDEBAR_VIS, nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { tour } from "../tour/tour.svelte";
  import Range from "../ui/Range.svelte";
  import AbStrip from "./AbStrip.svelte";
  import EarHistory from "./EarHistory.svelte";
  import ExportReset from "./ExportReset.svelte";
  import GainCard from "./GainCard.svelte";
  import { features } from "../core/platform";
  import Gear from "./Gear.svelte";
  import Groups from "./Groups.svelte";
  import LiveMath from "./LiveMath.svelte";
  import LoudnessLab from "./LoudnessLab.svelte";
  import MagicFinder from "./MagicFinder.svelte";
  import Markers from "./Markers.svelte";
  import NeedsPlayer from "./NeedsPlayer.svelte";
  import { eqName, mac } from "./globalText";
  import Output from "./Output.svelte";
  import PageTitle from "./PageTitle.svelte";
  import Peq from "./Peq.svelte";
  import Places from "./Places.svelte";
  import Preview from "./Preview.svelte";
  import EarCompare from "./EarCompare.svelte";
  import SetByEar from "./SetByEar.svelte";
  import Sound from "./Sound.svelte";
  import Spatial from "./Spatial.svelte";
  import { amountWord, fmtLevel, toPercent } from "./util";

  let { page }: { page: "main" | "tweak" } = $props();
  const part = $derived(page === "tweak" ? null : nav.main.page);
  const tab = $derived(page === "tweak" ? nav.eq.tab : null);
  const s = $derived(app.settings);
  const there = $derived(hasPlayer(currentPlace()));
  let rangeEl = $state<HTMLElement>();
  // "Set markers" in the preview opens Headphones & volume and leaves a flag: this page takes it once it shows
  $effect(() => {
    if (page !== "main" || !nav.toRange) return;
    nav.toRange = false;
    nav.main.page = "gear";
    void tick().then(() => rangeEl?.scrollIntoView({ block: "start" }));
  });
  function toRange() { nav.toRange = true; nav.openTab("main"); }

  const volPct = $derived(app.overWarning);
  const warnText = $derived(`Your ${features.volumeName} is over your limit: ${volPct}% (limit ${s.volumeWarnPercent}%). The sound is cut.`);
  const effectPage = $derived(page === "tweak" || part === "sound" || part === "spatial" || part === "gear");
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<header class="panel hd"><div class="set-hd" class:wide={page === "tweak"}>
  <PageTitle />
  {#if effectPage}<div class="r">
    {#if volPct !== null}<span class="warn" role="alert" aria-label={warnText} use:tip={warnText}><Icon name="alert-triangle" size={18} /></span>{/if}
    <span class="now" use:tip={"How loud it is now, from your quietest marker (0%) to full (100%)" + (Math.round(toPercent(app.live.levelDb)) > 100 ? ". Above 100% nothing is boosted." : "")}>Level {fmtLevel(app.live.levelDb)}</span>
    <span class="eqon">All effects<Switch label="All effects" checked={s.eqEnabled} onchange={(v) => (s.eqEnabled = v)} /></span>
  </div>{/if}
</div></header>
{#if page === "tweak" && !nav.standalone}<AbStrip always={tab === "ear"} />{/if}
{#if tab === "peq"}
  <Peq />
{:else}
  <section class="panel body">
    <Scroll memo={"eq:" + (tab ?? page + ":" + part)}><div class="set-col" class:wide={page === "tweak"}>
      {#if part === "sound"}<Sound />
      {:else if part === "where"}<Places />
      {:else if part === "spatial"}<Spatial />
      {:else if part === "gear"}
        <section use:reveal class="set-sec" data-tour="gain-card"><div class="set-sec-hd"><h3 class="sec-title">Volume</h3></div><GainCard />{#if host.volumeSettings}<host.volumeSettings />{/if}</section>
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Headphones</h3></div><Gear /></section>
        <section use:reveal class="set-sec" bind:this={rangeEl}><div class="set-sec-hd"><h3 class="sec-title">Volume markers</h3></div><p class="sec-sub">Quiet, normal and loud, as you hear them.</p><Markers /></section>
      {:else if part === "advanced"}
        {#if !mac && !host.app}<div class="which"><Seg label="Advanced" value={nav.main.advanced} options={[{ id: "general", label: "General" }, { id: "output", label: eqName() }]} onpick={(v) => (nav.main.advanced = v)} /></div>{/if}
        {#if nav.main.advanced === "output" && !mac && !host.app}<Output />{:else}
        {#if there && !host.app}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Sidebar</h3></div><div class="set-card"><div class="lab set-row"><div class="t">Visualiser</div>
          <select class="input" aria-label="Sidebar visualiser" bind:value={nav.ui.sidebarVis}><button><selectedcontent></selectedcontent></button>{#each SIDEBAR_VIS as [id, label]}<option value={id}>{label}</option>{/each}</select></div></div></section>{/if}
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Loudness lab (experimental)</h3></div>{#if there}<LoudnessLab />{:else}<NeedsPlayer at="advanced" />{/if}</section>
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Export and reset</h3></div><ExportReset /></section>
        <details><summary><Icon name="chevron-right" size={16} />Live math</summary><div class="fine"><LiveMath /></div></details>
        {/if}
      {:else if part === "about"}
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Dreepy</h3></div><div class="set-card">
          {#if host.onboarding}<div class="lab set-row"><div class="t">Setup</div><a class="btn" href="/start">Open setup</a></div>{/if}
          {#if host.onboarding && !nav.standalone}<div class="lab set-row"><div class="t">Player tour</div><button class="btn" onclick={() => tour.start()}>Start</button></div>{/if}
          {#if install.show}<div class="lab set-row"><div class="t">Install Dreepy</div><button class="btn primary" onclick={installApp}>Install</button></div>{/if}
          <div class="lab set-row"><div class="t">Guide</div><a class="btn" href="/docs">Open guide</a></div>
        </div></section>
      {:else if tab === "preview"}
        <section use:reveal class="set-sec"><div class="set-card"><div class="set-row amount"><b>Amount</b><div><Range label="Boost amount" value={boostAmountOf(s)} max={MAX_BOOST_AMOUNT} step={0.05} text={amountWord(boostAmountOf(s))} oninput={(v) => (s.boostAmount = v)} /></div><output>{amountWord(boostAmountOf(s))}</output><Switch label="Volume boost" checked={s.volumeEqEnabled} onchange={(v) => (s.volumeEqEnabled = v)} /></div></div></section>
        <section use:reveal class="set-sec"><Preview onsetup={toRange} /></section>
        <details><summary><Icon name="chevron-right" size={16} />Fine-tune</summary>
          <div class="fine">
            <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Bands</h3></div><Groups /></section>
            <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Automatic fit</h3></div><MagicFinder /></section>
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
<style>
  a.btn { text-decoration: none; }
  .hd { flex: none; }
  .way { width: 180px; margin-bottom: 12px; }
  .r { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .warn { display: flex; flex: none; color: var(--error); }
  .now { font-size: var(--fs-readout); font-weight: var(--fw-readout); line-height: 24px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .eqon { display: flex; align-items: center; gap: 8px; margin-left: 8px; font-size: 14px; font-weight: 500; white-space: nowrap; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  details > summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 14px; font-weight: 500; line-height: 20px; cursor: pointer; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary > :global(.icon) { color: var(--text2); transition: transform .15s; }
  details[open] > summary > :global(.icon) { transform: rotate(90deg); }
  summary:hover { background: var(--row-hover); }
  .which { width: 340px; max-width: 100%; }
  .fine { display: flex; flex-direction: column; gap: 32px; margin-top: 24px; }
  .amount { display: flex; align-items: center; gap: 16px; }
  .amount > div { flex: 1; min-width: 60px; }
  .amount output { min-width: 3.5em; text-align: right; font-weight: 600; }
  .amount b { font-weight: 500; }
</style>
