<script lang="ts">
  // settings/equalizer.rs: header, then the graph. The parts Hummingbird does not have are tabs in the same style.
  import { DEFAULT_FIXED, PRESETS } from "../../shared/defaults";
  import { app } from "../core";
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

  const tabs = [
    { id: "graph", label: "Graph", sub: "Click the curve to add a band, drag to move, scroll to change Q. Right click deletes." },
    { id: "peq", label: "PEQ", sub: "The same bands as Graph, edited as columns." },
    { id: "preview", label: "Preview", sub: "Your IEM with the EQ against the target, at any level. Nothing here changes the sound." },
    { id: "volume", label: "By volume", sub: "How much each group adds as the level drops below flat." },
    { id: "groups", label: "Presets", sub: "The volume presets, their groups, and the fixed filters." },
    { id: "gear", label: "Gear", sub: "Used to estimate the level at your ear." },
    { id: "math", label: "Live math", sub: "Live from the same function the audio uses." },
    { id: "range", label: "My range", sub: "Your quietest and loudest volume, so levels can be shown as a percentage." },
    { id: "ear", label: "Set by ear", sub: "Tune the boost by ear at two volumes." },
  ] as const;
  type Tab = (typeof tabs)[number]["id"];
  let tab = $state<Tab>("graph");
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
<div class="hd">
  <div class="l1">
    <span class="sec-title">Equalizer</span>
    <div class="r">
      {#if tab === "graph"}
        <span class="add">Click adds to</span>
        <div class="sets"><Seg label="Click adds to" value={target} options={[{ id: "fixed", label: "Fixed", color: FIXED }, ...s.groups.map((g, i) => ({ id: g.id, label: g.name, color: groupColor(i) }))]} onpick={(v) => (set = v)} /></div>
      {/if}
      <button class="btn" class:primary={s.eqEnabled} aria-pressed={s.eqEnabled} onclick={() => (s.eqEnabled = !s.eqEnabled)} use:tip={s.eqEnabled ? "Disable equalizer" : "Enable equalizer"}><Icon name="power" size={14} /></button>
      <button class="btn" class:danger={armed} onclick={reset} use:tip={"Default bands and groups"}>{armed ? "Click to confirm reset" : "Reset"}</button>
    </div>
  </div>
  <div class="sec-sub">{tabs.find((t) => t.id === tab)?.sub}</div>
  <div class="l2">
    <Seg label="Equalizer pages" value={tab} options={[...tabs]} onpick={(v) => (tab = v)} />
    <span>{app.live.belowFlatDb > 0 ? `Now ${fmt(app.live.belowFlatDb, 1)} dB below flat` : "Now at or above flat"}</span>
  </div>
</div>
{#if tab === "graph"}
  <div class="line"></div>
  <Graph {target} />
{:else}
  <div class="line"></div>
  <Scroll memo={"eq:" + tab}><div class="pad">
    {#if tab === "peq"}<Peq />{:else if tab === "preview"}<Preview onsetup={() => (tab = "range")} />{:else if tab === "volume"}<BoostChart />{:else if tab === "groups"}<Groups />
    {:else if tab === "gear"}<Gear />{:else if tab === "math"}<LiveMath />{:else if tab === "range"}<HearingRange />{:else}<SetByEar />{/if}
  </div></Scroll>
{/if}
<style>
  .hd { flex: none; padding: 16px 16px 10px; }
  .l1 { display: flex; align-items: center; min-height: 30px; gap: 12px; }
  .r { margin-left: auto; min-width: 0; display: flex; align-items: center; gap: 8px; }
  .add { font-size: 14px; white-space: nowrap; }
  .sets { min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .sets > :global(.seg) { width: max-content; }
  .sec-sub { margin-top: 4px; }
  .l2 { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; }
  .l2 span { font-size: 12px; color: var(--text2); white-space: nowrap; }
  @media (max-width: 900px) { .l2 span { display: none; } }
  .line { flex: none; height: 1px; background: var(--border); }
  .pad { padding: 16px; user-select: text; }
</style>
