<script lang="ts">
  import { Tween } from "svelte/motion";
  import { flatAt } from "../../shared/math";
  import { curveInfo } from "../../shared/boostcurves";
  import type { EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { preview } from "./previewState.svelte";
  import { atLevel, chartRange, earFitAt, earRows, clamp, groupColor, fmt, fmtLevel, marksOf, niceStep, path, previewLevel, sgn } from "./util";

  // Optional: `level` replaces the preview's level, and `points` (boosts chosen by ear at levels) are drawn as dots over the curves; they never change the curves.
  // `target`: a Set by ear result whose boosts are drawn as hollow dots over the curves.
  // `noCurves`: Set by ear, where the curves are off: only the dots, and the level's dots are what you hear.
  let { level: levelProp, points, target, noCurves = false }: { level?: number; points?: { levelDb: number; boosts: Record<string, number> }[]; target?: EarResult | null; noCurves?: boolean } = $props();

  // Drawn like FreqGraph: same margins, dashed grid, floating legend, hover crosshair and card. Loud is on the left.
  const H = 380, X0 = 52, T = 12, PH = 320; // as tall as the frequency response
  let W = $state(700);
  const PW = $derived(Math.max(100, W - X0 - 24));
  const N = 61;

  // Always shows the curves, even when volume EQ is switched off. Same computeLevel as the audio.
  const curves = $derived.by(() => {
    const [lo, hi] = range;
    const levels = Array.from({ length: N }, (_, i) => lo + ((hi - lo) * i) / (N - 1));
    const s = { ...app.settings, eqEnabled: true, volumeEqEnabled: true };
    const results = levels.map((l) => atLevel(l, { settings: s }));
    return { levels, groups: app.settings.groups.map((g, gi) => ({ id: g.id, name: g.name, ci: gi, ys: results.map((r) => r.groups[gi]?.boostDb ?? 0) })) };
  });
  const marks = $derived(marksOf(app.settings.markers));
  // the level axis grows to hold the level (the top slider) and the dots, and eases back, animated
  const wanted = $derived.by((): [number, number] => {
    const [lo, hi] = chartRange(), at = [...(points ?? []).map((p) => p.levelDb), ...(levelProp !== undefined ? [levelProp] : [])].filter(Number.isFinite);
    const pad = 3;
    return [Math.min(lo, ...at.map((v) => v - pad)), Math.max(hi, ...at.map((v) => v + pad))];
  });
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lowT = new Tween(wanted[0], { duration: reduce ? 0 : 300 }), highT = new Tween(wanted[1], { duration: reduce ? 0 : 300 });
  $effect(() => { const [a, b] = wanted; lowT.set(a); highT.set(b); });
  const range = $derived<[number, number]>([lowT.current, highT.current]);
  const shown = $derived(marks.filter((m) => m.db >= range[0] && m.db <= range[1]));
  // the boosts saved by Set by ear, as rings over the curves
  const dots = $derived(app.settings.groups.flatMap((g, ci) => g.enabled === false ? [] : (target?.points ?? []).flatMap((p) => {
    const boost = p.boosts[g.id];
    return Number.isFinite(boost) && p.levelDb >= range[0] && p.levelDb <= range[1] ? [{ id: g.id, name: g.name, ci, levelDb: p.levelDb, boost: boost! }] : [];
  })));
  // the boosts plotted in Set by ear, as filled dots
  const plotted = $derived(app.settings.groups.flatMap((g, ci) => g.enabled === false ? [] : (points ?? []).flatMap((p) => {
    const boost = p.boosts[g.id];
    return Number.isFinite(boost) && p.levelDb >= range[0] && p.levelDb <= range[1] ? [{ ci, levelDb: p.levelDb, boost: boost! }] : [];
  })));
  // the fit of the chosen curve type to the target result, dashed, for the groups of this profile that are on
  const fits = $derived(target && preview.showFit ? earRows(target, preview.fitKind).flatMap((row) => {
    const ci = app.settings.groups.findIndex((g) => g.id === row.id);
    return ci < 0 || row.group?.enabled === false || !row.fit ? [] : [{ id: row.id, ci, ys: curves.levels.map((l) => earFitAt(target, row, l)) }];
  }) : []);
  const yr = $derived.by(() => {
    const all = [0, ...(noCurves ? now.groups.map((g) => g.boostDb) : curves.groups.flatMap((g) => g.ys)), ...fits.flatMap((f) => f.ys), ...dots.map((d) => d.boost), ...plotted.map((d) => d.boost)].filter(Number.isFinite);
    const lo = Math.min(...all), hi = Math.max(...all);
    const step = niceStep(hi - lo || 4, 4);
    return { lo: Math.floor(lo / step) * step, hi: Math.max(Math.ceil(hi / step) * step, step), step };
  });
  const x = (l: number) => X0 + ((range[1] - l) / (range[1] - range[0])) * PW;
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const yt = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const xt = $derived.by(() => {
    const a: number[] = [], step = niceStep(range[1] - range[0], 5);
    for (let v = Math.ceil(range[0] / step) * step; v <= range[1]; v += step) a.push(v);
    return a;
  });
  const db = (v: number) => (v === 0 ? "0dB" : `${v > 0 ? "+" : ""}${+v.toFixed(1)}dB`);
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    hover = !noCurves && t >= 0 && t <= 1 ? Math.round((1 - t) * (N - 1)) : null;
  }
  const flat = $derived(flatAt(app.settings));
  // the level of the preview's slider (or the playing volume), with its boosts
  const level = $derived(levelProp ?? previewLevel());
  const now = $derived({ groups: atLevel(level, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true }, override: noCurves ? player.boostOverride : null }).groups.map((g, ci) => ({ name: g.name, ci, boostDb: g.boostDb })) });
  const nowX = $derived(x(clamp(level, range[0], range[1])));

  const bright = (c: string) => `color-mix(in srgb, ${c} 75%, #fff)`; // the markers' lines and names
  // names at the top, on a lower line when they would run into each other
  const named = $derived.by(() => {
    const ends: number[] = [];
    return shown.toReversed().map((m) => { // left to right
      const half = m.name.length * 3.3;
      const cx = Math.min(X0 + PW - half, Math.max(X0 + half, x(m.db)));
      let row = ends.findIndex((end) => end + 6 <= cx - half);
      if (row < 0) row = ends.length;
      ends[row] = cx + half;
      return { ...m, cx, row };
    });
  });
</script>

<div class="plot" bind:clientWidth={W} style:height="{H}px">
  <svg width={W} height={H} role="img" aria-label="Boost by volume" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each yt as v}
      <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid dash" />
      <text x={X0 - 8} y={y(v) + 4} text-anchor="end">{db(v)}</text>
    {/each}
    {#each xt as v}
      <line x1={x(v)} x2={x(v)} y1={T} y2={T + PH} class="grid" />
      <text x={x(v)} y={T + PH + 20} text-anchor="middle">{v}dB</text>
    {/each}
    <text x={X0 + PW / 2} y={T + PH + 40} text-anchor="middle">Level at the ear</text>
    <line x1={x(flat)} x2={x(flat)} y1={T} y2={T + PH} class="flat" />
    {#each shown as m}<line x1={x(m.db)} x2={x(m.db)} y1={T} y2={T + PH} class="at" style:stroke={bright(m.color)} />{/each}
    {#each noCurves ? [] : curves.groups as g, i}
      <path d={path(curves.levels.map(x), g.ys.map(y))} class="line" stroke={groupColor(g.ci)} />
    {/each}
    {#each fits as f (f.id)}<path d={path(curves.levels.map(x), f.ys.map(y))} class="line fit" stroke={groupColor(f.ci)} />{/each}
    {#each plotted as d}<circle cx={x(d.levelDb)} cy={y(d.boost)} r="6" fill={groupColor(d.ci)} class="dot" />{/each}
    {#each dots as d}<circle cx={x(d.levelDb)} cy={y(d.boost)} r="6" fill="var(--bg1)" stroke={groupColor(d.ci)} stroke-width="2.5" />{/each}
    {#each named as m}
      <text x={m.cx} y={T + 12 + m.row * 15} class="mk" style:fill={bright(m.color)} text-anchor="middle">{m.name}</text>
    {/each}
    <line x1={nowX} x2={nowX} y1={T} y2={T + PH} class="now-line" />
    {#each now.groups as g}
      <circle cx={nowX} cy={y(g.boostDb)} r="5" fill={groupColor(g.ci)} class="dot" />
    {/each}
    {#if hover !== null}
      {@const hx = x(curves.levels[hover]!)}
      <line x1={hx} x2={hx} y1={T} y2={T + PH} class="cross" />
      {#each curves.groups as g}<circle cx={hx} cy={y(g.ys[hover]!)} r="4" fill={groupColor(g.ci)} />{/each}
    {/if}
  </svg>
  <div class="elev legend">
    {#each curves.groups as g}<span><i style:background={groupColor(g.ci)}></i>{g.name}</span>{/each}
    {#if fits.length}<span class="muted">Dashed: {curveInfo(preview.fitKind).label} fit</span>{/if}
  </div>
  {#if hover !== null}
    {@const hx = x(curves.levels[hover]!)}
    {@const hl = curves.levels[hover]!}
    {@const near = dots.filter((d) => Math.abs(d.levelDb - hl) <= (range[1] - range[0]) / (N - 1)).sort((a, b) => Math.abs(a.levelDb - hl) - Math.abs(b.levelDb - hl))[0]}
    <div class="elev tipcard" style:left="{hx > W / 2 ? hx - 200 : hx + 12}px">
      <b>{fmt(hl, 1)} dB</b>
      {#each curves.groups as g}<span><i style:background={groupColor(g.ci)}></i>{g.name}<em>{sgn(g.ys[hover]!)} dB</em></span>{/each}
      {#if near}
        {#each dots.filter((d) => d.levelDb === near.levelDb) as d}<span><i style:background={groupColor(d.ci)}></i><span class="nm">{d.name} by ear</span><em>{sgn(d.boost)} dB</em></span>{/each}
      {/if}
    </div>
  {/if}
</div>
<div class="now num">{[`${levelProp !== undefined || preview.follow ? "Now" : "Preview"} ${fmtLevel(level)}`, ...now.groups.map((g) => `${g.name} ${fmt(g.boostDb, 2)} dB`)].join(", ")}</div>

<style>
  .plot { position: relative; width: 100%; min-width: 0; overflow: hidden; }
  svg { display: block; }
  .grid { stroke: var(--eq-grid); }
  .dash { stroke-dasharray: 5 5; }
  .at { stroke-width: 1.5; }
  .flat { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  text { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .fit { stroke-dasharray: 6 4; opacity: 0.85; }
  .mk { font-weight: 600; paint-order: stroke; stroke: var(--bg1); stroke-width: 3px; }
  .now-line { stroke: var(--text); stroke-width: 1.5; }
  .dot { stroke: var(--bg1); stroke-width: 2; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .tipcard span, .legend span { display: flex; align-items: center; gap: 6px; }
  .tipcard .nm { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  .legend { position: absolute; top: 48px; left: 64px; display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .legend i, .tipcard i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }
  .now { text-align: right; font-size: 12px; color: var(--text2); margin-top: 4px; }
</style>
