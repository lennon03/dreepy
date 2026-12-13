<script lang="ts">
  // The sidebar's gain card: one read-only vertical bar per volume group, filled with the gain the group applies right now (app.live).
  // 0 dB at the bottom, the largest group gain at the top; with a cut anywhere, 0 dB is the midline.
  import { app } from "../core";
  import { groupColor, sgn } from "../eq/util";
  import { fillTo } from "../motion";
  import { fill, fullOf, liveDb, scale } from "./gauges.svelte";
  import { tip } from "./ui/tip.svelte";

  const groups = $derived(app.settings.groups);
  const sc = $derived(scale());
  const zero = $derived(fill(0, sc));
</script>
<div class="gb">
  {#if groups.length === 0}
    <p>No volume groups yet. Add one in the equalizer.</p>
  {:else}
    <div class="bars">
      {#each groups as g, i (g.id)}
        {@const on = g.enabled !== false}
        {@const live = liveDb(g)}
        {@const text = `${g.name}: ${on ? `now ${sgn(live)} dB of ${sgn(fullOf(g.filters))} dB` : "off"}`}
        <div class="col" class:off={!on} role="img" aria-label={text} use:tip={text}>
          <div class="val">{sgn(live)}</div>
          <div class="bar" class:mid={sc.mid}>
            <i style:background={groupColor(i)} use:fillTo={{ ...fill(live, sc), from: zero }}></i>
          </div>
          <div class="name">{g.name}</div>
        </div>
      {/each}
    </div>
  {/if}
</div>
<style>
  .gb { flex: none; display: flex; height: clamp(90px, 28vh, 200px); margin-top: 6px; padding: 8px; border-radius: 8px; background: var(--bg2); }
  p { margin: auto; font-size: 11px; color: var(--text2); text-align: center; }
  .bars { flex: 1; display: flex; justify-content: center; gap: 16px; min-width: 0; }
  .col { flex: 0 1 44px; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .col.off { opacity: .45; }
  .val, .name { flex: none; max-width: 100%; font-size: 10px; line-height: 12px; color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: center; }
  .val { font-variant-numeric: tabular-nums; }
  .bar { position: relative; flex: 1; width: 100%; max-width: 28px; min-height: 24px; border-radius: 4px; background: var(--bg3, rgba(255, 255, 255, .1)); overflow: hidden; }
  i { position: absolute; left: 0; right: 0; }
  .mid::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--border); }
</style>
