<script lang="ts">
  import { flatAt } from "../../shared/math";
  import { app } from "../core";
  import { atLevel, groupColor, fmt, fmtLevel, levelRange, marksOf, niceStep, path } from "./util";

  const H = 380, X0 = 36, T = 12, PH = 312;
  let W = $state(700);
  const PW = $derived(Math.max(100, W - X0 - 14));
  const N = 61;

  // Always shows the curves, even when volume EQ is switched off. Same computeLevel as the audio.
  const curves = $derived.by(() => {
    const [lo, hi] = range;
    const s = { ...app.settings, eqEnabled: true, volumeEqEnabled: true };
    const levels = Array.from({ length: N }, (_, i) => lo + ((hi - lo) * i) / (N - 1));
    const results = levels.map((l) => atLevel(l, { settings: s }));
    return { levels, groups: app.settings.groups.map((g, gi) => ({ id: g.id, name: g.name, ys: results.map((r) => r.groups[gi]?.boostDb ?? 0) })) };
  });
  const marks = $derived(app.settings.hearingRange ? marksOf(app.settings.hearingRange) : []);
  // the markers of "My range" are always on the chart
  const range = $derived.by<[number, number]>(() => {
    const [lo, hi] = levelRange(), at = marks.map((m) => m.db);
    return [Math.min(lo, ...at.map((v) => v - 3)), Math.max(hi, ...at.map((v) => v + 3))];
  });
  const yr = $derived.by(() => {
    const all = [0, ...curves.groups.flatMap((g) => g.ys)].filter(Number.isFinite);
    const lo = Math.min(...all), hi = Math.max(...all);
    const step = niceStep(hi - lo || 4, 4);
    return { lo: Math.floor(lo / step) * step, hi: Math.max(Math.ceil(hi / step) * step, step), step };
  });
  const x = (l: number) => X0 + ((l - range[0]) / (range[1] - range[0])) * PW;
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const yt = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const xt = $derived.by(() => { const a: number[] = []; for (let v = Math.ceil(range[0] / 10) * 10; v <= range[1]; v += 10) a.push(v); return a; });
  const flat = $derived(flatAt(app.settings));
  const live = $derived(app.live);

  const SHADE_DB = 2.5; // how far to each side a marker's colour reaches, at most half way to the next marker
  const shades = $derived(marks.map((m, i) => {
    const reach = (other: number) => Math.min(SHADE_DB, Math.abs(m.db - (marks[other]?.db ?? Infinity)) / 2);
    const px = PW / (range[1] - range[0]);
    return { ...m, left: reach(i - 1) * px, right: reach(i + 1) * px };
  }));
  // names at the top, on a lower line when they would run into each other
  const named = $derived.by(() => {
    const ends: number[] = [];
    return marks.map((m) => {
      const half = m.name.length * 3.3;
      const cx = Math.min(X0 + PW - half, Math.max(X0 + half, x(m.db)));
      let row = ends.findIndex((end) => end + 6 <= cx - half);
      if (row < 0) row = ends.length;
      ends[row] = cx + half;
      return { ...m, cx, row };
    });
  });
</script>

<div class="plot" bind:clientWidth={W}><svg width={W} height={H} role="img" aria-label="Boost by volume">
  <defs>
    {#each marks as m}
      <!-- solid next to the marker, then fading out sideways -->
      <linearGradient id="left-{m.key}">
        <stop offset="0" stop-color={m.color} stop-opacity="0" />
        <stop offset=".6" stop-color={m.color} stop-opacity=".55" />
        <stop offset="1" stop-color={m.color} stop-opacity=".55" />
      </linearGradient>
      <linearGradient id="right-{m.key}">
        <stop offset="0" stop-color={m.color} stop-opacity=".55" />
        <stop offset=".4" stop-color={m.color} stop-opacity=".55" />
        <stop offset="1" stop-color={m.color} stop-opacity="0" />
      </linearGradient>
    {/each}
  </defs>
  <svg x={X0} y={T} width={PW} height={PH}>
    {#each shades as m}
      {@const at = x(m.db) - X0}
      <rect x={at - m.left} width={m.left} height={PH} fill="url(#left-{m.key})" />
      <rect x={at} width={m.right} height={PH} fill="url(#right-{m.key})" />
      <line x1={at} x2={at} y1="0" y2={PH} class="at" stroke={m.color} />
    {/each}
  </svg>
  {#each yt as v}
    <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class={v === 0 ? "zero" : "grid"} />
    <text x={X0 - 6} y={y(v) + 4} class="ax" text-anchor="end">{+v.toFixed(1)}</text>
  {/each}
  {#each xt as v}
    <text x={x(v)} y={T + PH + 16} class="ax" text-anchor="middle">{v}</text>
  {/each}
  <text x={X0 + PW / 2} y={H - 10} class="ax" text-anchor="middle">Level at the ear (dB). Flat at {fmt(flat, 0)}; louder than that adds nothing.</text>
  <line x1={x(flat)} x2={x(flat)} y1={T} y2={T + PH} class="flat" />
  {#each curves.groups as g, i}
    <path d={path(curves.levels.map(x), g.ys.map(y))} class="line" stroke={groupColor(i)} />
  {/each}
  {#each named as m}
    <text x={m.cx} y={T + 12 + m.row * 15} class="mk" fill={m.color} text-anchor="middle">{m.name}</text>
  {/each}
  {#each live.groups as g, i}
    {@const cx = Math.min(X0 + PW, Math.max(X0, x(live.levelDb)))}
    <circle cx={cx} cy={y(g.boostDb)} r="5" fill={groupColor(i)} class="dot" />
  {/each}
</svg></div>
<div class="legend">
  {#each app.settings.groups as g, i}
    <span><i style:background={groupColor(i)}></i>{g.name}</span>
  {/each}
  <span class="grow"></span>
  <span class="num">{[`Now ${fmtLevel(live.levelDb)}`, ...live.groups.map((g) => `${g.name} ${fmt(g.boostDb, 2)} dB`)].join(", ")}</span>
</div>

<style>
  .plot { border-radius: 6px; background: var(--bg2); overflow: hidden; }
  svg { display: block; }
  .grid { stroke: var(--eq-grid); }
  .zero { stroke: var(--secondary-hover); }
  .at { stroke-dasharray: 3 4; }
  .flat { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .ax { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .mk { font-size: 12px; font-weight: 600; paint-order: stroke; stroke: var(--bg2); stroke-width: 3px; }
  .dot { stroke: var(--bg2); stroke-width: 2; }
  .legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; font-size: 12px; color: var(--text2); }
  .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .grow { flex: 1; }
  .num { color: var(--text); }
</style>
