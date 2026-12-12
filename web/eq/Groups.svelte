<script lang="ts">
  import { PRESETS } from "../../shared/defaults";
  import type { CurveKind, Filter, PresetId, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import { SERIES } from "./util";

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

<div class="presets">
  {#each presetIds as id}
    <button class="card" class:on={app.settings.preset === id} onclick={() => choose(id)}>
      <b>{PRESETS[id].name}</b>
      <span class="muted">{PRESETS[id].note}</span>
    </button>
  {/each}
  <div class="card" class:on={app.settings.preset === "custom"}>
    <b>Custom</b>
    <span class="muted">Set when you edit a group below.</span>
  </div>
</div>
<p class="muted note">AirPods Pro 3: Apple's fitted powers: bass 1.41, treble 1.13. The 18 dB assumes every volume step is the same size; the real dB per step is unknown.</p>

<h3 class="sub">Volume groups</h3>
<label class="sw"><input type="checkbox" checked={app.settings.volumeEqEnabled} onchange={(e) => (app.settings.volumeEqEnabled = (e.currentTarget as HTMLInputElement).checked)} /> Volume EQ on (changes the sound)</label>
{#each app.settings.groups as g, gi (g.id)}
  <div class="grp">
    <div class="row">
      <i class="dotc" style:background={SERIES[gi % SERIES.length]}></i>
      <input class="input name" value={g.name} aria-label="Group name"
        oninput={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v.trim()) edit(() => (g.name = v)); }} />
      <label>Curve
        <select class="input" value={g.curve}
          onchange={(e) => edit(() => (g.curve = (e.currentTarget as HTMLSelectElement).value as CurveKind))}>
          <option value="power">Power</option>
          <option value="steady">Steady</option>
          <option value="fast">Fast start</option>
        </select>
      </label>
      <label>Power
        <NumInput value={g.power} min={0.2} max={4} step={0.01} onchange={(v) => edit(() => (g.power = v))} />
      </label>
      <label>Full at (dB below flat)
        <NumInput value={g.fullAtDb} min={1} max={80} step={1} decimals={1} onchange={(v) => edit(() => (g.fullAtDb = v))} />
      </label>
      <button class="btn danger" onclick={() => removeGroup(gi)} disabled={app.settings.groups.length <= 1}>Remove group</button>
    </div>
    {#if g.curve !== "power"}<p class="muted note">Power is kept but not used by the {g.curve === "steady" ? "steady" : "fast start"} curve.</p>{/if}
    <div class="flt">
      {#each g.filters as f, fi}
        <div class="row">
          <label>Freq (Hz)<NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} onchange={(v) => edit(() => (f.freq = v))} /></label>
          <label>Q<NumInput value={f.q} min={0.1} max={20} step={0.01} onchange={(v) => edit(() => (f.q = v))} /></label>
          <label>Max gain (dB)<NumInput value={f.gainDb} min={-24} max={24} step={0.1} decimals={1} onchange={(v) => edit(() => (f.gainDb = v))} /></label>
          <button class="btn" onclick={() => edit(() => g.filters.splice(fi, 1))} disabled={g.filters.length <= 1}>Remove filter</button>
        </div>
      {/each}
      <button class="btn" onclick={() => edit(() => g.filters.push(newFilter()))}>Add filter</button>
    </div>
  </div>
{/each}
<button class="btn" onclick={addGroup}>Add group</button>

<h3 class="sub">Fixed filters <span class="muted">(never change with volume)</span></h3>
<label class="sw"><input type="checkbox" checked={app.settings.fixedEnabled} onchange={(e) => (app.settings.fixedEnabled = (e.currentTarget as HTMLInputElement).checked)} /> Fixed filters on (changes the sound)</label>
<div class="flt">
  {#each app.settings.fixedFilters as f, fi}
    <div class="row">
      <label>Freq (Hz)<NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} onchange={(v) => (f.freq = v)} /></label>
      <label>Q<NumInput value={f.q} min={0.1} max={20} step={0.01} onchange={(v) => (f.q = v)} /></label>
      <label>Gain (dB)<NumInput value={f.gainDb} min={-24} max={24} step={0.1} decimals={1} onchange={(v) => (f.gainDb = v)} /></label>
      <button class="btn" onclick={() => app.settings.fixedFilters.splice(fi, 1)}>Remove</button>
    </div>
  {/each}
  <button class="btn" onclick={() => app.settings.fixedFilters.push(newFilter())}>Add fixed filter</button>
</div>

<style>
  .sw { display: flex; flex-direction: row; gap: 6px; align-items: center; margin-bottom: 8px; font-size: 13px; color: var(--text); }
  .presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; }
  .card { display: flex; flex-direction: column; gap: 2px; text-align: left; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; color: var(--text); }
  .card.on { border-color: var(--primary-border); background: var(--row-selected); }
  .note { margin: 6px 0; font-size: 12px; }
  .sub { margin: 14px 0 8px; font-size: 14px; }
  .grp { background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px; margin-bottom: 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 6px; }
  label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--text-2); }
  .flt { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
  .name { width: 11em; align-self: end; }
  select.input { width: auto; padding: 4px 6px; }
  .dotc { width: 10px; height: 10px; border-radius: 50%; align-self: center; }
</style>
