<script lang="ts">
  // The frequency response plot of the EQ tab and the preview: dashed grid, floating legend, hover dots and card.
  // Curves come in already normalised. Optional: curves that only widen the y axis, and a strip of difference from target below.
  import { fmt, logX, niceStep, path, sgn } from "./util";

  interface Line { key: string; name: string; ys: number[]; color: string; dash: string }
  interface Row { name: string; ys: number[]; color?: string } // extra values in the hover card, shown with a sign
  let { freqs, lines, yExtra = [], plotHeight, diff, rows = [] }: {
    freqs: number[]; lines: Line[]; yExtra?: number[][];
    /** A fixed height for the main plot; without it the graph fills its parent. */
    plotHeight?: number;
    /** Difference from target, with the largest distance from 0 the strip has to hold. */
    diff?: { ys: number[] | null; limit: number };
    rows?: Row[];
  } = $props();

  const X0 = 52, T = 12, XAXIS = 28, GAP = 30, H2 = 64;
  let W = $state(700), measured = $state(300);
  const PW = $derived(Math.max(100, W - X0 - 24));
  const H = $derived(plotHeight === undefined ? measured : T + plotHeight + (diff ? GAP + H2 : 0) + XAXIS);
  const PH = $derived(plotHeight ?? Math.max(60, H - T - XAXIS));
  const T2 = $derived(T + PH + GAP); // top of the difference strip
  const bottom = $derived(diff ? T2 + H2 : T + PH); // end of everything the grid covers
  const xs = $derived(freqs.map((f) => logX(f, X0, PW)));
  const yr = $derived.by(() => {
    const all = [...lines.flatMap((l) => l.ys), ...yExtra.flat()].filter(Number.isFinite);
    const lo = all.length ? Math.min(...all) : 55, hi = all.length ? Math.max(...all) : 65;
    const step = niceStep(Math.max(10, hi - lo), 4);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const y2 = (v: number) => T2 + H2 / 2 - (v / (diff?.limit || 1)) * (H2 / 2);
  const ticks = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const hz = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(1)}kHz` : `${Math.round(f)}Hz`);
  const MINOR = [30, 40, 60, 70, 80, 90, 300, 400, 600, 700, 800, 900, 3000, 4000, 6000, 7000, 8000, 9000];
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    hover = t >= 0 && t <= 1 ? Math.round(t * (freqs.length - 1)) : null;
  }
</script>

<div class="plot" class:fill={plotHeight === undefined} style:height={plotHeight === undefined ? undefined : `${H}px`} bind:clientWidth={W} bind:clientHeight={measured}>
  <svg width={W} height={H} role="img" aria-label="Frequency response" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each ticks as v}
      <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid dash" />
      <text x={X0 - 8} y={y(v) + 4} text-anchor="end">+{+v.toFixed(1)}dB</text>
    {/each}
    {#each MINOR as f}<line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={T + PH} class="grid dash minor" />{/each}
    {#each [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] as f}
      <line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={bottom} class="grid" />
      <text x={logX(f, X0, PW)} y={bottom + 20} text-anchor="middle">{hz(f)}</text>
    {/each}
    {#each lines as l (l.key)}
      <path d={path(xs, l.ys.map(y))} class="line" stroke={l.color} stroke-dasharray={l.dash} />
    {/each}
    {#if diff}
      {#each [diff.limit, 0, -diff.limit] as v}
        <line x1={X0} x2={X0 + PW} y1={y2(v)} y2={y2(v)} class="grid dash" />
        <text x={X0 - 8} y={y2(v) + 4} text-anchor="end">{v > 0 ? "+" : v < 0 ? "-" : ""}{+Math.abs(v).toFixed(1)}dB</text>
      {/each}
      <text x={X0 + 4} y={T2 - 8}>Difference from target (dB)</text>
      {#if diff.ys}<path d={path(xs, diff.ys.map(y2))} class="line" stroke="var(--eq-band)" stroke-width="1.5" />{/if}
    {/if}
    {#if hover !== null}
      <line x1={xs[hover]} x2={xs[hover]} y1={T} y2={bottom} class="cross" />
      {#each lines as l (l.key)}<circle cx={xs[hover]} cy={y(l.ys[hover]!)} r="4" fill={l.color} />{/each}
      {#if diff?.ys}<circle cx={xs[hover]} cy={y2(diff.ys[hover]!)} r="4" fill="var(--eq-band)" />{/if}
    {/if}
  </svg>
  <div class="elev legend" style:bottom="{H - T - PH + 8}px">
    {#each lines as l (l.key)}<span><i style:background={l.color}></i>{l.name}</span>{/each}
  </div>
  {#if hover !== null}
    <div class="elev tipcard" style:left="{xs[hover]! > W / 2 ? xs[hover]! - 200 : xs[hover]! + 12}px">
      <b>{hz(freqs[hover]!)}</b>
      {#each lines as l (l.key)}<span><i style:background={l.color}></i>{l.name}<em>{fmt(l.ys[hover]!, 1)} dB</em></span>{/each}
      {#each rows as r (r.name)}<span><i style:background={r.color ?? "transparent"}></i>{r.name}<em>{sgn(r.ys[hover]!)} dB</em></span>{/each}
    </div>
  {/if}
</div>

<style>
  .plot { position: relative; width: 100%; min-width: 0; overflow: hidden; }
  .fill { flex: 1 0 340px; max-width: 1100px; align-self: center; }
  svg { position: absolute; inset: 0; display: block; }
  .grid { stroke: var(--eq-grid); }
  .dash { stroke-dasharray: 5 5; }
  .minor { opacity: .6; }
  text { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .tipcard span, .legend span { display: flex; align-items: center; gap: 6px; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  .legend { position: absolute; left: 64px; display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .legend i, .tipcard i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }
</style>
