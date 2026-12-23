<script lang="ts">
  // The equalizer's filters, open in place on the Sound page: what each one is, and its switch. Everything else is on the Equalizer page.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { openEntry } from "./entries";
  import { change, filtersOf, formatDb, formatHz, KIND_ICON, KINDS } from "./util";

  const bands = $derived(filtersOf("fixed"));
  const off = $derived(!app.settings.eqEnabled || !app.settings.fixedEnabled);
  const toggle = (i: number) => change("fixed", (l) => { const f = l[i]; if (!f) return; if (f.enabled === false) delete f.enabled; else f.enabled = false; });
  const kind = (t?: string) => KINDS.find(([k]) => k === (t ?? "pk")) ?? KINDS[0];
</script>

<div class="bands">
  {#each bands as b, i}
    {@const [k, name] = kind(b.type)}
    <div class="band" class:off={off || b.enabled === false}>
      <svg width="18" height="14" viewBox="0 0 18 14" role="img" aria-label={name}><path d={KIND_ICON[k]} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
      <span class="hz">{formatHz(b.freq)}</span>
      <span class="g">{formatDb(b.gainDb)}</span>
      <Switch label="{name}, {formatHz(b.freq)}" checked={b.enabled !== false} onchange={() => toggle(i)} />
    </div>
  {:else}
    <p>No filters.</p>
  {/each}
  <div class="acts"><button class="btn lg minimal" onclick={() => openEntry("peq")}>Full equalizer<Icon name="chevron-right" size={14} /></button></div>
</div>

<style>
  .bands { display: flex; flex-direction: column; padding: 0 16px 12px 50px; font-variant-numeric: tabular-nums; }
  .band { display: flex; align-items: center; gap: 12px; min-height: 36px; }
  .band.off > :is(svg, span) { color: var(--text-off); }
  svg { flex: none; color: var(--text2); }
  .hz { flex: 1; min-width: 0; }
  .g { flex: none; width: 5em; text-align: right; color: var(--text2); }
  p { color: var(--text2); }
  .acts { display: flex; justify-content: flex-end; margin-top: 6px; }
  @media (max-width: 480px) { .bands { padding-left: 16px; } }
</style>
