<script lang="ts">
  // One small vertical gauge per volume group: how much gain the group applies right now (gauges.svelte.ts).
  import { app } from "../core";
  import { nav } from "./nav.svelte";
  import { bit } from "../core/output.svelte";
  import { groupColor } from "../eq/util";
  import { fillTo } from "../motion";
  import { gauge, hasCut } from "./gauges.svelte";
  import { tip } from "./ui/tip.svelte";

  const groups = $derived(app.settings.groups);
  const mid = $derived(hasCut());
  const show = $derived(app.settings.eqEnabled && app.settings.volumeEqEnabled && groups.length > 0 && !nav.bigGainBars && !bit.using);

  const gauges = $derived(groups.map((g, i) => ({ id: g.id, color: groupColor(i), ...gauge(g, mid) })));
</script>
{#if show}
  <div class="gauges" class:mid>
    {#each gauges as g (g.id)}
      <div class="g" class:off={!g.on} role="img" aria-label={g.text} use:tip={g.text}>
        <i style:background={g.color} use:fillTo={g}></i>
      </div>
    {/each}
  </div>
{/if}
<style>
  .gauges { flex: none; display: flex; gap: 3px; height: 22px; }
  @media (max-width: 400px) { .gauges { display: none; } }
  .g { position: relative; width: 6px; border-radius: 2px; background: var(--bg3, rgba(255, 255, 255, .1)); overflow: hidden; }
  .g.off { opacity: .4; }
  .g i { position: absolute; left: 0; right: 0; min-height: 2px; }
  .mid .g::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--border); }
</style>
