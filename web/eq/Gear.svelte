<script lang="ts">
  import { DEFAULT_SETTINGS } from "../../shared/defaults";
  import { api, app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import NumInput from "./NumInput.svelte";
  import { exportSettings } from "./export";
  import { flatAt } from "../../shared/math";
  import { clamp, fmt, marksOf } from "./util";

  const iems = $derived(app.curves.filter((c) => c.kind === "iem"));
  const targets = $derived(app.curves.filter((c) => c.kind === "target"));
  let importKind = $state<"iem" | "target">("iem");
  let msg = $state("");
  let file: HTMLInputElement;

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

  let exportError = $state("");
  async function save() {
    exportError = "";
    try { await exportSettings(); } catch (err) { exportError = `Export failed: ${(err as Error).message}`; }
  }

  const ask = () => (nav.confirm = { title: "Reset to defaults", message: "Reset this profile's groups, EQ and Set by ear, plus your markers, gear and gains?", label: "Reset", run: reset });
  function reset() {
    const d = structuredClone(DEFAULT_SETTINGS);
    const s = app.settings;
    player.boostOverride = null;
    s.eqEnabled = d.eqEnabled; s.fixedEnabled = d.fixedEnabled; s.volumeEqEnabled = d.volumeEqEnabled;
    s.groups = d.groups; s.fixedFilters = d.fixedFilters; s.setByEar = null;
    s.markers = d.markers; s.levelUnit = d.levelUnit; s.volumeWarnPercent = d.volumeWarnPercent;
    s.gear = d.gear;
    s.preampDb = d.preampDb; s.untaggedLoudnessDb = d.untaggedLoudnessDb; s.untaggedGainDb = d.untaggedGainDb;
  }
  const g = $derived(app.settings.gear);
  const marks = $derived(marksOf(app.settings.markers));
  const flatPick = $derived(marks.find((m) => m.id === g.flatAtMarker)?.id ?? "custom"); // an unknown marker means the custom number
  function pickFlat(v: string) {
    if (v === "custom") { g.flatAtDb = clamp(flatAt(app.settings), 40, 120); delete g.flatAtMarker; } // starts from what was used
    else g.flatAtMarker = v;
  }
</script>

{#snippet num(title: string, sub: string, value: number, min: number, max: number, step: number, set: (v: number) => void)}
  <div class="lab"><div class="t">{title}<small>{sub}</small></div><NumInput {value} {min} {max} {step} decimals={step < 0.5 ? 2 : 1} onchange={set} /></div>
{/snippet}
<div class="col">
  <div class="lab"><div class="t">IEM<small>Measured frequency response.</small></div>
    <select class="input" aria-label="IEM" value={g.iemCurveId} onchange={(e) => (g.iemCurveId = e.currentTarget.value)}>
      {#each iems as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !iems.some((c) => c.id === g.iemCurveId)}<option value={g.iemCurveId}>{g.iemCurveId}</option>{/if}
    </select></div>
  <div class="lab"><div class="t">Target<small>What the preview compares with.</small></div>
    <select class="input" aria-label="Target" value={g.targetCurveId} onchange={(e) => (g.targetCurveId = e.currentTarget.value)}>
      {#each targets as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !targets.some((c) => c.id === g.targetCurveId)}<option value={g.targetCurveId}>{g.targetCurveId}</option>{/if}
    </select></div>
  <div class="lab"><div class="t">Import a file<small>{msg || "CSV or text with frequency and dB."}</small></div>
    <div class="imp"><Seg label="Import as" value={importKind} options={[{ id: "iem", label: "IEM" }, { id: "target", label: "Target" }]} onpick={(v) => (importKind = v)} />
      <button class="btn" onclick={() => file.click()}><Icon name="folder-search" size={14} />Choose file</button>
      <input bind:this={file} hidden type="file" accept=".csv,.txt,text/*" onchange={onFile} /></div></div>
  <hr />
  {@render num("IEM sensitivity", "dB at 1 Vrms. Kasier and Dawn values are maker specs, not measurements.", g.sensitivityDb, 60, 150, 0.5, (v) => (g.sensitivityDb = v))}
  {@render num("DAC output", "Vrms at full volume.", g.dacVrms, 0.01, 20, 0.1, (v) => (g.dacVrms = v))}
  {@render num("DAC volume", "dB, 0 is 100%.", g.dacVolumeDb, -100, 0, 0.5, (v) => (g.dacVolumeDb = v))}
  <div class="lab"><div class="t">Flat at<small>No boost at this level or louder.</small></div>
    <div class="flat">
      <select class="input" aria-label="Flat at" value={flatPick} onchange={(e) => pickFlat(e.currentTarget.value)}>
        {#each marks as m (m.id)}<option value={m.id}>{m.name} · {fmt(m.db, 0)} dB</option>{/each}
        <option value="custom">Custom</option>
      </select>
      {#if flatPick === "custom"}<NumInput value={g.flatAtDb} min={40} max={120} step={1} decimals={1} onchange={(v) => (g.flatAtDb = v)} title="Flat at, dB" />{/if}
    </div></div>
  {@render num("Trim", "dB. Corrects the level estimate.", g.trimDb, -30, 30, 0.5, (v) => (g.trimDb = v))}
  {@render num("System volume warning", "%, shows a red warning at the top right at this system volume or louder.", app.settings.volumeWarnPercent, 1, 100, 1, (v) => (app.settings.volumeWarnPercent = v))}
  <hr />
  <div class="lab"><div class="t">ReplayGain<small>Plays songs at the same loudness.</small></div>
    <Seg label="ReplayGain" value={app.settings.replayGainMode} options={[{ id: "off", label: "Off" }, { id: "track", label: "Track" }, { id: "album", label: "Album" }]} onpick={(v) => (app.settings.replayGainMode = v)} /></div>
  {@render num("Preamp", "dB, added to every song, also with ReplayGain off.", app.settings.preampDb, -20, 20, 0.5, (v) => (app.settings.preampDb = v))}
  {@render num("Untagged loudness", "Loudness assumed for songs without a tag.", app.settings.untaggedLoudnessDb, -40, 0, 0.5, (v) => (app.settings.untaggedLoudnessDb = v))}
  {@render num("Untagged gain", "dB, gain for songs without a tag.", app.settings.untaggedGainDb, -20, 20, 0.5, (v) => (app.settings.untaggedGainDb = v))}
  <hr />
  <div class="lab"><div class="t">Export all settings<small>{exportError || "One JSON file: profiles, gear, markers, gains, folders, imported curves and layout."}</small></div><button class="btn" onclick={save}>Export JSON</button></div>
  <div class="lab"><div class="t">Defaults<small>Everything on this page, the EQ and Set by ear.</small></div><button class="btn danger" onclick={ask}>Reset to defaults</button></div>
</div>

<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
  .lab > select { max-width: 300px; }
  .flat { display: flex; align-items: center; gap: 8px; }
  .flat select { max-width: 220px; }
  .imp { display: flex; align-items: center; gap: 8px; }
  hr { width: 100%; margin: 2px 0; border: 0; border-top: 1px solid var(--border); }
</style>
