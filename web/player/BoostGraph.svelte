<script lang="ts">
  // What the volume boost adds or takes away, over the frequencies. The line of no change stays in one place and the dB scale is fixed;
  // it grows for a boost that needs more and goes back only after a while. Each part is filled in the colour of the group that does
  // most there.
  import { untrack } from "svelte";
  import type { Curve } from "./boost";

  /** `off`: a flat line and these words. */
  let { curves, off = "" }: { curves: Curve[]; off?: string } = $props();

  const id = $props.id();
  const BASE = 68, TOP = 4, FULL = 12, STEP = 6; // BASE, TOP: % from the top; FULL: dB between them
  const total = $derived(curves[0] && !off ? curves[0].db.map((_, i) => curves.reduce((a, c) => a + c.db[i]!, 0)) : []);
  /** The dB the scale must reach, above the line and (in the smaller room under it) below. */
  const need = $derived.by(() => {
    const up = Math.max(0, ...total), down = Math.max(0, ...total.map((d) => -d));
    return Math.max(FULL, Math.ceil(Math.max(up, (down * (BASE - TOP)) / (100 - BASE - TOP)) / STEP - 0.01) * STEP);
  });
  let span = $state(untrack(() => need));
  $effect(() => {
    const to = need;
    if (to >= untrack(() => span)) { span = to; return; }
    const timer = setTimeout(() => (span = to), 4000);
    return () => clearTimeout(timer);
  });

  const x = (i: number) => (i / (total.length - 1)) * 100;
  const line = $derived(total.length ? "M" + total.map((d, i) => `${x(i).toFixed(2)} ${(BASE - (d / span) * (BASE - TOP)).toFixed(2)}`).join("L") : `M0 ${BASE}H100`);
  /** The groups' colours along the frequencies, each weighed by how much it does there. */
  const stops = $derived.by(() => {
    const rgb = curves.map((c) => [1, 3, 5].map((i) => parseInt(c.color.slice(i, i + 2), 16)));
    return total.flatMap((_, i) => {
      if (i % 2) return [];
      const w = curves.map((c) => Math.abs(c.db[i]!) ** 4), sum = w.reduce((a, b) => a + b, 0);
      const mix = [0, 1, 2].map((k) => Math.round(sum > 1e-9 ? w.reduce((a, v, j) => a + v * rgb[j]![k]!, 0) / sum : rgb[0]![k]!));
      return [{ at: x(i), color: `rgb(${mix.join(" ")})` }];
    });
  });
</script>
<div class="graph">
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {#if total.length}
      <linearGradient {id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0">
        {#each stops as s (s.at)}<stop offset="{s.at}%" stop-color={s.color} />{/each}
      </linearGradient>
      <path class="area" d="{line}L100 {BASE}H0Z" fill="url(#{id})" />
    {/if}
    <path class="zero" d="M0 {BASE}H100" />
    <path class="line" d={line} />
  </svg>
  {#if off}<span>{off}</span>{/if}
</div>
<style>
  .graph { position: relative; width: 100%; height: 100%; }
  svg { display: block; width: 100%; height: 100%; overflow: visible; }
  path { vector-effect: non-scaling-stroke; }
  .area { opacity: .75; }
  .zero { stroke: #ffffff40; stroke-width: 1; }
  .line { fill: none; stroke: var(--text); stroke-width: 1.5; stroke-linejoin: round; }
  span { position: absolute; left: 0; right: 0; bottom: 40%; text-align: center; font-size: 12px; line-height: 16px; color: var(--text2); }
</style>
