<script lang="ts">
  // The frequency response plot of the EQ tab and the preview: what is added filled in between the lines, hover dots and card, the names of the lines below.
  // Curves come in already normalised. Optional: curves that only widen the y axis.
  import { dbTick, PL, PR } from "./graphScale";
  import { fmt, logX, niceStep, path } from "./util";

  interface Line { key: string; name: string; ys: number[]; color: string; dash?: string; thin?: boolean }
  interface Area { key: string; color: string; from: number[]; to: number[] }
  let { freqs, lines, areas = [], yExtra = [], plotHeight = 280 }: {
    freqs: number[]; lines: Line[]; areas?: Area[]; yExtra?: number[][];
    plotHeight?: number;
  } = $props();

  const X0 = PL, T = 22, XAXIS = 26;
  let W = $state(700);
  const narrow = $derived(W < 480); // a phone: a shorter plot and fewer names on the axes
  const PW = $derived(Math.max(100, W - PL - PR));
  const PH = $derived(narrow ? Math.min(plotHeight, 210) : plotHeight);
  const H = $derived(T + PH + XAXIS);
  const bottom = $derived(T + PH);
  const xs = $derived(freqs.map((f) => logX(f, X0, PW)));
  const yr = $derived.by(() => {
    const all = [...lines.flatMap((l) => l.ys), ...yExtra.flat()].filter(Number.isFinite);
    const lo = all.length ? Math.min(...all) : 55, hi = all.length ? Math.max(...all) : 65;
    const step = niceStep(Math.max(10, hi - lo), 4);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const ticks = $derived.by(() => { const a: number[] = [], step = narrow ? yr.step * 2 : yr.step; for (let v = Math.ceil(yr.lo / step) * step; v <= yr.hi + 1e-6; v += step) a.push(v); return a; });
  const hz = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(1)} kHz` : `${Math.round(f)} Hz`);
  const axisHz = $derived(narrow ? [20, 100, 1000, 10000] : [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]);
  const BANDS = [["Bass", 20, 250], ["Mids", 250, 4000], ["Treble", 4000, 20000]] as const;
  const fill = (a: Area) => `${path(xs, a.from.map(y))}L${path([...xs].reverse(), a.to.map(y).reverse()).slice(1)}Z`;
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    hover = t >= 0 && t <= 1 ? Math.round(t * (freqs.length - 1)) : null;
  }
</script>

<div class="plot" bind:clientWidth={W}>
  <svg width={W} height={H} role="img" aria-label="Frequency response" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each ticks as v}
      <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid" />
      <text x={X0 - 8} y={y(v) + 4} text-anchor="end">{v < 0 ? dbTick(+v.toFixed(1)) : +v.toFixed(1)}</text>
    {/each}
    <text x={X0 - 8} y={T - 10} text-anchor="end" class="dim">dB</text>
    {#each [100, 1000, 10000] as f}<line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={bottom} class="grid" />{/each}
    {#each axisHz as f}
      <text x={f === 20000 ? W - 1 : logX(f, X0, PW)} y={bottom + 19} text-anchor={f === 20000 ? "end" : "middle"}>{narrow && f === 20 ? "20" : hz(f)}</text>
    {/each}
    {#each areas as a (a.key)}<path d={fill(a)} fill={a.color} class="area" />{/each}
    {#each BANDS as [name, a, b]}<text x={(logX(a, X0, PW) + logX(b, X0, PW)) / 2} y={bottom - 10} text-anchor="middle" class="dim band">{name}</text>{/each}
    <!-- the first line is drawn last, on top -->
    {#each [...lines].reverse() as l (l.key)}
      <path d={path(xs, l.ys.map(y))} class="line" class:thin={l.thin} stroke={l.color} stroke-dasharray={l.dash} />
    {/each}
    {#if hover !== null}
      <line x1={xs[hover]} x2={xs[hover]} y1={T} y2={bottom} class="cross" />
      {#each lines as l (l.key)}<circle cx={xs[hover]} cy={y(l.ys[hover]!)} r="4" fill={l.color} />{/each}
    {/if}
  </svg>
  <div class="legend">
    {#each lines as l (l.key)}<span><svg width="18" height="8" aria-hidden="true"><path d="M0 4H18" class="line" class:thin={l.thin} stroke={l.color} stroke-dasharray={l.dash} /></svg>{l.name}</span>{/each}
  </div>
  {#if hover !== null}
    <div class="elev tipcard" style:left="{xs[hover]! > W / 2 ? xs[hover]! - 200 : xs[hover]! + 12}px">
      <b>{hz(freqs[hover]!)}</b>
      {#each lines as l (l.key)}<span><i style:background={l.color}></i>{l.name}<em>{fmt(l.ys[hover]!, 1)} dB</em></span>{/each}
    </div>
  {/if}
</div>

<style>
  .plot { position: relative; width: 100%; min-width: 0; overflow: hidden; }
  svg { display: block; }
  .grid { stroke: var(--eq-grid); }
  text { fill: var(--text2); font-size: 12px; }
  .dim { fill: var(--text-off); }
  .band { paint-order: stroke; stroke: var(--row-alt); stroke-width: 4px; }
  .area { opacity: .32; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .line.thin { stroke-width: 1.5; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .tipcard span, .legend span { display: flex; align-items: center; gap: 6px; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; padding-left: 34px; margin-top: 6px; font-size: 12px; color: var(--text2); }
  .tipcard i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }
</style>
