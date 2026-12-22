<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { Spring } from "svelte/motion";
  import type { EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { original } from "../core/original.svelte";
  import { reduced } from "../motion";
  import { dbScale, dbTick, fitNames, nameCut, passedMark, PL, PR, signed, type DbScale } from "./graphScale";
  import NumberRow from "./NumberRow.svelte";
  import { preview } from "./previewState.svelte";
  import { atLevel, chartRange, earFitAt, earInUse, earRows, clamp, groupColor, fmtLevel, marksOf, niceStep, offText, path, previewLevel, sgn, fromPercent, toPercent } from "./util";

  // Optional: `level` replaces the preview's level. `target`: a Set by ear result whose boosts are drawn as hollow dots over the curves.
  // `ear`: inside Set by ear. Its dots and the curve through them stand in for the profile's curves; dots can be dragged up and down and removed.
  // `head`: the row of numbers above the plot (the preview draws its own). `names`: the marker names under the axis, where no slider has them.
  // `axis`: out, the levels the plot runs over, for the slider under it.
  interface EarView {
    points: { levelDb: number; name: string; boosts: Record<string, number> }[];
    groups: string[]; // the ids that are tuned
    curve: (id: string, levelDb: number) => number;
    blind?: boolean; // the values now are the curve's, not what plays
    secret?: boolean; // no values above the plot: A and B are being compared
    open?: { levelDb: number; boosts: Record<string, number> } | null; // set, not plotted yet
    next?: number | null; // where another dot would help most
    ondrag?: (levelDb: number, id: string, boost: number) => void;
    onremove?: (levelDb: number) => void;
  }
  let { level: levelProp, target, ear, height = 280, head = true, names = false, axis = $bindable() }: { level?: number; target?: EarResult | null; ear?: EarView; height?: number; head?: boolean; names?: boolean; axis?: [number, number] } = $props();

  // Quiet is on the left, loud on the right.
  let W = $state(700);
  const narrow = $derived(W < 480); // a phone: a shorter plot and fewer volumes named
  const X0 = PL, T = 22, PH = $derived(narrow ? Math.min(height, 210) : height);
  const PW = $derived(Math.max(100, W - PL - PR));
  const N = 61;

  // Always shows the curves, greyed while the effects are off. Same computeLevel as the audio.
  const curves = $derived.by(() => {
    const [lo, hi] = range;
    const levels = Array.from({ length: N }, (_, i) => lo + ((hi - lo) * i) / (N - 1));
    const s = { ...app.settings, eqEnabled: true, volumeEqEnabled: true };
    const results = levels.map((l) => atLevel(l, { settings: s }));
    if (ear) return { levels, groups: app.settings.groups.flatMap((g, ci) => (ear.groups.includes(g.id) ? [{ id: g.id, name: g.name, ci, ys: levels.map((l) => ear.curve(g.id, l)) }] : [])) };
    return { levels, groups: app.settings.groups.map((g, gi) => ({ id: g.id, name: g.name, ci: gi, ys: results.map((r) => r.groups[gi]?.boostDb ?? 0) })) };
  });
  const marks = $derived(marksOf(app.settings.markers));
  // The level axis grows to hold the preview's level, the level prop and the dots, and eases back when they return.
  // It grows only outside the normal range, and continuously: the pad is the distance outside, at most 3 dB (no jump at the edge).
  const wanted = $derived.by((): [number, number] => {
    const [lo, hi] = chartRange(), at = [levelProp ?? previewLevel(), ...(ear?.points ?? []).map((p) => p.levelDb)].filter(Number.isFinite);
    let a = lo, b = hi;
    for (const v of at) {
      if (v < lo) a = Math.min(a, v - Math.min(3, lo - v));
      if (v > hi) b = Math.max(b, v + Math.min(3, v - hi));
    }
    return [a, b];
  });
  // follows the wanted range smoothly (critically damped, no overshoot), also when it changes on every drag event
  const follow = new Spring<[number, number]>(untrack(() => wanted), { stiffness: 0.15, damping: 0.77 });
  $effect(() => { follow.set(wanted, { instant: reduced() }); });
  const range = $derived<[number, number]>([follow.current[0], follow.current[1]]);
  $effect(() => { axis = range; });
  const shown = $derived(marks.filter((m) => m.db >= range[0] && m.db <= range[1]));
  // the boosts saved by Set by ear, as rings over the curves
  const dots = $derived(app.settings.groups.flatMap((g, ci) => g.enabled === false ? [] : (target?.points ?? []).flatMap((p) => {
    const boost = p.boosts[g.id];
    return Number.isFinite(boost) && p.levelDb >= range[0] && p.levelDb <= range[1] ? [{ id: g.id, name: g.name, ci, levelDb: p.levelDb, boost: boost! }] : [];
  })));
  // the boosts plotted in Set by ear, as filled dots, and the ones that are set but not plotted, as rings
  type Dot = { id: string; name: string; ci: number; levelDb: number; at: string; boost: number };
  const spread = (ps: { levelDb: number; name?: string; boosts: Record<string, number> }[]): Dot[] => app.settings.groups.flatMap((g, ci) => !ear?.groups.includes(g.id) ? [] : ps.flatMap((p) => {
    const boost = p.boosts[g.id];
    return Number.isFinite(boost) && p.levelDb >= range[0] - 0.01 && p.levelDb <= range[1] + 0.01 ? [{ id: g.id, name: g.name, ci, levelDb: p.levelDb, at: p.name || fmtLevel(p.levelDb), boost: boost! }] : [];
  }));
  const plotted = $derived(spread(ear?.points ?? []));
  const rings = $derived(spread(ear?.open ? [ear.open] : []));
  // the fit of the chosen curve type to the target result, dashed, for the groups of this profile that are on
  const fits = $derived(target && preview.showFit && !earInUse(target) ? earRows(target, preview.fitKind).flatMap((row) => {
    const ci = app.settings.groups.findIndex((g) => g.id === row.id);
    return ci < 0 || row.group?.enabled === false || !row.fit ? [] : [{ id: row.id, ci, ys: curves.levels.map((l) => earFitAt(row, l)) }];
  }) : []);
  const yWanted = $derived.by(() => dbScale([...curves.groups.flatMap((g) => g.ys), ...now.groups.map((g) => g.boostDb), ...fits.flatMap((f) => f.ys), ...dots.map((d) => d.boost), ...[...plotted, ...rings].map((d) => d.boost)]));
  let held = $state.raw<DbScale | null>(null); // the axis stays put while a dot is dragged
  const yr = $derived(held ?? yWanted);
  const x = (l: number) => X0 + ((l - range[0]) / (range[1] - range[0])) * PW;
  const y = (v: number) => T + PH - ((v - yr.low) / (yr.top - yr.low)) * PH;
  const yc = (v: number) => y(original.held ? 0 : v); // the curves are flat while the original is held; the axis stays
  const yt = $derived.by(() => { const a: number[] = []; for (let v = yr.low; v <= yr.top + 1e-6; v += yr.step) a.push(v); return a; });
  // ticks at round percent values, left to right, skipping any whose label would run into the last
  const xt = $derived.by(() => {
    const p0 = toPercent(range[0]), p1 = toPercent(range[1]), step = niceStep(p1 - p0, narrow ? 2 : 5), a: { x: number; text: string }[] = [];
    for (let v = Math.ceil(p0 / step - 1e-9) * step; v <= p1 + 1e-9; v += step) if (v > -1e-9) a.push({ x: x(fromPercent(v)), text: `${Math.round(v) + 0}%` });
    const out: typeof a = [];
    for (const t of a.sort((m, n) => m.x - n.x)) if (!out.length || t.x - out.at(-1)!.x >= 40) out.push(t);
    return out;
  });
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    if (ear) { if (!held) near(e.clientX - r.left); return; }
    hover = t >= 0 && t <= 1 ? Math.round(t * (N - 1)) : null;
  }
  // ----- Set by ear: the dots at one level are picked by the pointer or the focus; they then show their values and a cross -----
  let sel = $state<number | null>(null);
  function near(px: number) {
    const c = plotted.map((d) => ({ l: d.levelDb, off: Math.abs(x(d.levelDb) - px) })).sort((a, b) => a.off - b.off)[0];
    sel = c && c.off <= 18 ? c.l : null;
  }
  const picked = $derived(plotted.filter((d) => d.levelDb === sel));
  function grab(e: PointerEvent, d: Dot) {
    if (!ear?.ondrag || e.button !== 0) return;
    const el = e.currentTarget as SVGElement, off = y(d.boost) - e.clientY;
    held = yWanted; sel = d.levelDb;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => {
      const per = (yr.top - yr.low) / PH, v = yr.top - (m.clientY + off - T) * per;
      // a little past both ends, inside the margin: the scale takes its next step when the dot is let go, so nothing moves under the pointer
      const past = (T - 8) * per;
      ear?.ondrag?.(d.levelDb, d.id, Math.round(clamp(v, yr.low - past, yr.top + past) * 10) / 10);
    };
    el.onlostpointercapture = () => { el.onpointermove = null; held = null; };
  }
  function dotKey(e: KeyboardEvent, d: Dot) {
    const by = { ArrowUp: 0.1, ArrowDown: -0.1, PageUp: 1, PageDown: -1 }[e.key];
    if (by) ear?.ondrag?.(d.levelDb, d.id, Math.round((d.boost + by) * 10) / 10);
    else if (e.key === "Delete" || e.key === "Backspace") ear?.onremove?.(d.levelDb);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  // ----- nothing is boosted: the curves are grey, and the row above says why -----
  const off = $derived(offText());
  // the level of the preview's slider (or the playing volume), with its boosts
  const level = $derived(levelProp ?? previewLevel());
  const now = $derived({ groups: atLevel(level, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true }, override: ear ? player.boostOverride : null }).groups.map((g, ci) => ({ id: g.id, name: g.name, ci, boostDb: ear?.blind ? ear.curve(g.id, level) : g.boostDb })).filter((g) => !ear || ear.groups.includes(g.id)) });
  const nowX = $derived(x(clamp(level, range[0], range[1])));

  // the marker names under the axis
  const current = $derived(passedMark(shown.map((m) => m.db), level));
  const named = $derived(names ? fitNames(shown.map((m) => ({ name: m.name, at: x(m.db) })), current, X0 - 8, W, nameCut(W)) : []);
  const H = $derived(T + PH + 26 + (named.length ? (1 + Math.max(...named.map((n) => n.row))) * 18 + 2 : 0));
</script>

{#if head}<div class="head"><NumberRow {level} word={ear ? "Volume now" : "Volume"} groups={now.groups} secret={ear?.secret} /></div>{/if}
<div class="plot" class:off={!!off} bind:clientWidth={W} style:height="{H}px">
  <svg width={W} height={H} role={ear ? "group" : "img"} aria-label="Boost by volume" onpointermove={move} onpointerdown={move} onpointerleave={() => { hover = null; if (!held) sel = null; }}>
    {#each yt as v}
      <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid" class:zero={v === 0} />
      <text x={X0 - 8} y={y(v) + 4} text-anchor="end">{dbTick(v)}</text>
    {/each}
    <text x={X0 - 8} y={T - 10} text-anchor="end" class="dim">dB</text>
    {#each shown as m}<line x1={x(m.db)} x2={x(m.db)} y1={T} y2={T + PH} class="at" />{/each}
    {#each xt as v}
      <text x={v.x > W - 20 ? W - 1 : v.x} y={T + PH + 19} text-anchor={v.x > W - 20 ? "end" : "middle"}>{v.text}</text>
    {/each}
    {#each named as n (n.i)}<text x={n.x} y={T + PH + 40 + n.row * 18} text-anchor="middle" class:cur={n.i === current}>{n.text}</text>{/each}
    <line x1={nowX} x2={nowX} y1={T} y2={T + PH} class="now-line" />
    {#each curves.groups as g (g.id)}
      <path d={path(curves.levels.map(x), g.ys.map(yc))} class="line" class:faint={ear && !ear.points.length} stroke={groupColor(g.ci)} />
    {/each}
    {#each fits as f (f.id)}<path d={path(curves.levels.map(x), f.ys.map(y))} class="line fit" stroke={groupColor(f.ci)} />{/each}
    {#each dots as d}<circle cx={x(d.levelDb)} cy={y(d.boost)} r="6" fill="var(--bg1)" stroke={groupColor(d.ci)} stroke-width="2.5" class="ring" />{/each}
    {#if ear?.next != null && ear.next >= range[0] && ear.next <= range[1]}
      {@const nx = x(ear.next)}
      {#each curves.groups as g (g.id)}<circle cx={nx} cy={y(ear.curve(g.id, ear.next))} r="6" class="next" stroke={groupColor(g.ci)} />{/each}
    {/if}
    {#each now.groups as g}
      <circle cx={nowX} cy={yc(g.boostDb)} r="5" fill={groupColor(g.ci)} class="dot" />
    {/each}
    {#each rings as d (d.id)}<circle cx={x(d.levelDb)} cy={y(d.boost)} r="6" fill="var(--row-alt)" stroke={groupColor(d.ci)} stroke-width="2.5" />{/each}
    {#each plotted as d (d.id + d.levelDb)}
      {#if ear?.ondrag}
        <g class="grab" role="slider" tabindex="0" aria-orientation="vertical" aria-label={`${d.name} at ${d.at}`} aria-valuemin={-20} aria-valuemax={20} aria-valuenow={d.boost} aria-valuetext={`${sgn(d.boost)} dB`}
          onpointerdown={(e) => grab(e, d)} onkeydown={(e) => dotKey(e, d)} onfocus={() => (sel = d.levelDb)} onblur={() => (sel = null)}>
          <circle cx={x(d.levelDb)} cy={y(d.boost)} r="16" fill="transparent" />
          <circle cx={x(d.levelDb)} cy={y(d.boost)} r={sel === d.levelDb ? 8 : 7} fill={groupColor(d.ci)} class="dot" />
        </g>
      {:else}<circle cx={x(d.levelDb)} cy={y(d.boost)} r="6" fill={groupColor(d.ci)} class="dot" />{/if}
    {/each}
    {#if picked.length && sel !== null}
      {@const px = x(sel)}
      {@const top = Math.min(...picked.map((d) => y(d.boost)))}
      {@const flip = px > X0 + PW - 60}
      {#each picked as d (d.id)}<text x={flip ? px - 14 : px + 14} y={y(d.boost) + 4} class="val" text-anchor={flip ? "end" : "start"}>{sgn(d.boost)} dB</text>{/each}
      {#if ear?.onremove && !held}
        <!-- the table below has the same button for the keyboard, and Delete works on a dot -->
        <g class="rm" role="presentation" onpointerdown={(e) => { e.stopPropagation(); const l = sel!; sel = null; ear?.onremove?.(l); }}>
          <circle cx={px} cy={Math.max(T + 10, top - 27)} r="10" />
          <path d="M{px - 3.5} {Math.max(T + 10, top - 27) - 3.5}l7 7m0 -7l-7 7" />
        </g>
      {/if}
    {/if}
    {#if hover !== null}
      {@const hx = x(curves.levels[hover]!)}
      <line x1={hx} x2={hx} y1={T} y2={T + PH} class="cross" />
      {#each curves.groups as g}<circle cx={hx} cy={y(g.ys[hover]!)} r="4" fill={groupColor(g.ci)} />{/each}
    {/if}
  </svg>
  {#if hover !== null}
    {@const hx = x(curves.levels[hover]!)}
    {@const hl = curves.levels[hover]!}
    {@const near = dots.filter((d) => Math.abs(d.levelDb - hl) <= (range[1] - range[0]) / (N - 1)).sort((a, b) => Math.abs(a.levelDb - hl) - Math.abs(b.levelDb - hl))[0]}
    <div class="elev tipcard" style:left="{hx > W / 2 ? hx - 200 : hx + 12}px">
      <b>{fmtLevel(hl)}</b>
      {#each curves.groups as g}<span><i style:background={groupColor(g.ci)}></i><span class="nm">{g.name}</span><em>{sgn(g.ys[hover]!)} dB</em></span>{/each}
      {#if near}
        {#each dots.filter((d) => d.levelDb === near.levelDb) as d}<span><i style:background={groupColor(d.ci)}></i><span class="nm">{d.name} by ear</span><em>{sgn(d.boost)} dB</em></span>{/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .head { margin-bottom: 8px; }
  .plot { position: relative; width: 100%; min-width: 0; overflow: hidden; }
  svg { display: block; }
  .grid { stroke: var(--eq-grid); }
  .zero { stroke: color-mix(in srgb, var(--text2) 45%, transparent); }
  .at { stroke: color-mix(in srgb, var(--text2) 35%, transparent); stroke-dasharray: 2 4; }
  text { fill: var(--text2); font-size: 12px; }
  .dim { fill: var(--text-off); }
  .cur { fill: var(--text); font-weight: 500; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .fit { stroke-dasharray: 6 4; opacity: 0.85; }
  .now-line { stroke: var(--text); stroke-width: 1.5; }
  .dot { stroke: var(--bg1); stroke-width: 2; }
  .off :is(.line, .dot, .ring) { filter: grayscale(1); opacity: .45; }
  .faint { opacity: .45; }
  .next { fill: none; stroke-width: 1.5; stroke-dasharray: 3 3; }
  .grab { cursor: ns-resize; touch-action: none; outline: none; }
  .grab:focus-visible .dot { stroke: var(--toggled); }
  .val { fill: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; paint-order: stroke; stroke: var(--row-alt); stroke-width: 4px; pointer-events: none; }
  .rm { cursor: pointer; }
  .rm circle { fill: var(--secondary); }
  .rm:hover circle { fill: var(--secondary-hover); }
  .rm path { stroke: var(--text); stroke-width: 1.5; stroke-linecap: round; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .tipcard span { min-width: 0; display: flex; align-items: center; gap: 6px; }
  .tipcard .nm { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  .tipcard i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }
</style>
