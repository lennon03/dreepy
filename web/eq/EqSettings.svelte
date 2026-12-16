<script lang="ts">
  // Two settings pages: Main settings (its parts Gear & volume, Advanced, About) and the Equalizer (Volume boost,
  // EQ bands, Set by ear). The settings nav picks the part or tab; the player bar has a button for each page.
  import { tick } from "svelte";
  import { percentRange, volumeCapDb } from "../../shared/math";
  import { app } from "../core";
  import { SIDEBAR_VIS, nav, type EqTab } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { features } from "../core/platform";
  import { tour } from "../tour/tour.svelte";
  import Gear from "./Gear.svelte";
  import GainCard from "./GainCard.svelte";
  import Graph from "./Graph.svelte";
  import Groups from "./Groups.svelte";
  import EarHistory from "./EarHistory.svelte";
  import ExportReset from "./ExportReset.svelte";
  import FixedCard from "./FixedCard.svelte";
  import Markers from "./Markers.svelte";
  import LiveMath from "./LiveMath.svelte";
  import MagicFinder from "./MagicFinder.svelte";
  import Peq from "./Peq.svelte";
  import Preamp from "./Preamp.svelte";
  import Preview from "./Preview.svelte";
  import SetByEar from "./SetByEar.svelte";
  import AbStrip from "./AbStrip.svelte";
  import Updates from "./Updates.svelte";
  import Extension from "./Extension.svelte";
  import GlobalSound from "./GlobalSound.svelte";
  import { install, installApp } from "../core/install.svelte";
  import Brir from "./Brir.svelte";
  import LoudnessLab from "./LoudnessLab.svelte";
  import PageTitle from "./PageTitle.svelte";
  import { variants } from "../dev/variants.svelte";
  import { reveal } from "../motion";
  import { FIXED, fmt, fmtLevel, groupColor } from "./util";

  // The Graph tab is stale: PEQ replaced it. Kept in the code; set this to true to show it again.
  const SHOW_STALE_GRAPH: boolean = false;
  const tabs: readonly { id: EqTab; label: string; sub?: string }[] = [
    { id: "preview", label: "Preview" },
    { id: "peq", label: "EQ", sub: "The bands of your profile, with the frequency response." },
    { id: "ear", label: "Set by ear", sub: "Tune the boost by ear at the volumes of your markers." },
    ...(SHOW_STALE_GRAPH ? [{ id: "graph" as const, label: "Graph", sub: "Click the curve to add a band, drag to move, scroll to change Q. Right click deletes." }] : []),
  ];
  let { page }: { page: "main" | "tweak" } = $props();
  const mainSecs = [
    { title: "Gear", sub: "" },
    { title: "Volume markers", sub: "Levels at your ear you name yourself. The loudest one caps the volume." },
    { title: "Live math", sub: "" },
  ];
  const cur = $derived(tabs.find((t) => t.id === nav.eq.tab));
  // G0: the settings nav picks the Equalizer tab and the part of Main settings (Gear & volume, Advanced, About)
  const part = $derived(page === "tweak" ? null : nav.main.page);
  const has = (p: string) => part === p;
  let rangeEl = $state<HTMLElement>();
  // "Set markers" in the preview opens Main settings and leaves a flag: this page takes it once it shows
  $effect(() => {
    if (page !== "main" || !nav.toRange) return;
    nav.toRange = false;
    nav.main.page = "gear"; // the markers are in Gear & volume
    void tick().then(() => rangeEl?.scrollIntoView({ block: "start" }));
  });
  function toRange() { nav.toRange = true; nav.openTab("main"); }
  let set = $state("fixed");
  const s = $derived(app.settings);
  const percent = $derived(percentRange(s.markers) !== null); // % needs two markers at different levels
  const target = $derived(set === "fixed" || s.groups.some((g) => g.id === set) ? set : "fixed");

  const volPct = $derived(app.overWarning);
  const warnText = $derived(`System volume is too high: ${volPct}% (warning at ${s.volumeWarnPercent}%). The sound is cut.`);
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<header class="panel hd"><div class="set-hd" class:wide={page === "tweak"}>
  <PageTitle />
  {#if part !== "advanced" && part !== "about" && part !== "extension" && part !== "global"}<div class="r">
    {#if volPct !== null}<span class="warn" role="alert" aria-label={warnText} use:tip={warnText}><Icon name="alert-triangle" size={18} /></span>{/if}
    <span class="now" use:tip={percent && s.levelUnit === "percent" ? "Level now, from the quietest marker to the loudest" : "Level now / volume cap (the system volume warning)"}>{percent && s.levelUnit === "percent" ? fmtLevel(app.live.levelDb) : `${fmt(app.live.levelDb, 1)} / ${fmt(volumeCapDb(s), 1)} dB`}</span>
    {#if percent}<div class="unit"><Seg label="Show levels as" value={s.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (s.levelUnit = v)} /></div>{/if}
    <span class="eqon">Equalizer<Switch label="Equalizer on" checked={s.eqEnabled} onchange={(v) => (s.eqEnabled = v)} /></span>
  </div>{/if}
</div></header>
{#if page === "tweak"}<AbStrip />{/if}
{#if page === "tweak" && app.globalNeutral}<p class="sec-sub gnote" role="status">All system sound is on: your EQ and gain are applied to all sound, so this player does not apply them again. Your settings are kept.</p>{/if}
{#if page === "tweak" && nav.eq.tab === "peq"}
  <Peq />
{:else if page === "tweak" && nav.eq.tab === "graph"}
  <section class="panel body">
    <div class="sub">
      <span class="sec-sub">{cur?.sub}</span>
      <span class="add">Click adds to</span>
      <div class="sets"><Seg label="Click adds to" value={target} options={[{ id: "fixed", label: "Fixed", color: FIXED }, ...s.groups.map((g, i) => ({ id: g.id, label: g.name, color: groupColor(i) }))]} onpick={(v) => (set = v)} /></div>
    </div>
    <div class="line"></div>
    <Graph {target} />
  </section>
{:else}
  <section class="panel body">
    <Scroll memo={"eq:" + (page === "tweak" ? nav.eq.tab : page + ":" + part)}><div class="set-col" class:wide={page === "tweak"}>
      {#if page === "main"}
        {#if has("gear")}
          {#if install.show}<section use:reveal class="set-sec"><div class="set-card"><div class="lab set-row"><div class="t">Install Dreepy<small>Get it as an app: its own window and taskbar icon, and it opens offline.</small></div><button class="btn primary" onclick={installApp}>Install</button></div></div></section>{/if}
          {#if features.gainModes}<section use:reveal class="set-sec" data-tour="gain-card"><div class="set-sec-hd"><h3 class="sec-title">Gain</h3></div><GainCard /></section>{/if}
          <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">{mainSecs[0].title}</h3></div><Gear /></section>
          <section use:reveal class="set-sec" bind:this={rangeEl}><div class="set-sec-hd"><h3 class="sec-title">{mainSecs[1].title}</h3></div><p class="sec-sub">{mainSecs[1].sub}</p><Markers /></section>
          {#if !features.gainModes}<section use:reveal class="set-sec"><Preamp /></section>{/if}
        {/if}
        {#if has("global")}<GlobalSound />{/if}
        {#if has("extension")}<Extension />{/if}
        {#if has("advanced")}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Sidebar</h3></div><div class="set-card"><div class="lab set-row"><div class="t">Visualiser<small>What moves at the bottom of the sidebar: the gain each group applies now, or a look that follows the music.</small></div>
          <select class="input" aria-label="Sidebar visualiser" bind:value={nav.ui.sidebarVis}>{#each SIDEBAR_VIS as [id, label]}<option value={id}>{label}</option>{/each}</select></div></div></section>{/if}
        {#if has("advanced")}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">{mainSecs[2].title}</h3></div><LiveMath /></section>{/if}
        {#if has("about") && features.updates}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Updates</h3></div><Updates /></section>{/if}
        {#if has("about")}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Tour</h3></div><div class="set-card"><div class="set-row"><div class="lab" style="flex: 1"><div class="t">Show the tour again<small>A short walk through the app, as on the first start.</small></div><button class="btn" onclick={() => tour.start()}>Start</button></div></div></div></section>{/if}
        {#if has("about")}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Design switches</h3></div><div class="set-card"><div class="set-row"><div class="lab" style="flex: 1"><div class="t">A/B picker<small>Try the options of the UI review. Shortcut: Ctrl+Shift+V.</small></div><button class="btn" onclick={() => (variants.open = true)}>Open</button></div></div></div></section>{/if}
        {#if has("advanced")}<section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Experimental: loudness lab</h3></div><LoudnessLab /></section>{/if}
        {#if has("advanced")}<section use:reveal class="set-sec"><ExportReset /></section>{/if}
      {:else if nav.eq.tab === "preview"}
        <section use:reveal class="set-sec"><Preview onsetup={toRange} /></section>
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Profile</h3></div><Groups /></section>
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Magic value finder</h3></div><p class="sec-sub">Keeps the bass and treble you hear at X dB the same when you turn down, instead of setting the groups by hand.</p><MagicFinder /></section>
        <EarHistory />
        <FixedCard onpeq={() => (nav.eq.tab = "peq")} />
        <section use:reveal class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Stereo convolution</h3></div><Brir /></section>
      {:else}
        <section use:reveal class="set-sec">{#if cur?.sub}<p class="sec-sub">{cur.sub}</p>{/if}<SetByEar /></section>
      {/if}
    </div></Scroll>
  </section>
{/if}
<style>
  .hd { flex: none; }
  .gnote { flex: none; margin: 0; padding: 6px 16px; }
  .r { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .warn { display: flex; flex: none; color: var(--error); }
  .now { font-size: var(--fs-readout); font-weight: var(--fw-readout); line-height: 24px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .unit { width: 120px; }
  .eqon { display: flex; align-items: center; gap: 8px; margin-left: 8px; font-size: 14px; font-weight: 500; white-space: nowrap; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .sub { flex: none; display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 16px; }
  .sub .sec-sub { flex: 1; min-width: 0; margin: 0; }
  .add { font-size: 14px; white-space: nowrap; }
  .sets { min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .sets > :global(.seg) { width: max-content; }
  .line { flex: none; height: 1px; background: var(--line); }
</style>
