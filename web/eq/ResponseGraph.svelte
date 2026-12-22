<script lang="ts">
  // The frequency response preview: the gear's curve with the EQ at `level`, the target, and the same axes whatever the level.
  // Used by the preview and by Set by ear. override: boosts by group id to draw instead of the curves (null = none).
  import { combinedResponseDb, gearName, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import FreqGraph from "./FreqGraph.svelte";
  import { SR, atLevel, loadCurve, normOffset, previewRange } from "./util";

  let { level, override = null }: { level: number; override?: Record<string, number> | null } = $props();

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

  const range = $derived(previewRange());
  // The drawing is what is heard: it follows every switch, the one for all effects too.
  const fixedSettings = $derived({ ...app.settings, volumeEqEnabled: false });
  const res = $derived(atLevel(level, { override }));
  const fixedRes = $derived(atLevel(level, { settings: fixedSettings, override }));
  const resp = (r: typeof res) => combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], freqs, SR);
  const eq = $derived(resp(res));
  const eqFixed = $derived(resp(fixedRes));
  const offset = $derived(normOffset(iem));
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : null);
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const respY = $derived(iemY ? iemY.map((v, i) => v + eq[i]!) : null);
  const fixedY = $derived(iemY ? iemY.map((v, i) => v + eqFixed[i]!) : null);
  const nm = $derived(gearName(app.settings.gear.kind));
  const eqOn = $derived(app.settings.eqEnabled && app.settings.fixedEnabled);
  const volumeOn = $derived(app.settings.eqEnabled && app.settings.volumeEqEnabled);
  // Only what is on is named. The equalizer alone gets its own line only when the volume EQ is on top of it.
  const lines = $derived([
    ...(fixedY && eqOn && volumeOn ? [{ key: "fixed", name: `${nm} + EQ`, ys: fixedY, color: "var(--warn)", dash: "" }] : []),
    ...(respY ? [{ key: "eq", name: [nm, eqOn && "EQ", volumeOn && "volume EQ"].filter(Boolean).join(" + "), ys: respY, color: "var(--toggled)", dash: "" }] : []),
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
<FreqGraph {freqs} {lines} yExtra={ends} />

<style>
  .warn { font-size: 14px; }
</style>
