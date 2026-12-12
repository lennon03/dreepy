<script lang="ts">
  import { DEFAULT_SETTINGS } from "../../shared/defaults";
  import type { ReplayGainMode } from "../../shared/types";
  import { api, app, player } from "../core";
  import NumInput from "./NumInput.svelte";

  const iems = $derived(app.curves.filter((c) => c.kind === "iem"));
  const targets = $derived(app.curves.filter((c) => c.kind === "target"));
  let importKind = $state<"iem" | "target">("iem");
  let msg = $state("");

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    msg = "";
    try {
      const text = await file.text();
      const c = await api.importCurve(file.name.replace(/\.[^.]+$/, ""), importKind, text);
      if (c.kind === "iem") app.settings.gear.iemCurveId = c.id; else app.settings.gear.targetCurveId = c.id;
      msg = `Imported "${c.name}".`;
    } catch (err) {
      msg = `Import failed: ${(err as Error).message}`;
    }
  }

  function reset() {
    if (!confirm("Reset the EQ to defaults (preset, groups, fixed filters, Set by ear and gear)?")) return;
    const d = structuredClone(DEFAULT_SETTINGS);
    const s = app.settings;
    player.boostOverride = null;
    s.eqEnabled = d.eqEnabled; s.fixedEnabled = d.fixedEnabled; s.volumeEqEnabled = d.volumeEqEnabled;
    s.preset = d.preset; s.groups = d.groups; s.fixedFilters = d.fixedFilters; s.setByEar = null;
    s.gear = d.gear;
    s.preampDb = d.preampDb; s.untaggedLoudnessDb = d.untaggedLoudnessDb; s.untaggedGainDb = d.untaggedGainDb;
  }
  const g = $derived(app.settings.gear);
</script>

<div class="grid">
  <label>IEM measurement
    <select class="input" value={g.iemCurveId} onchange={(e) => (app.settings.gear.iemCurveId = (e.currentTarget as HTMLSelectElement).value)}>
      {#each iems as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !iems.some((c) => c.id === g.iemCurveId)}<option value={g.iemCurveId}>{g.iemCurveId}</option>{/if}
    </select>
  </label>
  <label>Target
    <select class="input" value={g.targetCurveId} onchange={(e) => (app.settings.gear.targetCurveId = (e.currentTarget as HTMLSelectElement).value)}>
      {#each targets as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !targets.some((c) => c.id === g.targetCurveId)}<option value={g.targetCurveId}>{g.targetCurveId}</option>{/if}
    </select>
  </label>
  <label>Import a file as
    <span class="inline">
      <select class="input" bind:value={importKind}><option value="iem">IEM measurement</option><option value="target">Target</option></select>
      <input type="file" accept=".csv,.txt,text/*" onchange={onFile} />
    </span>
  </label>
</div>
{#if msg}<p class="muted note">{msg}</p>{/if}

<div class="grid nums">
  <label>IEM sensitivity (dB at 1 Vrms)<NumInput value={g.sensitivityDb} min={60} max={150} step={0.5} decimals={1} onchange={(v) => (app.settings.gear.sensitivityDb = v)} /></label>
  <label>DAC output (Vrms)<NumInput value={g.dacVrms} min={0.01} max={20} step={0.1} onchange={(v) => (app.settings.gear.dacVrms = v)} /></label>
  <label>DAC volume (dB, 0 = 100%)<NumInput value={g.dacVolumeDb} min={-100} max={0} step={0.5} decimals={1} onchange={(v) => (app.settings.gear.dacVolumeDb = v)} /></label>
  <label>Flat at (dB)<NumInput value={g.flatAtDb} min={40} max={120} step={1} decimals={1} onchange={(v) => (app.settings.gear.flatAtDb = v)} /></label>
  <label>Trim (dB)<NumInput value={g.trimDb} min={-30} max={30} step={0.5} decimals={1} onchange={(v) => (app.settings.gear.trimDb = v)} /></label>
  <label>ReplayGain
    <select class="input" value={app.settings.replayGainMode}
      onchange={(e) => (app.settings.replayGainMode = (e.currentTarget as HTMLSelectElement).value as ReplayGainMode)}>
      <option value="off">Off</option><option value="track">Track</option><option value="album">Album</option>
    </select>
  </label>
  <label>Preamp (dB)<NumInput value={app.settings.preampDb} min={-20} max={20} step={0.5} decimals={1} onchange={(v) => (app.settings.preampDb = v)} /></label>
  <label>Untagged song loudness (dB)<NumInput value={app.settings.untaggedLoudnessDb} min={-40} max={0} step={0.5} decimals={1} onchange={(v) => (app.settings.untaggedLoudnessDb = v)} /></label>
  <label>Untagged song gain (dB)<NumInput value={app.settings.untaggedGainDb} min={-30} max={30} step={0.5} decimals={1} onchange={(v) => (app.settings.untaggedGainDb = v)} /></label>
</div>
<p class="muted note">Trim fixes the dB estimate; flat at is a preference. Kasier and Dawn values are manufacturer specs, not measurements.</p>
<button class="btn danger" onclick={reset}>Reset to defaults</button>

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 14px; margin-bottom: 10px; align-items: end; }
  label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-2); }
  .inline { display: flex; gap: 6px; align-items: center; }
  select.input { padding: 4px 6px; }
  .note { margin: 6px 0; font-size: 12px; }
  input[type="file"] { max-width: 180px; font-size: 12px; }
</style>
