<script lang="ts">
  // The equalizer page: a header with Back to home, then one tab at a time.
  import { DEFAULT_FIXED, PRESETS } from "../../shared/defaults";
  import { app } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import Seg from "../player/ui/Seg.svelte";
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
  const allTabs = [
    { id: "peq", label: "PEQ", sub: "" },
    { id: "graph", label: "Graph", sub: "Click the curve to add a band, drag to move, scroll to change Q. Right click deletes." },
    { id: "preview", label: "Preview", sub: "Your IEM with the EQ against the target, at any level. Nothing here changes the sound." },
    { id: "volume", label: "By volume", sub: "How much each group adds as the level drops below flat." },
    { id: "groups", label: "Presets", sub: "The volume presets, their groups, and the fixed filters." },
    { id: "gear", label: "Gear", sub: "Used to estimate the level at your ear." },
    { id: "math", label: "Live math", sub: "Live from the same function the audio uses." },
    { id: "range", label: "My range", sub: "Your quietest and loudest volume, so levels can be shown as a percentage." },
    { id: "ear", label: "Set by ear", sub: "Tune the boost by ear at two volumes." },
  ] as const;
  const tabs = allTabs.filter((t) => SHOW_STALE_GRAPH || t.id !== "graph");
  type Tab = (typeof allTabs)[number]["id"];
  let tab = $state<Tab>("peq");
  let set = $state("fixed");
  const s = $derived(app.settings);
  const target = $derived(set === "fixed" || s.groups.some((g) => g.id === set) ? set : "fixed");

  let armed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reset() {
    clearTimeout(timer);
    if (!armed) { armed = true; timer = setTimeout(() => (armed = false), 3000); return; }
    armed = false;
    s.preset = "airpods-pro-3";
    s.groups = structuredClone(PRESETS["airpods-pro-3"].groups);
    s.fixedFilters = structuredClone(DEFAULT_FIXED);
  }
</script>
<svelte:window onkeydown={(e) => {
  if (e.key !== "Escape" || e.defaultPrevented || nav.searchOpen || nav.addTo || nav.menu || nav.confirm) return;
  if (!(e.target as HTMLElement).closest("input, select, textarea")) nav.settings = null;
}} />
<header class="panel hd">
  <div class="pill">
    <select class="input" aria-label="IEM" value={s.gear.iemCurveId} onchange={(e) => (s.gear.iemCurveId = e.currentTarget.value)}>
      {#each app.curves.filter((c) => c.kind === "iem") as c}<option value={c.id}>{c.name}</option>{/each}
    </select>
    <button class="home" onclick={() => (nav.settings = null)}><Icon name="arrow-back-up" size={16} />Back to home</button>
  </div>
  <div class="tabs"><Seg label="Equalizer pages" value={tab} options={[...tabs]} onpick={(v) => (tab = v)} /></div>
  <div class="r">
    <span class="now">{app.live.belowFlatDb > 0 ? `${fmt(app.live.belowFlatDb, 1)} dB below flat` : "At or above flat"}</span>
    <button class="btn" class:primary={s.eqEnabled} aria-pressed={s.eqEnabled} onclick={() => (s.eqEnabled = !s.eqEnabled)} use:tip={s.eqEnabled ? "Disable equalizer" : "Enable equalizer"}><Icon name="power" size={14} /></button>
    <button class="btn" class:danger={armed} onclick={reset} use:tip={"Default bands and groups"}>{armed ? "Click to confirm reset" : "Reset"}</button>
  </div>
</header>
{#if tab === "peq"}
  <Peq />
{:else}
  <section class="panel body">
    <div class="sub">
      <span class="sec-sub">{tabs.find((t) => t.id === tab)?.sub}</span>
      {#if tab === "graph"}
        <span class="add">Click adds to</span>
        <div class="sets"><Seg label="Click adds to" value={target} options={[{ id: "fixed", label: "Fixed", color: FIXED }, ...s.groups.map((g, i) => ({ id: g.id, label: g.name, color: groupColor(i) }))]} onpick={(v) => (set = v)} /></div>
      {/if}
    </div>
    <div class="line"></div>
    {#if tab === "graph"}
      <Graph {target} />
    {:else}
      <Scroll memo={"eq:" + tab}><div class="pad">
        {#if tab === "preview"}<Preview onsetup={() => (tab = "range")} />{:else if tab === "volume"}<BoostChart />{:else if tab === "groups"}<Groups />
        {:else if tab === "gear"}<Gear />{:else if tab === "math"}<LiveMath />{:else if tab === "range"}<HearingRange />{:else}<SetByEar />{/if}
      </div></Scroll>
    {/if}
  </section>
{/if}
<style>
  .hd { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 10px; }
  .pill { display: flex; align-items: center; gap: 6px; padding: 3px; border: 1px solid var(--elev-border); border-radius: 999px; background: var(--bg2); }
  .pill select { max-width: 190px; border-radius: 999px; }
  .home { display: flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; font-size: 14px; font-weight: 600; white-space: nowrap; }
  .home:hover { background: var(--nav-hover); }
  .tabs { min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .tabs > :global(.seg) { width: max-content; }
  .r { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .now { font-size: 12px; color: var(--text2); white-space: nowrap; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .sub { flex: none; display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 16px; }
  .sub .sec-sub { flex: 1; min-width: 0; margin: 0; }
  .add { font-size: 14px; white-space: nowrap; }
  .sets { min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .sets > :global(.seg) { width: max-content; }
  .line { flex: none; height: 1px; background: var(--border); }
  .pad { max-width: 1100px; margin: 0 auto; padding: 16px; user-select: text; }
</style>
