<script lang="ts">
  // One small vertical gauge per volume group: how much gain the group applies right now (app.live).
  // 0 dB at the bottom, the largest group gain at the top; with a cut anywhere, 0 dB is the midline.
  import { app } from "../core";
  import { groupColor, sgn } from "../eq/util";
  import { tip } from "./ui/tip.svelte";

  // the group's full gain: the stored gain of its largest filter
  const fullOf = (fs: { gainDb: number; enabled?: boolean }[]) => fs.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
  const groups = $derived(app.settings.groups);
  const top = $derived(Math.max(1, ...groups.map((g) => Math.abs(fullOf(g.filters)))));
  const mid = $derived(groups.some((g) => fullOf(g.filters) < 0));
  const show = $derived(app.settings.eqEnabled && app.settings.volumeEqEnabled && groups.length > 0);

  const gauge = $derived(groups.map((g, i) => {
    const on = g.enabled !== false;
    const db = on ? (app.live.groups.find((r) => r.id === g.id)?.boostDb ?? 0) : 0;
    const f = Math.max(-1, Math.min(1, db / top)); // -1..1 of the scale
    const [from, to] = mid ? [Math.min(0, f) / 2 + 0.5, Math.max(0, f) / 2 + 0.5] : [0, Math.max(0, f)];
    return { id: g.id, on, color: groupColor(i), bottom: from * 100, height: (to - from) * 100, text: `${g.name}: ${on ? sgn(db) + " dB" : "off"}` };
  }));
</script>
{#if show}
  <div class="gauges" class:mid>
    {#each gauge as g (g.id)}
      <div class="g" class:off={!g.on} role="img" aria-label={g.text} use:tip={g.text}>
        <i style:background={g.color} style:bottom="{g.bottom}%" style:height="{g.height}%"></i>
      </div>
    {/each}
  </div>
{/if}
<style>
  .gauges { flex: none; display: flex; gap: 3px; height: 22px; margin: 4px 0 0 4px; }
  .g { position: relative; width: 6px; border-radius: 2px; background: var(--bg3, rgba(255, 255, 255, .1)); overflow: hidden; }
  .g.off { opacity: .4; }
  .g i { position: absolute; left: 0; right: 0; }
  .mid .g::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--border); }
</style>
