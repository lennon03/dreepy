<script lang="ts">
  import { untrack } from "svelte";
  import { combinedResponseDb, gearName, interpolateCurve, logFreqs, percentRange, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import BoostChart from "./BoostChart.svelte";
  import FreqGraph from "./FreqGraph.svelte";
  import LevelScale from "./LevelScale.svelte";
  import { preview } from "./previewState.svelte";
  import { SR, atLevel, fmtLevel, loadCurve, marksOf, normOffset, previewLevel, previewRange } from "./util";

  let { onsetup }: { onsetup: () => void } = $props();

  const freqs = logFreqs(260, 20, 20000);

  let iem = $state<CurveData | null>(null);
  let target = $state<CurveData | null>(null);
  let loadError = $state("");
  $effect(() => {
    const a = app.settings.gear.iemCurveId, b = app.settings.gear.targetCurveId;
    let live = true;
    loadError = "";
    Promise.all([loadCurve(a), loadCurve(b)])
      .then(([i, t]) => { if (live) { iem = i; target = t; } })
      .catch((e) => { if (live) loadError = `Could not load curves: ${(e as Error).message}`; });
    return () => { live = false; };
  });

  const marks = $derived(marksOf(app.settings.markers));
  const range = $derived(previewRange());
  const percent = $derived(percentRange(app.settings.markers) !== null); // % needs two markers at different levels
  preview.slider ??= untrack(() => app.live.levelDb); // kept while switching views and tabs
  const level = $derived(previewLevel());
  // In percent one step is half a percent; small steps keep the thumb under the mouse on a short range.
  const step = $derived(percent && app.settings.levelUnit === "percent" ? (range[1] - range[0]) / 200 : 0.1);

  // The drawing follows the real fixed and volume switches; only the master switch is forced on.
  const drawSettings = $derived({ ...app.settings, eqEnabled: true });
  const fixedSettings = $derived({ ...drawSettings, volumeEqEnabled: false });
  const ovr = $derived(preview.follow ? undefined : null);
  const res = $derived(atLevel(level, { settings: drawSettings, override: ovr }));
  const fixedRes = $derived(atLevel(level, { settings: fixedSettings, override: ovr }));
  const resp = (r: typeof res) => combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], freqs, SR);
  const eq = $derived(resp(res));
  const eqFixed = $derived(resp(fixedRes));
  const offset = $derived(normOffset(iem));
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : null);
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const respY = $derived(iemY ? iemY.map((v, i) => v + eq[i]!) : null);
  const fixedY = $derived(iemY ? iemY.map((v, i) => v + eqFixed[i]!) : null);
  const nm = $derived(gearName(app.settings.gear.kind));
  const lines = $derived([
    ...(fixedY ? [{ key: "fixed", name: `${nm} + EQ`, ys: fixedY, color: "var(--warn)", dash: "" }] : []),
    ...(respY ? [{ key: "eq", name: `${nm} + EQ + volume EQ`, ys: respY, color: "var(--toggled)", dash: "" }] : []),
    ...(tgtY ? [{ key: "target", name: "Target", ys: tgtY, color: "var(--text-off)", dash: "6 4" }] : []),
  ]);

  // The axes come from both ends of the level slider with all EQ on, so the graph stays put while the level or a toggle changes.
  const ends = $derived.by(() => {
    if (!iemY) return [];
    const settings = { ...app.settings, eqEnabled: true, fixedEnabled: true, volumeEqEnabled: true };
    return range.map((db) => {
      const r = atLevel(db, { settings, override: null });
      const e = combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], freqs, SR);
      return iemY.map((v, i) => v + e[i]!);
    });
  });
</script>

{#if loadError}<p class="warn">{loadError}</p>{/if}

<div class="views"><Seg label="Preview" value={preview.view} options={[{ id: "response", label: "Frequency response preview" }, { id: "volume", label: "Volume change preview" }]} onpick={(v) => (preview.view = v as typeof preview.view)} /></div>
<div class="graph">
  {#if preview.view === "response"}<FreqGraph {freqs} {lines} yExtra={ends} />{:else}<BoostChart />{/if}
</div>
<LevelScale label="Preview level" value={level} min={range[0]} max={range[1]} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db) }))} text={fmtLevel(level)} oninput={(v) => { preview.follow = false; preview.slider = v; }} />
<div class="ctl">
  <span class="read">{fmtLevel(level)}</span>
  {#if percent}
    <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
  {:else if !marks.length}
    <button class="btn" onclick={onsetup}>Set markers</button>
  {/if}
  <label use:tip={"Moves the preview with your real volume and the playing song. Off: the slider picks the level, and nothing you hear changes."}><input class="check" type="checkbox" bind:checked={preview.follow} />Use currently set playing volume instead of slider</label>
</div>

<style>
  .warn { font-size: 14px; }
  .views { max-width: 420px; margin-bottom: 12px; }
  .graph { min-width: 0; margin-bottom: 4px; }
  .ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 10px; }
  .read { min-width: 5em; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .unit { width: 120px; }
  label { display: flex; align-items: center; gap: 8px; margin-left: auto; font-size: 12px; color: var(--text2); }
</style>
