<script lang="ts">
  // The frequency response preview: the gear's curve with the EQ at `level`, the target, and the same axes whatever the level.
  // Used by the preview and by Set by ear. override: boosts by group id to draw instead of the curves (null = none).
  import { combinedResponseDb, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import { originalLevel } from "../../shared/global";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import { original } from "../core/original.svelte";
  import FreqGraph from "./FreqGraph.svelte";
  import { SR, atLevel, groupColor, loadCurve, normOffset, offText, previewRange } from "./util";

  let { level, override = null, height = 280 }: { level: number; override?: Record<string, number> | null; height?: number } = $props();

  const freqs = logFreqs(260, 20, 20000);
  let iem = $state.raw<CurveData | null>(null); // raw: hundreds of points, read over and over
  let target = $state.raw<CurveData | null>(null);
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

  const range = $derived(previewRange());
  // The drawing is what is heard: it follows every switch, the one for all effects too.
  const fixedSettings = $derived({ ...app.settings, volumeEqEnabled: false });
  const heard = (r: ReturnType<typeof atLevel>) => (original.held ? originalLevel(r) : r);
  const res = $derived(heard(atLevel(level, { override })));
  const fixedRes = $derived(heard(atLevel(level, { settings: fixedSettings, override })));
  const resp = (r: typeof res) => combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], freqs, SR);
  const eq = $derived(resp(res));
  const eqFixed = $derived(resp(fixedRes));
  const offset = $derived(normOffset(iem));
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : null);
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const respY = $derived(iemY ? iemY.map((v, i) => v + eq[i]!) : null);
  const fixedY = $derived(iemY ? iemY.map((v, i) => v + eqFixed[i]!) : null);
  // With the boost off there is only "Without", and nothing between the two.
  const boosting = $derived(!offText());
  const lines = $derived([
    ...(respY && boosting ? [{ key: "with", name: "With boost", ys: respY, color: "var(--text)" }] : []),
    ...(fixedY ? [{ key: "without", name: "Without", ys: fixedY, color: "var(--text-off)", thin: true }] : []),
    ...(tgtY ? [{ key: "target", name: "Target", ys: tgtY, color: "var(--text-off)", dash: "3 4", thin: true }] : []),
  ]);
  // What each group adds, stacked in its colour. A cut would lay one part over another: then one plain area between the two lines.
  const areas = $derived.by(() => {
    if (!fixedY || !respY || !boosting) return [];
    if (res.groups.some((g) => g.boostDb < -0.05)) return [{ key: "all", color: "var(--eq-off)", from: fixedY, to: respY }];
    let from = fixedY;
    return res.groups.map((g, i) => {
      const add = combinedResponseDb(g.filters, freqs, SR), to = from.map((v, j) => v + add[j]!), a = { key: g.id, color: groupColor(i), from, to };
      from = to;
      return a;
    });
  });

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
<FreqGraph {freqs} {lines} {areas} yExtra={ends} plotHeight={height} />

<style>
  .warn { font-size: 14px; }
</style>
