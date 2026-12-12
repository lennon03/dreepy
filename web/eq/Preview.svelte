<script lang="ts">
  import { untrack } from "svelte";
  import { combinedResponseDb, gearName, interpolateCurve, logFreqs, percentRange, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import FreqGraph from "./FreqGraph.svelte";
  import VLevel from "./VLevel.svelte";
  import { SR, atLevel, clamp, fmtLevel, loadCurve, marksOf, niceStep, normOffset, previewRange } from "./util";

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

  // The drawing follows the real fixed and volume switches; only the master switch is forced on.
  const drawSettings = $derived({ ...app.settings, eqEnabled: true });
  const fixedSettings = $derived({ ...drawSettings, volumeEqEnabled: false });
  const ovr = $derived(follow ? undefined : null);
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
  const diffY = $derived(respY && tgtY ? respY.map((v, i) => v - tgtY[i]!) : null);
  const nm = $derived(gearName(app.settings.gear.kind));
  const lines = $derived([
    ...(iemY ? [{ key: "iem", name: nm, ys: iemY, color: "var(--warn)", dash: "" }] : []),
    ...(fixedY ? [{ key: "fixed", name: `${nm} + EQ`, ys: fixedY, color: "color-mix(in srgb, var(--toggled) 65%, var(--bg1))", dash: "2 3" }] : []),
    ...(respY ? [{ key: "eq", name: `${nm} + EQ + volume EQ`, ys: respY, color: "var(--toggled)", dash: "" }] : []),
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

{#if loadError}<p class="warn">{loadError}</p>{/if}

<div class="main">
  <div class="graph"><FreqGraph {freqs} {lines} {rows} yExtra={ends} plotHeight={300} diff={{ ys: diffY, limit: dr }} /></div>
  <div class="side">
    <div class="read num">{fmtLevel(level)}</div>
    <VLevel label="Preview level" value={level} min={range[0]} max={range[1]} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db), short: fmtLevel(m.db).replace(/\s*(%|dB)$/, "").replace(/^-?\d+(\.\d+)?/, (n) => String(Math.round(+n))) }))} text={fmtLevel(level)} oninput={(v) => { follow = false; slider = v; }} />
    {#if percent}
      <Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} />
    {:else if !marks.length}
      <button class="btn" onclick={onsetup}>Set markers</button>
    {/if}
    <label use:tip={"Moves the preview with your real volume and the playing song. Off: the slider picks the level, and nothing you hear changes."}><input class="check" type="checkbox" bind:checked={follow} />Use currently set playing volume instead of slider</label>
  </div>
</div>

<style>
  .warn { font-size: 14px; }
  .main { display: flex; gap: 12px; align-items: stretch; }
  .graph { flex: 1; min-width: 0; display: flex; }
  .side { flex: none; width: 124px; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .read { flex: none; text-align: center; height: 28px; line-height: 28px; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .side label { flex: none; display: flex; align-items: flex-start; gap: 8px; font-size: 12px; line-height: 16px; color: var(--text2); }
  .side .check { margin-top: -2px; }
</style>
