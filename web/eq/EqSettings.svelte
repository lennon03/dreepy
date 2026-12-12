<script lang="ts">
  // The equalizer: a home page with a link to each page, and two pages: Main settings, and Tweaking with its tabs.
  import { tick } from "svelte";
  import { DEFAULT_FIXED, DEFAULT_GROUPS } from "../../shared/defaults";
  import { app } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Home from "./Home.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import BoostChart from "./BoostChart.svelte";
  import Gear from "./Gear.svelte";
  import Graph from "./Graph.svelte";
  import Groups from "./Groups.svelte";
  import HearingRange from "./HearingRange.svelte";
  import LiveMath from "./LiveMath.svelte";
  import Peq from "./Peq.svelte";
  import Preview from "./Preview.svelte";
  import SetByEar from "./SetByEar.svelte";
  import { FIXED, fmt, groupColor } from "./util";

  // The Graph tab is stale: PEQ replaced it. Kept in the code; set this to true to show it again.
  const SHOW_STALE_GRAPH: boolean = false;
  const tabs = [
    { id: "peq", label: "EQ", sub: "The bands of your profile, with the frequency response." },
    { id: "groups", label: "Profiles", sub: "Your EQ profiles: volume groups and fixed filters." },
    { id: "ear", label: "Set by ear", sub: "Tune the boost by ear at two volumes." },
    { id: "preview", label: "Preview", sub: "Your IEM with the EQ against the target, at any level. Nothing here changes the sound." },
    { id: "volume", label: "By volume", sub: "How much each group adds as the level drops below flat." },
    ...(SHOW_STALE_GRAPH ? [{ id: "graph", label: "Graph", sub: "Click the curve to add a band, drag to move, scroll to change Q. Right click deletes." }] : []),
  ] as const;
  const mainSecs = [
    { title: "Gear", sub: "Used to estimate the level at your ear." },
    { title: "My range", sub: "Your volume markers. The loudest one caps the volume." },
    { title: "Live math", sub: "Live from the same function the audio uses." },
  ];
  type Tab = (typeof tabs)[number]["id"];
  let page = $state<"home" | "main" | "tweak">("home");
  let tab = $state<Tab>("peq"); // remembered while the equalizer is open
  const cur = $derived(tabs.find((t) => t.id === tab));
  let rangeEl = $state<HTMLElement>();
  async function toRange() {
    page = "main";
    await tick();
    rangeEl?.scrollIntoView({ block: "start" });
  }
  let set = $state("fixed");
  const s = $derived(app.settings);
  const target = $derived(set === "fixed" || s.groups.some((g) => g.id === set) ? set : "fixed");

  const vol = $derived(app.windowsVolume);
  const volPct = $derived(vol.available && !vol.muted && Math.round(vol.scalar * 100) >= s.volumeWarnPercent ? Math.round(vol.scalar * 100) : null);
  const warnText = $derived(`System volume is too high: ${volPct}% (warning at ${s.volumeWarnPercent}%)`);

  let armed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reset() {
    clearTimeout(timer);
    if (!armed) { armed = true; timer = setTimeout(() => (armed = false), 3000); return; }
    armed = false;
    s.groups = structuredClone(DEFAULT_GROUPS);
    s.fixedFilters = structuredClone(DEFAULT_FIXED);
  }
</script>
<svelte:window onkeydown={(e) => {
  if (e.key !== "Escape" || e.defaultPrevented || nav.searchOpen || nav.addTo || nav.menu || nav.confirm) return;
  if ((e.target as HTMLElement).closest("input, select, textarea")) return;
  if (page === "home") nav.settings = null;
  else page = "home";
}} />
<header class="panel hd">
  <div class="pill">
    <button class="home" onclick={() => (nav.settings = null)}><Icon name="arrow-back-up" size={16} />Back to home</button>
    {#if page !== "home"}<button class="home" onclick={() => (page = "home")}>&lsaquo; Equalizer</button>{/if}
  </div>
  <h2>{page === "main" ? "Main settings" : page === "tweak" ? "Tweaking" : "Equalizer"}</h2>
  {#if page === "tweak"}<Seg label="Tweaking" value={tab} options={tabs.map((t) => ({ id: t.id, label: t.label }))} onpick={(v) => (tab = v)} />{/if}
  <div class="r">
    {#if volPct !== null}<span class="warn" role="alert" aria-label={warnText} use:tip={warnText}><Icon name="alert-triangle" size={18} /></span>{/if}
    <span class="now">{app.live.belowFlatDb > 0 ? `${fmt(app.live.belowFlatDb, 1)} dB below flat` : "At or above flat"}</span>
    <button class="btn" class:primary={s.eqEnabled} aria-pressed={s.eqEnabled} onclick={() => (s.eqEnabled = !s.eqEnabled)} use:tip={s.eqEnabled ? "Disable equalizer" : "Enable equalizer"}><Icon name="power" size={14} /></button>
    <button class="btn" class:danger={armed} onclick={reset} use:tip={"Default bands and groups for this profile"}>{armed ? "Click to confirm reset" : "Reset"}</button>
  </div>
</header>
{#if page === "tweak" && tab === "peq"}
  <Peq />
{:else}
  <section class="panel body">
    {#if page === "tweak" && cur}
      <div class="sub">
        <span class="sec-sub">{cur.sub}</span>
        {#if tab === "graph"}
          <span class="add">Click adds to</span>
          <div class="sets"><Seg label="Click adds to" value={target} options={[{ id: "fixed", label: "Fixed", color: FIXED }, ...s.groups.map((g, i) => ({ id: g.id, label: g.name, color: groupColor(i) }))]} onpick={(v) => (set = v)} /></div>
        {/if}
      </div>
      <div class="line"></div>
    {/if}
    {#if page === "tweak" && tab === "graph"}
      <Graph {target} />
    {:else}
      <Scroll memo={"eq:" + (page === "tweak" ? tab : page)}><div class="pad">
        {#if page === "home"}<Home onopen={(p) => (page = p)} />
        {:else if page === "main"}
          <section class="msec"><h3 class="sec-title">{mainSecs[0].title}</h3><p class="sec-sub">{mainSecs[0].sub}</p><Gear /></section>
          <section class="msec" bind:this={rangeEl}><h3 class="sec-title">{mainSecs[1].title}</h3><p class="sec-sub">{mainSecs[1].sub}</p><HearingRange /></section>
          <section class="msec"><h3 class="sec-title">{mainSecs[2].title}</h3><p class="sec-sub">{mainSecs[2].sub}</p><LiveMath /></section>
        {:else if tab === "preview"}<Preview onsetup={toRange} />{:else if tab === "volume"}<BoostChart />{:else if tab === "groups"}<Groups onpeq={() => (tab = "peq")} />{:else}<SetByEar />{/if}
      </div></Scroll>
    {/if}
  </section>
{/if}
<style>
  .hd { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 10px; }
  .pill { display: flex; align-items: center; gap: 6px; padding: 3px; border: 1px solid var(--elev-border); border-radius: 999px; background: var(--bg2); }
  .home { display: flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; font-size: 14px; font-weight: 600; white-space: nowrap; }
  .home:hover { background: var(--nav-hover); }
  h2 { margin: 0; font-size: 16px; }
  .r { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .warn { display: flex; flex: none; color: var(--error); }
  .now { font-size: 12px; color: var(--text2); white-space: nowrap; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .sub { flex: none; display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 16px; }
  .sub .sec-sub { flex: 1; min-width: 0; margin: 0; }
  .add { font-size: 14px; white-space: nowrap; }
  .sets { min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .sets > :global(.seg) { width: max-content; }
  .line { flex: none; height: 1px; background: var(--border); }
  .msec { padding-top: 20px; margin-top: 20px; border-top: 1px solid var(--border); }
  .msec:first-child { padding-top: 0; margin-top: 0; border-top: 0; }
  .msec h3 { margin: 0; }
  .msec p { margin: 2px 0 12px; }
  .pad { max-width: 1100px; margin: 0 auto; padding: 16px; user-select: text; }
</style>
