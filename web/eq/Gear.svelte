<script lang="ts">
  // The gear profile: what you listen on, the curves, and how the level at your ear is estimated.
  import { addGear, removeGear, switchGear } from "../../shared/profiles";
  import { api, app, player } from "../core";
  import { features, isWeb } from "../core/platform";
  import { usesSystemVolume } from "../core/mode.svelte";
  import { forgetExactGear } from "../core/store.svelte";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import NumRow from "./NumRow.svelte";
  import Reminder from "./Reminder.svelte";
  import ProfileBar from "./ProfileBar.svelte";
  import { gearName } from "../../shared/math";
  import type { GearKind } from "../../shared/types";
  import { foldCap } from "./util";
  import { maxFromSpecs, setEstimated } from "../../shared/gear";
  import { DEFAULT_GEAR, ESTIMATED_WARN_DB } from "../../shared/defaults";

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

  const g = $derived(app.settings.gear);
  const name = $derived(gearName(g.kind));
  const kinds: { id: GearKind; label: string }[] = [{ id: "iem", label: "IEM" }, { id: "headphones", label: "Headphones" }, { id: "speakers", label: "Speakers" }];
  // the volume cap lets go when the gear or scale changes: the cut is folded into the player volume first
  // web: the exact specs count only in the modes that read the system volume (Music + browser tabs, Whole computer)
  const exactUsed = $derived(!isWeb || usesSystemVolume());
  const estimated = $derived(!!g.estimated);
  const fromSpecs = $derived(!estimated && (g.maxFrom ?? "specs") === "specs");
  const sens = $derived(g.sensitivityDb ?? DEFAULT_GEAR.sensitivityDb!), vrms = $derived(g.ampVrms ?? DEFAULT_GEAR.ampVrms!);
  const setMax = (db: number) => { foldCap(); g.startingGainDb = db; };
  const setSpecs = (sdb: number, v: number) => { g.sensitivityDb = sdb; g.ampVrms = v; setMax(maxFromSpecs(sdb, v)); };
  const pickMax = (m: "specs" | "db" | "none") => {
    foldCap();
    if (m === "none") { forgetExactGear(app.settings.gearProfileId); setEstimated(app.settings, true); return; } // the user's own choice: a mode change does not undo it
    if (g.estimated) setEstimated(app.settings, false);
    g.maxFrom = m;
    if (m === "specs") setMax(maxFromSpecs(sens, vrms));
  };
  const maxOptions = $derived([{ id: "specs", label: "Specs" }, { id: "db", label: "dB" }, ...(exactUsed ? [{ id: "none", label: "Don't know" }] : [])]);
  const pick = (id: string) => { foldCap(); player.boostOverride = null; switchGear(app.settings, id); };
  const remove = () => { foldCap(); player.boostOverride = null; removeGear(app.settings); };
</script>

<div class="set-card">
  <div class="set-row"><ProfileBar label="Gear profile" profiles={app.settings.gearProfiles} activeId={app.settings.gearProfileId} onpick={pick} onremove={remove}
    onadd={() => addGear(app.settings, "g" + Date.now().toString(36))}
    onrename={(v) => { const p = app.settings.gearProfiles.find((x) => x.id === app.settings.gearProfileId); if (p) p.name = v; }} /></div>
  <div class="lab set-row"><div class="t">Listening on</div>
    <Seg label="Listening on" value={g.kind} options={kinds} onpick={(v) => (g.kind = v)} /></div>
  <div class="lab set-row"><div class="t">{name}</div>
    <select class="input" aria-label={name} value={g.iemCurveId} onchange={(e) => (g.iemCurveId = e.currentTarget.value)}><button><selectedcontent></selectedcontent></button>
      {#each iems as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !iems.some((c) => c.id === g.iemCurveId)}<option value={g.iemCurveId}>{g.iemCurveId}</option>{/if}
    </select></div>
  <div class="lab set-row"><div class="t">Target</div>
    <select class="input" aria-label="Target" value={g.targetCurveId} onchange={(e) => (g.targetCurveId = e.currentTarget.value)}><button><selectedcontent></selectedcontent></button>
      {#each targets as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !targets.some((c) => c.id === g.targetCurveId)}<option value={g.targetCurveId}>{g.targetCurveId}</option>{/if}
    </select></div>
  <div class="lab set-row"><div class="t">Import a file{#if msg}<small>{msg}</small>{/if}</div>
    <div class="imp"><Seg label="Import as" value={importKind} options={[{ id: "iem", label: name }, { id: "target", label: "Target" }]} onpick={(v) => (importKind = v)} />
      <button class="btn" onclick={() => file.click()}><Icon name="folder-search" size={14} />Choose file</button>
      <input bind:this={file} hidden type="file" accept=".csv,.txt,text/*" onchange={onFile} /></div></div>
  {#if !exactUsed}
    <div class="lab set-row"><div class="t">Max volume<small>Not used in this mode: levels are estimates (about {ESTIMATED_WARN_DB} dB at your loudest). Music + browser tabs and Whole computer use your exact gear (Settings, Mode).</small></div></div>
  {:else}
  <div class="lab set-row"><div class="t">Max volume<small>The loudest your gear can play, in dB SPL: from the sensitivity and the amp output, or typed in.</small></div>
    <Seg label="Max volume from" value={estimated ? "none" : (g.maxFrom ?? "specs")} options={maxOptions} onpick={(v) => pickMax(v as "specs" | "db" | "none")} /></div>
  {/if}
  {#if exactUsed}
  {#if estimated}
    <div class="lab set-row"><div class="t">Not exact<small>Levels are estimates: {ESTIMATED_WARN_DB} dB when the system volume is at the warning ({app.settings.volumeWarnPercent}%).</small></div></div>
  {:else if fromSpecs}
    <NumRow title={`${name} sensitivity`} sub="dB/Vrms, from the spec sheet (Kasier: 121)." value={sens} min={0} max={200} step={0.5} onchange={(v) => setSpecs(v, vrms)} />
    <NumRow title="Amp output" sub="Vrms at full volume (Dawn Pro 2, 4.4 mm: 4.1). Max volume = sensitivity + 20 log10(Vrms)." value={vrms} min={0.01} max={100} step={0.1} onchange={(v) => setSpecs(sens, v)} />
    <div class="lab set-row"><div class="t">Max volume</div><span class="read">{g.startingGainDb} dB</span></div>
  {:else}
    <NumRow title="Max volume" sub="dB SPL, the most the gear can reach at full volume." value={g.startingGainDb} min={0} max={300} step={0.5} onchange={setMax} />
  {/if}
  {/if}
  {#if !features.systemVolume}<Reminder />{/if}
</div>

<style>
  .lab > select { max-width: 300px; }
  .read { font-weight: 600; font-variant-numeric: tabular-nums; }
  .imp { display: flex; align-items: center; gap: 8px; }
</style>
