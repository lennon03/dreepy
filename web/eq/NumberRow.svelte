<script lang="ts">
  // The one row of numbers above a graph: the volume, then each group with its colour, name and boost there; or why nothing is boosted.
  import { app } from "../core";
  import { original } from "../core/original.svelte";
  import { signed } from "./graphScale";
  import { atLevel, fmtLevel, groupColor, offText } from "./util";

  // `groups`: what the graph draws there; without it, the boosts in use at `level` (or `override`, as ResponseGraph takes it).
  // `secret`: names only, while A and B are being compared.
  let { level, word = "Volume", groups, override = null, secret = false }: {
    level: number; word?: string; groups?: { id: string; name: string; ci: number; boostDb: number }[];
    override?: Record<string, number> | null; secret?: boolean;
  } = $props();
  const off = $derived(offText());
  const rows = $derived(groups ?? atLevel(level, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true }, override }).groups.map((g, ci) => ({ id: g.id, name: g.name, ci, boostDb: g.boostDb })));
</script>

<div class="numbers">
  <strong>{word} {fmtLevel(level)}</strong>
  {#if off}<span class="off" role="status">{off}</span>
  {:else}
    {#each rows as g (g.id)}<span class="g"><i style:background={groupColor(g.ci)}></i><span class="nm" title={g.name}>{g.name}</span>{#if !secret}<b>{signed(original.held ? 0 : g.boostDb)} dB</b>{/if}</span>{/each}
  {/if}
</div>

<style>
  .numbers { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; min-width: 0; max-width: 100%; font-size: 14px; line-height: 20px; }
  strong { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .g { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
  i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
  .nm { max-width: 170px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text2); }
  b { flex: none; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .off { color: var(--text2); }
  @media (max-width: 700px) { strong { width: 100%; } }
</style>
