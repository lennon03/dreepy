<script lang="ts">
  // One small vertical gauge per volume group: how much gain the group applies right now (app.live).
  // 0 dB at the bottom, the largest group gain at the top; with a cut anywhere, 0 dB is the midline.
  import { app } from "../core";
  import { groupColor, sgn } from "../eq/util";
  import { fillTo } from "../motion";
  import { fill, liveDb, scale } from "./gauges.svelte";
  import { tip } from "./ui/tip.svelte";

  const groups = $derived(app.settings.groups);
  const sc = $derived(scale());
  const show = $derived(app.settings.eqEnabled && app.settings.volumeEqEnabled && groups.length > 0);

  const gauge = $derived(groups.map((g, i) => {
    const on = g.enabled !== false, db = liveDb(g);
    return { id: g.id, on, color: groupColor(i), ...fill(db, sc), text: `${g.name}: ${on ? sgn(db) + " dB" : "off"}` };
  }));
</script>
{#if show}
  <div class="gauges" class:mid={sc.mid}>
    {#each gauge as g (g.id)}
      <div class="g" class:off={!g.on} role="img" aria-label={g.text} use:tip={g.text}>
        <i style:background={g.color} use:fillTo={g}></i>
      </div>
    {/each}
  </div>
{/if}
<style>
  .gauges { flex: none; display: flex; gap: 3px; height: 22px; }
  .g { position: relative; width: 6px; border-radius: 2px; background: var(--bg3, rgba(255, 255, 255, .1)); overflow: hidden; }
  .g.off { opacity: .4; }
  .g i { position: absolute; left: 0; right: 0; }
  .mid .g::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--border); }
</style>
