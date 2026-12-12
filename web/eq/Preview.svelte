<script lang="ts">
  import { untrack } from "svelte";
  import { combinedResponseDb, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { SR, atLevel, clamp, fmt, fmtLevel, levelRange, loadCurve, logX, marksOf, niceStep, path, sgn } from "./util";

  let { onsetup }: { onsetup: () => void } = $props();

  const X0 = 36, T1 = 10, H1 = 270, T2 = 306, H2 = 90, H = T2 + H2 + 28;
  let W = $state(700);
  const PW = $derived(Math.max(100, W - X0 - 18));
  const freqs = logFreqs(260, 20, 20000);
  const xs = $derived(freqs.map((f) => logX(f, X0, PW)));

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
  const mine = $derived(app.settings.hearingRange);
  const marks = $derived(mine ? marksOf(mine) : []);
  const range = $derived<[number, number]>(mine ? [mine.minDb ?? Math.min(levelRange()[0], mine.maxDb - 10, ...marks.map((m) => m.db)), mine.maxDb] : levelRange());
  const percent = $derived(mine !== null && mine.minDb !== null); // both ends are needed for %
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
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs) : null);
  const shift = $derived(iem && target ? targetShift(iem.points, target.points) : 0);
  const tgtY = $derived(target ? interpolateCurve(target.points, freqs).map((v) => v + shift) : null);
  const respY = $derived(iemY ? iemY.map((v, i) => v + eq[i]) : null);
  const diffY = $derived(respY && tgtY ? respY.map((v, i) => v - tgtY[i]) : null);

  // The axes come from both ends of the level slider with all EQ on, so the graph stays put while the level or a toggle changes.
  const ends = $derived.by(() => {
    if (!iemY) return [];
    const settings = { ...app.settings, eqEnabled: true, fixedEnabled: true, volumeEqEnabled: true };
    return range.map((db) => {
      const r = atLevel(db, { settings, override: null });
      const e = combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], freqs, SR);
      return iemY.map((v, i) => v + e[i]);
    });
  });
  const yr = $derived.by(() => {
    const all = [...ends.flat(), ...(tgtY ?? []), ...(iemY ?? [])].filter(Number.isFinite);
    if (!all.length) return { lo: 0, hi: 10, step: 5 };
    const lo = Math.min(...all), hi = Math.max(...all);
    const step = niceStep(hi - lo || 10);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const dr = $derived.by(() => {
    const diffs = tgtY && iemY ? [...ends, iemY].flatMap((y) => y.map((v, i) => Math.abs(v - tgtY[i]))) : [];
    const m = diffs.length ? Math.max(3, ...diffs.filter(Number.isFinite)) : 6;
    const step = niceStep(m * 2, 4);
    return Math.ceil(m / step) * step;
  });
  const y1 = (v: number) => T1 + H1 - ((v - yr.lo) / (yr.hi - yr.lo)) * H1;
  const y2 = (v: number) => T2 + H2 / 2 - (v / dr) * (H2 / 2);
  const ticks1 = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const fticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const f = 20 * Math.pow(1000, (x - X0) / PW);
    if (!(f >= 20 && f <= 20000)) { hover = null; return; }
    let best = 0;
    for (let i = 1; i < freqs.length; i++) if (Math.abs(freqs[i] - f) < Math.abs(freqs[best] - f)) best = i;
    hover = best;
  }

</script>

<div class="head">
  <span>Draw</span>
  <div class="tog" role="group" aria-label="Curves drawn">
    <button class="btn" class:primary={!showFixed && !showVolume} aria-pressed={!showFixed && !showVolume} onclick={() => { showFixed = false; showVolume = false; }}>No EQ</button>
    <button class="btn" class:primary={showFixed} aria-pressed={showFixed} onclick={() => (showFixed = !showFixed)}>Fixed EQ</button>
    <button class="btn" class:primary={showVolume} aria-pressed={showVolume} onclick={() => (showVolume = !showVolume)}>Volume EQ</button>
  </div>
  <label><input class="check" type="checkbox" bind:checked={follow} />Follow live level</label>
</div>
{#if loadError}<p class="warn">{loadError}</p>{/if}

<div class="wrap">
  <div class="plot" bind:clientWidth={W}><svg width={W} height={H} role="img" aria-label="Frequency response preview" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each ticks1 as v}
      <line x1={X0} x2={X0 + PW} y1={y1(v)} y2={y1(v)} class="grid" />
      <text x={X0 - 6} y={y1(v) + 4} class="ax" text-anchor="end">{+v.toFixed(1)}</text>
    {/each}
    {#each fticks as f}
      <line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T1} y2={T2 + H2} class="grid v" />
      <text x={logX(f, X0, PW)} y={T2 + H2 + 21} class="ax" text-anchor="middle">{f >= 1000 ? f / 1000 + "k" : f}</text>
    {/each}
    <line x1={X0} x2={X0 + PW} y1={y2(0)} y2={y2(0)} class="zero" />
    <text x={X0 - 6} y={y2(dr) + 4} class="ax" text-anchor="end">+{+dr.toFixed(1)}</text>
    <text x={X0 - 6} y={y2(0) + 4} class="ax" text-anchor="end">0</text>
    <text x={X0 - 6} y={y2(-dr) + 4} class="ax" text-anchor="end">-{+dr.toFixed(1)}</text>
    <text x={X0 + 4} y={T2 - 4} class="ax">Difference from target (dB)</text>

    {#if iemY}<path d={path(xs, iemY.map(y1))} class="line iem" />{/if}
    {#if tgtY}<path d={path(xs, tgtY.map(y1))} class="line tgt" />{/if}
    {#if respY}<path d={path(xs, respY.map(y1))} class="line resp" />{/if}
    {#if diffY}<path d={path(xs, diffY.map(y2))} class="line diff" />{/if}

    {#if hover !== null && respY}
      <line x1={xs[hover]} x2={xs[hover]} y1={T1} y2={T2 + H2} class="cross" />
      <text x={X0 + PW} y={T1 + 12} class="tip" text-anchor="end">
        {fmt(freqs[hover], 0)} Hz · IEM {fmt(iemY![hover], 1)} · EQ {sgn(eq[hover])} · result {fmt(respY[hover], 1)}{tgtY ? ` · target ${fmt(tgtY[hover], 1)} · diff ${sgn(diffY![hover])}` : ""}
      </text>
    {/if}
  </svg></div>

</div>

<div class="level">
  <LevelSlider label="Preview level" value={level} min={range[0]} max={range[1]} {step} marks={marks.map((m) => ({ ...m, text: fmtLevel(m.db) }))} text={fmtLevel(level)} oninput={(v) => { follow = false; slider = v; }} />
  {#if percent}
    <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
  {:else if !mine}
    <button class="btn" onclick={onsetup}>Set my range</button>
  {/if}
</div>

<div class="foot">
  <span><i class="sw resp"></i>With EQ</span>
  <span><i class="sw iem"></i>IEM</span>
  <span><i class="sw tgt"></i>Target (shifted {sgn(shift)} dB)</span>
  <span class="num">Level {fmtLevel(level)}, {fmt(res.belowFlatDb, 1)} dB below flat{follow ? "" : " (preview only)"}</span>
</div>

<style>
  .head { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; font-size: 15px; }
  .head label { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .tog { display: flex; gap: 6px; }
  .warn { font-size: 14px; }
  .wrap { display: flex; gap: 10px; }
  .plot { flex: 1; min-width: 0; border-radius: 6px; background: var(--bg2); overflow: hidden; }
  svg { display: block; }
  .grid, .zero { stroke: var(--eq-grid); stroke-width: 1; }
  .zero { stroke: var(--secondary-hover); }
  .ax { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .iem { stroke: var(--text-off); stroke-width: 1.5; }
  .tgt { stroke: var(--warn); stroke-dasharray: 6 4; stroke-width: 1.5; }
  .resp { stroke: var(--toggled); }
  .diff { stroke: var(--eq-band); stroke-width: 1.5; }
  .cross { stroke: var(--eq-off); stroke-width: 1; }
  .tip { fill: var(--text); font-size: 12px; }
  .level { display: flex; align-items: flex-start; gap: 12px; margin-top: 10px; }
  .unit { flex: none; width: 90px; }
  .foot { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 12px; color: var(--text2); margin-top: 8px; }
  .sw { display: inline-block; width: 14px; height: 0; border-top: 2px solid; margin-right: 5px; vertical-align: middle; }
  .sw.resp { border-color: var(--toggled); }
  .sw.iem { border-color: var(--text-off); }
  .sw.tgt { border-top-style: dashed; border-color: var(--warn); }
  .num { margin-left: auto; color: var(--text); }
</style>
