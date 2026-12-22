<script lang="ts">
  // The equalizer's bands, open in place on the Sound page: frequency and gain. Width, type and the rest are on the Equalizer page.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import Range from "../ui/Range.svelte";
  import { openEntry } from "./entries";
  import { removeFilter } from "./remove";
  import { change, clamp, filtersOf, formatDb, MAX_FILTERS, MAX_FREQ, MAX_GAIN, MIN_FREQ } from "./util";

  const bands = $derived(filtersOf("fixed"));
  const off = $derived(!app.settings.eqEnabled || !app.settings.fixedEnabled);
  const gain = (i: number, v: number) => change("fixed", (l) => { if (l[i]) l[i]!.gainDb = clamp(Math.round(v * 10) / 10, -MAX_GAIN, MAX_GAIN); });
  function freq(i: number, el: HTMLInputElement) {
    const v = +el.value;
    if (el.value.trim() && Number.isFinite(v)) change("fixed", (l) => { if (l[i]) l[i]!.freq = clamp(v, MIN_FREQ, MAX_FREQ); });
    el.value = String(bands[i]?.freq ?? "");
  }
  const add = () => change("fixed", (l) => { if (l.length < MAX_FILTERS) l.push({ freq: 1000, q: 1, gainDb: 0 }); });
</script>

<div class="bands">
  {#each bands as b, i}
    <div class="band" class:off={off || b.enabled === false}>
      <input class="input hz" type="number" min={MIN_FREQ} max={MAX_FREQ} value={b.freq} aria-label="Band {i + 1} frequency, Hz" onchange={(e) => freq(i, e.currentTarget)} />
      <span class="u">Hz</span>
      <div class="grow"><Range label="Band {i + 1} gain" value={b.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} from={0} text={formatDb(b.gainDb)} oninput={(v) => gain(i, v)} /></div>
      <output>{formatDb(b.gainDb)}</output>
      <button class="x" aria-label="Remove band {i + 1}" onclick={() => removeFilter("fixed", i)}><Icon name="x" size={16} /></button>
    </div>
  {/each}
  <div class="acts">
    <button class="btn lg" disabled={bands.length >= MAX_FILTERS} onclick={add}><Icon name="plus" size={14} />Add band</button>
    <button class="btn lg minimal" onclick={() => openEntry("peq")}>Full equalizer<Icon name="chevron-right" size={14} /></button>
  </div>
</div>

<style>
  .bands { display: flex; flex-direction: column; gap: 6px; padding: 0 16px 14px; }
  .band { display: flex; align-items: center; gap: 10px; min-height: 40px; }
  .band.off > :is(.grow, output) { opacity: .55; }
  .hz { flex: none; width: 74px; min-height: 32px; -moz-appearance: textfield; appearance: textfield; }
  .hz::-webkit-inner-spin-button { display: none; }
  .u { color: var(--text2); }
  .grow { flex: 1; min-width: 40px; }
  output { flex: none; width: 4.4em; text-align: right; color: var(--text2); white-space: nowrap; }
  .x { flex: none; display: flex; padding: 6px; border-radius: 6px; }
  .x:hover { background: var(--bg3); }
  .acts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: 4px; }
</style>
