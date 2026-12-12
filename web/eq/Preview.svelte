<script lang="ts">
  import { untrack } from "svelte";
  import { combinedResponseDb, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import type { CurveData } from "../../shared/types";
  import { app } from "../core";
  import { SR, atLevel, clamp, fmt, levelRange, loadCurve, logX, niceStep, path, sgn } from "./util";

  const W = 700, X0 = 46, PW = 640, T1 = 10, H1 = 210, T2 = 246, H2 = 70;
  const freqs = logFreqs(260, 20, 20000);
  const xs = freqs.map((f) => logX(f, X0, PW));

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
  let slider = $state(untrack(() => clamp(app.live.levelDb, levelRange()[0], levelRange()[1])));
  const range = $derived(levelRange());
  const level = $derived(follow ? app.live.levelDb : slider);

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

  const yr = $derived.by(() => {
    const all = [...(respY ?? []), ...(tgtY ?? []), ...(iemY ?? [])].filter(Number.isFinite);
    if (!all.length) return { lo: 0, hi: 10, step: 5 };
    const lo = Math.min(...all), hi = Math.max(...all);
    const step = niceStep(hi - lo || 10);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const dr = $derived.by(() => {
    const m = diffY ? Math.max(3, ...diffY.map((v) => Math.abs(v)).filter(Number.isFinite)) : 6;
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
  <div class="seg" role="group" aria-label="Curves drawn">
    <button class:on={!showFixed && !showVolume} onclick={() => { showFixed = false; showVolume = false; }}>No EQ</button>
    <button class:on={showFixed} onclick={() => (showFixed = !showFixed)}>Fixed EQ</button>
    <button class:on={showVolume} onclick={() => (showVolume = !showVolume)}>Volume EQ</button>
  </div>
  <span class="muted small">These buttons only choose what is drawn. Nothing here changes the sound.</span>
</div>
{#if loadError}<p class="warn">{loadError}</p>{/if}

<div class="wrap">
  <svg viewBox="0 0 {W} 330" role="img" aria-label="Frequency response preview" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each ticks1 as v}
      <line x1={X0} x2={X0 + PW} y1={y1(v)} y2={y1(v)} class="grid" />
      <text x={X0 - 6} y={y1(v) + 4} class="ax" text-anchor="end">{+v.toFixed(1)}</text>
    {/each}
    {#each fticks as f}
      <line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T1} y2={T2 + H2} class="grid v" />
      <text x={logX(f, X0, PW)} y={T2 + H2 + 14} class="ax" text-anchor="middle">{f >= 1000 ? f / 1000 + "k" : f}</text>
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
  </svg>

  <div class="vol">
    <span class="small">{fmt(range[1], 0)}</span>
    <input class="vslider" type="range" min={range[0]} max={range[1]} step="0.5"
      value={level} disabled={follow} aria-label="Preview level in dB"
      oninput={(e) => (slider = Number((e.currentTarget as HTMLInputElement).value))} />
    <span class="small">{fmt(range[0], 0)}</span>
  </div>
</div>

<div class="foot">
  <span><i class="sw resp"></i>With EQ</span>
  <span><i class="sw iem"></i>IEM</span>
  <span><i class="sw tgt"></i>Target (shifted {sgn(shift)} dB)</span>
  <span class="grow"></span>
  <label class="chk"><input type="checkbox" bind:checked={follow} /> Follow live level</label>
  <span class="num">Level {fmt(level, 1)} dB, {fmt(res.belowFlatDb, 1)} below flat{follow ? "" : " (preview only)"}</span>
</div>

<style>
  .head { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
  .seg { display: inline-flex; border: 1px solid var(--secondary-border); border-radius: var(--radius-sm); overflow: hidden; }
  .seg button { background: var(--secondary); border: 0; padding: 5px 12px; color: var(--text-2); }
  .seg button + button { border-left: 1px solid var(--secondary-border); }
  .seg button.on { background: var(--primary); color: var(--primary-text); }
  .small { font-size: 12px; }
  .warn { color: var(--warn); margin: 4px 0; }
  .wrap { display: flex; gap: 6px; align-items: stretch; }
  svg { flex: 1; min-width: 0; height: auto; }
  .grid { stroke: var(--grid-line); stroke-width: 1; }
  .zero { stroke: var(--grid-zero); stroke-width: 1; }
  .ax { fill: var(--text-2); font-size: 10px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .iem { stroke: var(--text-disabled); stroke-width: 1.5; }
  .tgt { stroke: var(--warn); stroke-dasharray: 6 4; stroke-width: 1.5; }
  .resp { stroke: var(--eq-curve); }
  .diff { stroke: var(--eq-band); stroke-width: 1.5; }
  .cross { stroke: var(--text-2); stroke-width: 1; stroke-dasharray: 2 3; }
  .tip { fill: var(--text); font-size: 11px; }
  .vol { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 40px; padding: 8px 0 24px; color: var(--text-2); }
  .vslider { writing-mode: vertical-lr; direction: rtl; flex: 1; width: 22px; accent-color: var(--slider-fg); }
  .foot { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 12px; color: var(--text-2); margin-top: 4px; }
  .grow { flex: 1; }
  .sw { display: inline-block; width: 14px; height: 0; border-top: 2px solid; margin-right: 5px; vertical-align: middle; }
  .sw.resp { border-color: var(--eq-curve); }
  .sw.iem { border-color: var(--text-disabled); }
  .sw.tgt { border-top-style: dashed; border-color: var(--warn); }
  .chk { display: inline-flex; gap: 6px; align-items: center; }
  .num { font-variant-numeric: tabular-nums; color: var(--text); }
</style>
