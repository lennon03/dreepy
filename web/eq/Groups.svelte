<script lang="ts">
  import type { Snippet } from "svelte";
  import { BOOST_CURVES, curveInfo, type ParamSpec } from "../../shared/boostcurves";
  import { flatAt, fullAtDbOf } from "../../shared/math";
  import type { CurveKind, Filter, FilterType as FType, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import EqProfileBar from "./EqProfileBar.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import FilterType from "./FilterType.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { remove, removeFilter } from "./remove";
  import { fromPercent, fmtLevel, groupColor, marksOf, toPercent, MAX_FILTERS, MAX_GAIN } from "./util";

  // gain: Set by ear passes its boost slider, shown in place of the filters' max gain; the curve settings are hidden then
  let { gain }: { gain?: Snippet<[VolumeGroup]> } = $props();
  const edit = (fn: () => void) => fn();
  const s = $derived(app.settings);
  // Full at: a marker below flat, or a number of dB below flat. A marker that is no longer below flat shows as Custom, which is what is used.
  const below = $derived(marksOf(s.markers).filter((m) => m.db < flatAt(s)));
  const fullPick = (g: VolumeGroup) => below.find((m) => m.id === g.fullAtMarker)?.id ?? "custom";
  const fullLevel = (g: VolumeGroup) => flatAt(s) - fullAtDbOf(g, s); // the level that is used
  function pickFull(g: VolumeGroup, v: string) {
    if (v === "custom") { const at = fullLevel(g); delete g.fullAtMarker; g.fullAtLevelDb = at; } // starts from what was used
    else { g.fullAtMarker = v; delete g.fullAtLevelDb; g.fullAtDb = fullAtDbOf({ fullAtDb: g.fullAtDb, fullAtMarker: v }, s); } // the distance stays as the fallback
  }
  const MAX_GROUPS = 20;
  // the curve's values other than the exponent (the Power box above)
  const extra = (g: VolumeGroup): ParamSpec[] => curveInfo(g.curve).params.filter((p) => p.key !== "exponent");
  const newFilter = (): Filter => ({ freq: 1000, q: 1, gainDb: 3 });
  function addGroup() {
    edit(() => {
      app.settings.groups.push({
        id: "g" + Date.now().toString(36), name: `Group ${app.settings.groups.length + 1}`,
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
    <span class="on"><Switch label={`${name} on`} checked={f.enabled !== false} onchange={(v) => apply(() => { if (v) delete f.enabled; else f.enabled = false; })} /></span>
    <FilterType {f} label={name} onremove={remove}
      ontype={(kind) => apply(() => { if (kind === "pk") delete f.type; else f.type = kind as FType; })} />
    <NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} width="100%" title="Frequency in Hz" label={`${name} frequency in Hz`} onchange={(v) => apply(() => (f.freq = v))} />
    <NumInput value={f.q} min={0.1} max={20} step={0.01} width="100%" title="Q" label={`${name} Q`} onchange={(v) => apply(() => (f.q = v))} />
    {#if !gain}<NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} width="100%" title="Max gain in dB" label={`${name} max gain in dB`} onchange={(v) => apply(() => (f.gainDb = v))} />{/if}
  </div>
{/snippet}

{#if !gain}<div class="set-card"><div class="set-row"><EqProfileBar /></div></div>{/if}

<div class="groups">
{#each s.groups as g, gi (g.id)}
  {@const on = g.enabled !== false}
  <!-- only the switch in the header turns the group off or on; a click on the card does nothing (G3) -->
  <div class="grp" class:off={!on} style:--group={on ? groupColor(gi) : "var(--text-off)"}>
    <div class="head title">
      <input class="input name" value={g.name} maxlength="100" aria-label="Group name"
        oninput={(e) => { const v = e.currentTarget.value; if (v.trim()) edit(() => (g.name = v)); }} />
      <Switch label={`${g.name} on`} checked={on} onchange={() => toggleGroup(g)} />
      <button class="btn minimal" aria-label="Remove group" onclick={() => removeGroup(gi)} disabled={s.groups.length <= 1}><Icon name="trash" size={14} /></button>
    </div>
    {#if !gain}
    <div class="set">
      <label>Curve
        <select class="input" aria-label={`${g.name} curve`} value={g.curve} onchange={(e) => { const v = e.currentTarget.value as CurveKind; edit(() => (g.curve = v)); }}><button><selectedcontent></selectedcontent></button>
          {#each BOOST_CURVES as c (c.kind)}<option value={c.kind}>{c.label}</option>{/each}
        </select>
      </label>
      <label class:dim={!curveInfo(g.curve).params.some((p) => p.key === "exponent")}>Power<NumInput value={g.power} min={0.2} max={4} step={0.01} width="100%" title="Used by the Power and Classic curves" label={`${g.name} power`} onchange={(v) => edit(() => (g.power = v))} /></label>
      <label>Full at
        <select class="input" aria-label={`${g.name} full at`} style:color={below.find((m) => m.id === fullPick(g))?.color} value={fullPick(g)} onchange={(e) => edit(() => pickFull(g, e.currentTarget.value))}><button><selectedcontent></selectedcontent></button>
          {#each below as m (m.id)}<option value={m.id} style:color={m.color}>{m.name}</option>{/each}
          <option value="custom" style:color="var(--text)">Custom</option>
        </select>
      </label>
      {#if fullPick(g) === "custom"}<label>Level<NumInput value={Math.round(toPercent(fullLevel(g)))} min={Math.ceil(toPercent(flatAt(s) - 80))} max={Math.floor(toPercent(flatAt(s) - 1))} step={1} decimals={0} width="100%" title={`Below flat, ${fmtLevel(flatAt(s))}`} label={`${g.name} full at level, %`} onchange={(v) => edit(() => (g.fullAtLevelDb = Math.round(fromPercent(v) * 10) / 10))} /></label>{/if}
    </div>
    {#if extra(g).length}
      <div class="set extra">
        {#each extra(g) as p (p.key)}
          <label>{p.label}<NumInput value={g.params?.[p.key] ?? p.def} min={p.min} max={p.max} step={p.step} width="100%" title={p.title} label={`${g.name} ${p.label}`} onchange={(v) => edit(() => (g.params = { ...g.params, [p.key]: v }))} /></label>
        {/each}
      </div>
    {/if}
    {#if g.curve === "lut"}<div class="muted lut">{g.params?.lut?.length ? `Look up table of ${g.params.lut.length} points, from a Set by ear result` : "No table yet: Calculate it from a Set by ear result. Until then it is Steady."}</div>{/if}
    {/if}
    <div class="filters">
      <div class="labels"><span class="lo">On</span><span>Type</span><span>Freq (Hz)</span><span>Q</span>{#if !gain}<span>Max gain</span>{/if}</div>
      <div class="bands">
        {#each g.filters as f, fi}{@render band(f, `${g.name} filter ${fi + 1}`, edit, () => removeFilter(g.id, fi))}{/each}
        <button class="add" disabled={g.filters.length >= MAX_FILTERS} onclick={() => edit(() => g.filters.push(newFilter()))}><Icon name="plus" size={14} />Add filter</button>
      </div>
    </div>
    {@render gain?.(g)}
  </div>
{/each}
</div>
<button class="btn addg" disabled={s.groups.length >= MAX_GROUPS} onclick={addGroup}><Icon name="circle-plus" size={14} />Add group</button>

<style>
  /* One card per group, side by side; the settings inside are stacked, label left and value right. */
  .groups { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px; margin: 16px 0 8px; } /* 24 under the profile card, 16 over Add group */
  .grp { flex: none; min-width: 340px; max-width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 16px; border: 1px solid color-mix(in srgb, var(--group) 55%, var(--line)); border-radius: 12px; background: var(--row-alt); }
  .addg { align-self: flex-start; }
  /* off: everything in the box is grey, still editable */
  .grp.off { --text: var(--text-off); --text2: var(--text-off); color: var(--text-off); }
  .grp.off :global(.input) { color: var(--text-off) !important; }
  /* the group's colour in the volume change preview */
  .title { margin: -12px -16px 0; padding: 8px 16px; border-top: 4px solid var(--group); border-radius: 11px 11px 0 0; background: color-mix(in srgb, var(--group) 18%, transparent); }
  .title .name { color: var(--group); }
  /* curve, power and full at side by side, each with its name above */
  .set { display: flex; gap: 6px; }
  .lut { font-size: 12px; }
  .set.extra label:nth-child(n) { flex: 0 0 88px; }
  .set label { flex: 1 1 0; min-width: 0; flex-direction: column; align-items: stretch; gap: 4px; }
  .set label:nth-child(3) { flex-grow: 1.35; } /* room for a marker's name */
  .set select { padding-right: 24px; background-position: right 5px center; }
  .set label:nth-child(2), .set label:nth-child(4) { flex: 0 0 56px; }
  .set :global(.input) { width: 100%; min-width: 0; height: 32px; }
  /* one narrow column per filter, so a group stays short */
  .filters { display: flex; gap: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
  .labels, .band { display: flex; flex-direction: column; gap: 6px; }
  .labels { flex: none; width: 62px; font-size: 12px; color: var(--text2); }
  .labels span { display: flex; align-items: center; height: 32px; }
  .labels .lo { height: 24px; }
  .on { display: flex; justify-content: center; }
  .band { flex: none; width: 88px; }
  .band > :global(:not(.on)) { height: 32px; }
  /* no fill, so they are as dark as the card; only the type and the frequency have a border */
  .band :global(.input) { min-width: 0; text-align: center; padding-inline: 4px; background: none; border-color: transparent; border-radius: 8px; }
  .band > :global(.input:nth-child(2)) { border: 1px solid var(--control-border); border-radius: 8px; }
  /* off: the whole column is grey, still editable */
  .band.off > :global(.input) { color: var(--text-off); }
  .band.off > :global(.input:nth-child(2)) { border-color: color-mix(in srgb, var(--text-off) 45%, transparent); }
  /* group off: the switches keep the normal thumb colours (the grey above is for text), the :root --text / --text2 */
  .grp.off :global(.sw) { --text: var(--text-base); --text2: var(--text2-base); }
  /* and a filter's switch keeps its own state at 60% (A4), so an "on" filter does not read as playing */
  .grp.off .on { opacity: .6; }
  /* 4 px of room (taken back by the margin) so the scroller does not cut the focus ring */
  .bands { flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; padding: 4px; margin: -4px; }
  .add { flex: none; width: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 12px; text-align: center; color: var(--text2); border: 1px dashed var(--inner-border); border-radius: 8px; }
  .add:hover { background: var(--nav-hover); color: var(--text); }
  .add:disabled { opacity: .6; pointer-events: none; }
  .head { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--text2); }
  .dim { opacity: .6; }
  .name { flex: 1; min-width: 0; font-weight: 600; }
</style>
