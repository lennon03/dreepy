<script lang="ts">
  import { BOOST_CURVES, curveInfo, type ParamSpec } from "../../shared/boostcurves";
  import { flatAt } from "../../shared/math";
  import type { CurveKind, Filter, FilterType as FType, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import EqProfileBar from "./EqProfileBar.svelte";
  import { fullLevelOf, fullMarkOf, setFullLevel, setFullMark, snapMark } from "./fullAt";
  import Icon from "../player/ui/Icon.svelte";
  import FilterType from "./FilterType.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { remove, removeFilter } from "./remove";
  import { fromPercent, fmtLevel, groupColor, marksOf, sgn, toPercent, MAX_FILTERS, MAX_GAIN } from "./util";

  // byEar: inside Set by ear, which has the gains itself: the max gains, the curves and the profile are left out
  let { byEar = false }: { byEar?: boolean } = $props();
  const edit = (fn: () => void) => fn();
  const s = $derived(app.settings);
  // Full at: one slider of the volume, which takes a marker when it comes near one (fullAt.ts).
  const below = $derived(marksOf(s.markers).filter((m) => m.db < flatAt(s)).map((m) => ({ id: m.id, at: toPercent(m.db) })));
  let byKey = false;
  let held = $state<Record<string, number>>({}); // the slider's low end while it is dragged
  function fullAt(g: VolumeGroup) {
    const value = toPercent(fullLevelOf(g, s)), pct = Math.round(value) + 0, mark = fullMarkOf(g, s);
    const text = `Full below ${pct < 0 ? `−${-pct}%` : fmtLevel(fullLevelOf(g, s))}`;
    // 0% is the quietest marker; a level under it stays reachable. At least 1 dB under flat.
    const min = held[g.id] ?? Math.min(0, Math.floor(value));
    const max = Math.max(Math.floor(toPercent(flatAt(s) - 1)), ...below.map((m) => Math.ceil(m.at)));
    return { value, mark, text, min, max };
  }
  function pickFull(g: VolumeGroup, from: number, to: number) {
    const id = snapMark(from, to, below, byKey);
    edit(() => { if (id) setFullMark(g, id, s); else if (Math.abs(to - from) > 1e-6) setFullLevel(g, fromPercent(to)); });
  }
  // The one slider of a closed card: the gain of the group's strongest filter; the others keep their share of it.
  let open = $state<Record<string, boolean>>({}); // the cards that show everything
  const strongest = (g: VolumeGroup) => g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
  const shares = new Map<string, { wrote: string; of: number[]; sign: number }>(); // kept while the slider moves, so 0 and rounding lose nothing
  const gains = (g: VolumeGroup) => JSON.stringify(g.filters.map((f) => f.gainDb));
  function shareOf(g: VolumeGroup) {
    const had = shares.get(g.id), big = strongest(g);
    if (had?.wrote === gains(g)) return had;
    return { wrote: "", of: g.filters.map((f) => (big ? f.gainDb / big : 1)), sign: big < 0 ? -1 : 1 };
  }
  function setBoost(g: VolumeGroup, v: number) {
    const k = shareOf(g);
    edit(() => g.filters.forEach((f, i) => (f.gainDb = Math.min(MAX_GAIN, Math.max(-MAX_GAIN, Math.round(v * k.of[i]! * 10) / 10)) + 0)));
    shares.set(g.id, { ...k, wrote: gains(g) });
  }
  const MAX_GROUPS = 20;
  // the curve's values other than the exponent (the Power box above)
  const extra = (g: VolumeGroup): ParamSpec[] => curveInfo(g.curve).params.filter((p) => p.key !== "exponent");
  const newFilter = (): Filter => ({ freq: 1000, q: 1, gainDb: 3 });
  function addGroup() {
    const id = "g" + Date.now().toString(36);
    open[id] = true;
    edit(() => {
      app.settings.groups.push({
        id, name: `Group ${app.settings.groups.length + 1}`,
        curve: "steady", power: 1, fullAtDb: 18, filters: [newFilter()],
      } satisfies VolumeGroup);
    });
  }
  const toggleGroup = (g: VolumeGroup) => edit(() => { if (g.enabled === false) delete g.enabled; else g.enabled = false; });
  // G1: the confirm dialog first, see remove.ts
  function removeGroup(i: number) {
    const g = app.settings.groups[i];
    if (!g) return;
    remove({ title: "Remove group", message: `Remove the group "${g.name}" and its filters?`,
      run: () => { const k = app.settings.groups.indexOf(g); if (k >= 0) app.settings.groups.splice(k, 1); } });
  }
</script>

{#snippet band(f: Filter, name: string, apply: (fn: () => void) => void, remove: () => void)}
  <div class="band" class:off={f.enabled === false}>
    <FilterType {f} label={name} onremove={remove}
      ontype={(kind) => apply(() => { if (kind === "pk") delete f.type; else f.type = kind as FType; })} />
    <NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} width="100%" title="Frequency in Hz" label={`${name} frequency in Hz`} onchange={(v) => apply(() => (f.freq = v))} />
    <NumInput value={f.q} min={0.1} max={20} step={0.01} width="100%" title="Q" label={`${name} Q`} onchange={(v) => apply(() => (f.q = v))} />
    {#if !byEar}<NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} width="100%" title="Max gain in dB" label={`${name} max gain in dB`} onchange={(v) => apply(() => (f.gainDb = v))} />{/if}
    <Switch label={`${name} on`} checked={f.enabled !== false} onchange={(v) => apply(() => { if (v) delete f.enabled; else f.enabled = false; })} />
    <button class="btn minimal" aria-label={`Remove ${name.toLowerCase()}`} onclick={remove}><Icon name="x" size={14} /></button>
  </div>
{/snippet}

{#if !byEar}<div class="set-card"><div class="set-row"><EqProfileBar /></div></div>{/if}

<div class="groups">
{#each s.groups as g, gi (g.id)}
  {@const on = g.enabled !== false}
  {@const all = byEar || !!open[g.id]}
  <!-- only the switch in the header turns the group off or on; a click on the card does nothing -->
  <div class="grp" class:off={!on} class:byear={byEar} class:all>
    <div class="title">
      <i style:background={on ? groupColor(gi) : "var(--text-off)"}></i>
      <input class="input name" value={g.name} maxlength="100" aria-label="Group name"
        oninput={(e) => { const v = e.currentTarget.value; if (v.trim()) edit(() => (g.name = v)); }} />
      {#if all}<button class="btn minimal" aria-label="Remove group" onclick={() => removeGroup(gi)} disabled={s.groups.length <= 1}><Icon name="trash" size={14} /></button>{/if}
      {#if !byEar}<button class="btn minimal" aria-expanded={all} aria-label={`${all ? "Close" : "Edit"} ${g.name}`} onclick={() => (open[g.id] = !all)}>{all ? "Done" : "Edit"}</button>{/if}
      <Switch label={`${g.name} on`} checked={on} onchange={() => toggleGroup(g)} />
    </div>
    {#if !byEar}
    {@const cut = shareOf(g).sign < 0}
    <div class="amt"><Slider label={`${g.name} boost`} min={cut ? -MAX_GAIN : 0} max={cut ? 0 : MAX_GAIN} step={0.1} value={strongest(g)} text={`${sgn(strongest(g))} dB`} disabled={!on || !g.filters.length} oninput={(v) => setBoost(g, v)} /><output>{sgn(strongest(g))} dB</output></div>
    {/if}
    {#if !byEar && all}
    {@const full = fullAt(g)}
    <div class="amt full" role="presentation" onkeydowncapture={() => (byKey = true)}
      onpointerdowncapture={() => { byKey = false; held[g.id] = full.min; }}>
      <Slider label={`${g.name} full at`} min={full.min} max={full.max} step={1} value={full.value} text={full.mark ? `${full.text}, ${full.mark.name}` : full.text}
        oninput={(v) => pickFull(g, full.value, v)} onrelease={() => delete held[g.id]} />
      <output>{full.text}{#if full.mark}<small title={full.mark.name}>{full.mark.name}</small>{/if}</output>
    </div>
    <div class="set">
      <label>Curve
        <select class="input" aria-label={`${g.name} curve`} value={g.curve} onchange={(e) => { const v = e.currentTarget.value as CurveKind; edit(() => (g.curve = v)); }}><button><selectedcontent></selectedcontent></button>
          {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
        </select>
      </label>
      {#if curveInfo(g.curve).params.some((p) => p.key === "exponent")}<label>Power<NumInput value={g.power} min={0.2} max={4} step={0.01} width="100%" label={`${g.name} power`} onchange={(v) => edit(() => (g.power = v))} /></label>{/if}
      {#each extra(g) as p (p.key)}
        <label>{p.label}<NumInput value={g.params?.[p.key] ?? p.def} min={p.min} max={p.max} step={p.step} width="100%" title={p.title} label={`${g.name} ${p.label}`} onchange={(v) => edit(() => (g.params = { ...g.params, [p.key]: v }))} /></label>
      {/each}
    </div>
    {#if g.curve === "lut"}<div class="muted lut">{g.params?.lut?.length ? `Table of ${g.params.lut.length} points from Set by ear` : "No table yet. Make one with Set by ear."}</div>{/if}
    {/if}
    {#if all}<div class="filters">
      <div class="band labels"><span>Type</span><span>Freq (Hz)</span><span>Q</span>{#if !byEar}<span>Gain (dB)</span>{/if}</div>
      {#each g.filters as f, fi}{@render band(f, `${g.name} filter ${fi + 1}`, edit, () => removeFilter(g.id, fi))}{/each}
      <button class="btn minimal add" disabled={g.filters.length >= MAX_FILTERS} onclick={() => edit(() => g.filters.push(newFilter()))}><Icon name="plus" size={14} />Add filter</button>
    </div>{/if}
  </div>
{/each}
</div>
<button class="btn addg" disabled={s.groups.length >= MAX_GROUPS} onclick={addGroup}><Icon name="plus" size={14} />Add group</button>

<style>
  /* One quiet card per group. The dot is the group's colour in the graphs; nothing else is coloured. */
  .groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr)); align-items: start; gap: 16px; margin: 16px 0 8px; }
  .grp { min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); }
  .addg { align-self: flex-start; }
  .title { display: flex; align-items: center; gap: 8px; }
  .title i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .title .name { flex: 1; min-width: 0; padding-inline: 6px; margin-left: -2px; font-size: 15px; font-weight: 600; background: none; border-color: transparent; }
  .title .name:is(:hover, :focus) { border-color: var(--control-border); }
  .amt { display: flex; align-items: center; gap: 12px; }
  .amt output { flex: none; width: 60px; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
  .grp.all .amt output { width: 108px; } /* both sliders equally long */
  .amt.full { min-height: 32px; }
  .full output { line-height: 16px; }
  .full small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--text2); }
  .set { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .set label { display: flex; flex-direction: column; gap: 4px; min-width: 0; font-size: 12px; color: var(--text2); }
  .set :global(.input) { width: 100%; min-width: 0; height: 32px; }
  .set :global(input.input) { text-align: left; }
  .lut { font-size: 12px; }
  /* one row per filter, with the names of the columns above */
  .filters { display: flex; flex-direction: column; gap: 6px; padding-top: 14px; border-top: 1px solid var(--line); }
  .band { display: grid; grid-template-columns: 56px repeat(3, minmax(0, 1fr)) 32px 28px; align-items: center; gap: 8px; }
  .byear .band { grid-template-columns: 56px repeat(2, minmax(0, 1fr)) 32px 28px; }
  .band :global(.input) { min-width: 0; height: 32px; text-align: left; }
  .band .btn { padding-inline: 0; justify-content: center; }
  .labels { font-size: 12px; line-height: 16px; color: var(--text2); }
  .add { align-self: flex-start; margin-left: -8px; color: var(--text2); }
  /* off: grey, still editable */
  .band.off > :global(.input), .grp.off :global(.input) { color: var(--text-off); }
</style>
