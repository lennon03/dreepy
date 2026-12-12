<script lang="ts">
  import { PRESETS } from "../../shared/defaults";
  import type { CurveKind, Filter, FilterType, PresetId, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { groupColor, MAX_FILTERS, MAX_GAIN } from "./util";

  let { onpeq }: { onpeq: () => void } = $props();
  const presetIds = ["airpods-pro-3", "iso226-2003"] as const;

  function choose(id: Exclude<PresetId, "custom">) {
    app.settings.preset = id;
    app.settings.groups = structuredClone(PRESETS[id].groups);
  }
  /** Any edit to the groups makes the preset Custom. */
  function edit(fn: () => void) {
    fn();
    app.settings.preset = "custom";
  }
  const s = $derived(app.settings);
  const newFilter = (): Filter => ({ freq: 1000, q: 1, gainDb: 3 });
  function addGroup() {
    edit(() => {
      app.settings.groups.push({
        id: "g" + Date.now().toString(36), name: `Group ${app.settings.groups.length + 1}`,
        curve: "steady", power: 1, fullAtDb: 18, filters: [newFilter()],
      } satisfies VolumeGroup);
    });
  }
  function removeGroup(i: number) {
    const id = app.settings.groups[i].id;
    edit(() => app.settings.groups.splice(i, 1));
    if (app.settings.setByEar) {
      delete app.settings.setByEar.quiet.boosts[id];
      delete app.settings.setByEar.loud.boosts[id];
    }
  }
</script>

{#snippet band(f: Filter, gain: string, apply: (fn: () => void) => void, remove: () => void)}
  <div class="row">
    <label>Type
      <select class="input" value={f.type ?? "pk"} onchange={(e) => { const v = e.currentTarget.value; apply(() => { if (v === "pk") delete f.type; else f.type = v as FilterType; }); }}>
        <option value="pk">Peaking</option><option value="lsq">Low shelf</option><option value="hsq">High shelf</option>
      </select>
    </label>
    <label>Freq (Hz)<NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} onchange={(v) => apply(() => (f.freq = v))} /></label>
    <label>Q<NumInput value={f.q} min={0.1} max={20} step={0.01} onchange={(v) => apply(() => (f.q = v))} /></label>
    <label>{gain}<NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} onchange={(v) => apply(() => (f.gainDb = v))} /></label>
    <button class="btn minimal end" aria-label="Remove filter" onclick={remove}><Icon name="trash" size={14} /></button>
  </div>
{/snippet}

<div class="presets">
  {#each presetIds as id}
    <button class="card" class:on={s.preset === id} aria-pressed={s.preset === id} onclick={() => choose(id)}><b>{PRESETS[id].name}</b><span>{PRESETS[id].note}</span></button>
  {/each}
  <div class="card still" class:on={s.preset === "custom"}><b>Custom</b><span>Set when you edit a group.</span></div>
</div>
<p class="sec-sub note">The 18 dB assumes every volume step is the same size; the real dB per step is unknown.</p>

<div class="sec"><span class="sec-title">Volume groups</span><label class="sw">On<input class="check" type="checkbox" bind:checked={s.volumeEqEnabled} /></label></div>
{#each s.groups as g, gi (g.id)}
  <div class="grp">
    <div class="row">
      <i style:background={groupColor(gi)}></i>
      <input class="input name" value={g.name} maxlength="100" aria-label="Group name"
        oninput={(e) => { const v = e.currentTarget.value; if (v.trim()) edit(() => (g.name = v)); }} />
      <button class="btn minimal end" aria-label="Remove group" onclick={() => removeGroup(gi)} disabled={s.groups.length <= 1}><Icon name="trash" size={14} /></button>
    </div>
    <div class="row">
      <label>Curve
        <select class="input" value={g.curve} onchange={(e) => { const v = e.currentTarget.value as CurveKind; edit(() => (g.curve = v)); }}>
          <option value="power">Power</option><option value="steady">Steady</option><option value="fast">Fast start</option>
        </select>
      </label>
      <label class:dim={g.curve !== "power"}>Power<NumInput value={g.power} min={0.2} max={4} step={0.01} title="Used by the Power curve" onchange={(v) => edit(() => (g.power = v))} /></label>
      <label>Full at (dB below flat)<NumInput value={g.fullAtDb} min={1} max={80} step={1} decimals={1} onchange={(v) => edit(() => (g.fullAtDb = v))} /></label>
    </div>
    {#each g.filters as f, fi}{@render band(f, "Max gain (dB)", edit, () => edit(() => g.filters.splice(fi, 1)))}{/each}
    <button class="btn" disabled={g.filters.length >= MAX_FILTERS} onclick={() => edit(() => g.filters.push(newFilter()))}><Icon name="plus" size={14} />Add filter</button>
  </div>
{/each}
<button class="btn" disabled={s.groups.length >= 20} onclick={addGroup}><Icon name="circle-plus" size={14} />Add group</button>

<div class="sec"><span class="sec-title">Fixed filters</span><label class="sw">On<input class="check" type="checkbox" bind:checked={s.fixedEnabled} /></label></div>
<p class="sec-sub note">These never change with volume.</p>
<button class="link" onclick={onpeq}>
  <span><b>Edit fixed filters in PEQ</b><small>{s.fixedFilters.length} {s.fixedFilters.length === 1 ? "filter" : "filters"}, with the frequency response</small></span>
  <Icon name="arrow-forward-up" size={16} />
</button>

<style>
  .presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .card { display: flex; flex-direction: column; padding: 8px 12px; font-size: 14px; border-radius: 6px; border: 1px solid transparent; background: var(--bg2); }
  .card:not(.still):hover { background: var(--nav-hover); }
  .card.on { background: var(--row-sel); border-color: var(--primary); }
  .card b { font-weight: 600; }
  .card span { font-size: 12px; color: var(--text2); line-height: 17px; }
  .note { margin: 6px 0 10px; }
  .link { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 14px; text-align: left; font-size: 14px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .link:hover { background: var(--nav-hover); }
  .link span { display: flex; flex-direction: column; }
  .link small { font-size: 12px; color: var(--text2); }
  .sec { display: flex; align-items: center; margin: 18px 0 8px; }
  .sec + .note { margin-top: -8px; }
  .sw { flex-direction: row; align-items: center; gap: 8px; margin-left: auto; font-size: 15px; color: var(--text); }
  .grp { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-bottom: 8px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .row { width: 100%; display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
  label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--text2); }
  .dim { opacity: .5; }
  i { width: 10px; height: 10px; border-radius: 50%; align-self: center; }
  .name { width: 200px; font-weight: 600; }
  .end { margin-left: auto; }
</style>
