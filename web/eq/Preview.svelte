<script lang="ts">
  import { BOOST_CURVES } from "../../shared/boostcurves";
  import type { CurveKind } from "../../shared/types";
  import { untrack } from "svelte";
  import { percentRange } from "../../shared/math";
  import { app } from "../core";
  import { features } from "../core/platform";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { earLabel } from "./util";
  import BoostChart from "./BoostChart.svelte";
  import LevelScale from "./LevelScale.svelte";
  import ResponseGraph from "./ResponseGraph.svelte";
  import { preview } from "./previewState.svelte";
  import { fmtLevel, marksOf, previewEar, previewLevel, previewRange, setListeningLevel } from "./util";

  let { onsetup }: { onsetup: () => void } = $props();

  const marks = $derived(marksOf(app.settings.markers));
  const range = $derived(previewRange());
  const percent = $derived(percentRange(app.settings.markers) !== null); // % needs two markers at different levels
  preview.slider ??= untrack(() => app.live.levelDb); // kept while switching views and tabs
  const level = $derived(previewLevel());
  // In percent one step is half a percent; small steps keep the thumb under the mouse on a short range.
  const step = $derived(percent && app.settings.levelUnit === "percent" ? (range[1] - range[0]) / 200 : 0.1);

  const shownEar = $derived(previewEar());
  const tooLoud = $derived(!preview.follow && app.live.levelDb > range[1] + 0.05); // the playing level is above what the slider can set: syncing to it is not possible
  const inexact = $derived(!features.systemVolume || !!app.settings.gear.estimated || app.settings.gear.maxFrom === "db"); // the level is a guess, not a measurement
  const ovr = $derived(preview.follow ? undefined : null);
</script>

<div class="set-card pad">
<div class="views"><Seg label="Preview" value={preview.view} options={[{ id: "response", label: "Frequency response preview" }, { id: "volume", label: "Volume change preview" }]} onpick={(v) => (preview.view = v as typeof preview.view)} /></div>
{#if inexact}<p class="warn inexact">{preview.view === "response" ? "The volume in this graph is not accurate" : "The volume change in this preview is not accurate"}: {features.systemVolume ? "the exact sensitivity and amp output of your gear are not set (Gear settings)." : "your system volume is not being read (start the volume helper), so the levels are estimates."}</p>{/if}
<div class="graph">
  {#if preview.view === "response"}<ResponseGraph {level} override={ovr} />{:else}<BoostChart target={shownEar} />{/if}
</div>
<LevelScale label="Preview level" value={level} min={range[0]} max={range[1]} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db) }))} text={fmtLevel(level)} oninput={(v) => { if (preview.follow) setListeningLevel(v); else preview.slider = v; }} />
<div class="ctl">
  <span class="read">{fmtLevel(level)}</span>
  {#if percent}
    <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
  {:else if !marks.length}
    <button class="btn" onclick={onsetup}>Set markers</button>
  {/if}
  {#if preview.view === "volume" && app.settings.earResults.length}
    <label class="ear">Set by ear dots
      <select class="input" value={shownEar?.id ?? ""} onchange={(e) => (preview.earId = e.currentTarget.value)}>
        <option value="">None</option>
        {#each app.settings.earResults as r (r.id)}<option value={r.id}>{earLabel(r)}</option>{/each}
      </select>
    </label>
    {#if shownEar}
      <label class="ear">Fit
        <select class="input" value={preview.showFit ? preview.fitKind : ""} onchange={(e) => { const v = e.currentTarget.value; preview.showFit = v !== ""; if (v) preview.fitKind = v as CurveKind; }}>
          <option value="">None</option>
          {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
        </select>
      </label>
    {/if}
  {/if}
  <span class="follow" class:off={tooLoud} use:tip={(tooLoud ? "Greyed out: the playing volume is above the highest level the slider can set. " : "") + "On: the preview follows your real volume and the playing song, and the Preview level slider changes the real volume" + (features.systemVolume ? " (your Windows volume)." : " (the player volume).") + " Off: the slider only previews, and nothing you hear changes."}>Sync with volume<Switch label="Sync with volume" disabled={tooLoud} checked={preview.follow} onchange={(v) => (preview.follow = v)} /></span>
</div>
</div>

<style>
  .inexact { margin: 0 0 8px; font-size: 13px; }
  .views { max-width: 420px; margin-bottom: 16px; }
  .graph { min-width: 0; margin-bottom: 4px; }
  .ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 8px; }
  .read { min-width: 5em; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .unit { width: 120px; }
  label { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text2); }
  .follow { display: flex; flex: 0 1 auto; min-width: 0; align-items: center; gap: 8px; min-height: 24px; margin-left: auto; font-size: 12px; color: var(--text2); }
  .follow.off { opacity: .6; }
  .ear { min-width: 0; flex: 0 1 auto; white-space: nowrap; }
  .ear select { width: auto; min-width: 0; max-width: min(260px, 100%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
