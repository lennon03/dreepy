<script lang="ts">
  // The sidebar's gain card: one read-only vertical bar per volume group, filled with the gain the group applies right now (gauges.svelte.ts).
  // The name and numbers show on hover.
  import { app } from "../core";
  import { groupColor } from "../eq/util";
  import { fillTo } from "../motion";
  import { gauge, hasCut } from "./gauges.svelte";
  import { tip } from "./ui/tip.svelte";

  const groups = $derived(app.settings.groups);
  const mid = $derived(hasCut());
  const zero = $derived({ bottom: mid ? 50 : 0, height: 0 });
</script>
<div class="gb">
  {#if groups.length === 0}
    <p>No volume groups yet. Add one in the equalizer.</p>
  {:else}
    <div class="bars">
      {#each groups as g, i (g.id)}
        {@const b = gauge(g, mid)}
        <div class="col" class:off={!b.on} role="img" aria-label={b.text} use:tip={b.text}>
          <div class="bar" class:mid>
            <i style:background={groupColor(i)} use:fillTo={{ bottom: b.bottom, height: b.height, from: zero }}></i>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
<style>
  .gb { flex: none; display: flex; height: clamp(90px, 28vh, 200px); margin-top: 6px; padding: 8px; }
  p { margin: auto; font-size: 11px; color: var(--text2); text-align: center; }
  .bars { flex: 1; display: flex; justify-content: center; gap: 16px; min-width: 0; }
  .col { flex: 0 1 44px; min-width: 0; display: flex; flex-direction: column; align-items: center; }
  .col.off { opacity: .45; }
  .bar { position: relative; flex: 1; width: 100%; max-width: 28px; min-height: 24px; border-radius: 4px; background: var(--bg3, rgba(255, 255, 255, .1)); overflow: hidden; }
  i { position: absolute; left: 0; right: 0; min-height: 3px; } /* at 0 dB a line of the colour stays */
  .mid::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--border); }
</style>
