<script lang="ts" module>
  // The gain of the group's strongest filter; the others keep their share of it. Kept while the slider moves, so 0 and rounding lose nothing.
  const shares = new Map<string, { wrote: string; of: number[]; sign: number }>();
</script>
<script lang="ts">
  // One slider of a volume group's boost: on the Sound page and on the Volume boost page.
  import { boostAmountOf } from "../../shared/math";
  import { foldAmount } from "../../shared/profiles";
  import type { VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import Slider from "../player/ui/Slider.svelte";
  import { MAX_GAIN, sgn } from "./util";

  let { g, disabled = false }: { g: VolumeGroup; disabled?: boolean } = $props();
  const strongest = () => g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
  const gains = () => JSON.stringify(g.filters.map((f) => f.gainDb));
  function shareOf() {
    const had = shares.get(g.id), big = strongest();
    if (had?.wrote === gains()) return had;
    return { wrote: "", of: g.filters.map((f) => (big ? f.gainDb / big : 1)), sign: big < 0 ? -1 : 1 };
  }
  // what is heard: an amount an older version left in effect counts, until the first move folds it in
  const value = $derived(+(strongest() * boostAmountOf(app.settings)).toFixed(1) + 0);
  const cut = $derived(shareOf().sign < 0);
  function set(v: number) {
    foldAmount(app.settings, true);
    const k = shareOf();
    g.filters.forEach((f, i) => (f.gainDb = Math.min(MAX_GAIN, Math.max(-MAX_GAIN, Math.round(v * k.of[i]! * 10) / 10)) + 0));
    shares.set(g.id, { ...k, wrote: gains() });
  }
</script>

<div>
  <Slider label={`${g.name} boost`} min={cut ? -MAX_GAIN : 0} max={cut ? 0 : MAX_GAIN} step={0.1} {value} text={`${sgn(value)} dB`} disabled={disabled || !g.filters.length} oninput={set} />
  <output>{sgn(value)} dB</output>
</div>

<style>
  div { display: flex; align-items: center; gap: 12px; min-width: 0; }
  output { flex: none; width: 60px; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
</style>
