<script lang="ts">
  import { untrack } from "svelte";
  import { combinedResponseDb, interpolateCurve, logFreqs, percentRange, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import FreqGraph from "./FreqGraph.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { SR, atLevel, clamp, fmt, fmtLevel, loadCurve, marksOf, niceStep, normOffset, previewRange } from "./util";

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

  let follow = $state(false);
  const marks = $derived(marksOf(app.settings.markers));
  const range = $derived(previewRange());
  const percent = $derived(percentRange(app.settings.markers) !== null); // % needs two markers at different levels
  let slider = $state(untrack(() => app.live.levelDb));
  const level = $derived(follow ? app.live.levelDb : clamp(slider, range[0], range[1]));
  // In percent one step is half a percent; small steps keep the thumb under the mouse on a short range.
  const step = $derived(percent && app.settings.levelUnit === "percent" ? (range[1] - range[0]) / 200 : 0.1);

  // Local only: picks what is drawn, never the real switches.
  let showFixed = $state(true);
  let showVolume = $state(true);
  const drawSettings = $derived({ ...app.settings, eqEnabled: true, fixedEnabled: showFixed, volumeEqEnabled: showVolume });
  const res = $derived(atLevel(level, { settings: drawSettings, override: follow ? undefined : null }));
  const eq = $derived(combinedResponseDb([...res.fixed, ...res.groups.flatMap((g) => g.filters)], freqs, SR));
  const offset = $derived(normOffset(iem));
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : null);
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const respY = $derived(iemY ? iemY.map((v, i) => v + eq[i]!) : null);
  const diffY = $derived(respY && tgtY ? respY.map((v, i) => v - tgtY[i]!) : null);
  const lines = $derived([
    ...(iemY ? [{ key: "iem", name: "IEM", ys: iemY, color: "var(--warn)", dash: "" }] : []),
    ...(respY ? [{ key: "eq", name: "IEM (equalized)", ys: respY, color: "var(--toggled)", dash: "" }] : []),
    ...(tgtY ? [{ key: "target", name: "Target", ys: tgtY, color: "var(--text-off)", dash: "6 4" }] : []),
  ]);
  const rows = $derived([{ name: "EQ gain", ys: eq }, ...(diffY ? [{ name: "Difference", ys: diffY, color: "var(--eq-band)" }] : [])]);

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
  const dr = $derived.by(() => {
    const diffs = tgtY && iemY ? [...ends, iemY].flatMap((y) => y.map((v, i) => Math.abs(v - tgtY[i]!))) : [];
    const m = diffs.length ? Math.max(3, ...diffs.filter(Number.isFinite)) : 6;
    const step = niceStep(m * 2, 4);
    return Math.ceil(m / step) * step;
  });
</script>

<div class="head">
  <span>Draw</span>
  <div class="tog" role="group" aria-label="Curves drawn">
    <button class="btn" class:primary={!showFixed && !showVolume} aria-pressed={!showFixed && !showVolume} onclick={() => { showFixed = false; showVolume = false; }}>No EQ</button>
    <button class="btn" class:primary={showFixed} aria-pressed={showFixed} onclick={() => (showFixed = !showFixed)}>EQ</button>
    <button class="btn" class:primary={showVolume} aria-pressed={showVolume} onclick={() => (showVolume = !showVolume)}>Volume EQ</button>
  </div>
  <label use:tip={"Moves the preview with your real volume and the playing song. Off: the slider picks the level, and nothing you hear changes."}><input class="check" type="checkbox" bind:checked={follow} />Follow live level</label>
</div>
{#if loadError}<p class="warn">{loadError}</p>{/if}

<FreqGraph {freqs} {lines} {rows} yExtra={ends} plotHeight={300} diff={{ ys: diffY, limit: dr }} />

<div class="level">
  <LevelSlider label="Preview level" value={level} min={range[0]} max={range[1]} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db) }))} text={fmtLevel(level)} oninput={(v) => { follow = false; slider = v; }} />
  {#if percent}
    <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
  {:else if !marks.length}
    <button class="btn" onclick={onsetup}>Set markers</button>
  {/if}
</div>

<div class="foot">
  <span class="num">Level {fmtLevel(level)}, {fmt(res.belowFlatDb, 1)} dB below flat{follow ? "" : " (preview only)"}</span>
</div>

<style>
  .head { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; font-size: 15px; }
  .head label { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .tog { display: flex; gap: 6px; }
  .warn { font-size: 14px; }
  .level { display: flex; align-items: flex-start; gap: 12px; margin-top: 10px; }
  .unit { flex: none; width: 90px; }
  .foot { display: flex; font-size: 12px; color: var(--text2); margin-top: 8px; }
  .num { margin-left: auto; color: var(--text); }
</style>
