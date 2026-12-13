<script lang="ts">
  // The gear profile: what you listen on, the curves, how the level at your ear is estimated, and the system volume warning.
  import { addGear, removeGear, switchGear } from "../../shared/profiles";
  import { setUnknown } from "../../shared/gear";
  import { api, app, player } from "../core";
  import { isWeb } from "../core/platform";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import NumInput from "./NumInput.svelte";
  import NumRow from "./NumRow.svelte";
  import Reminder from "./Reminder.svelte";
  import ProfileBar from "./ProfileBar.svelte";
  import { flatAt, gearName, sensitivityName } from "../../shared/math";
  import type { GearKind } from "../../shared/types";
  import { clamp, fmt, foldCap, marksOf } from "./util";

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
  const speakers = $derived(g.kind === "speakers");
  const kinds: { id: GearKind; label: string }[] = [{ id: "iem", label: "IEM" }, { id: "headphones", label: "Headphones" }, { id: "speakers", label: "Speakers" }];
  const marks = $derived(marksOf(app.settings.markers));
  const flatPick = $derived(marks.find((m) => m.id === g.flatAtMarker)?.id ?? "custom"); // an unknown marker means the custom number
  function pickFlat(v: string) {
    if (v === "custom") { g.flatAtDb = clamp(flatAt(app.settings), 40, 120); delete g.flatAtMarker; } // starts from what was used
    else g.flatAtMarker = v;
  }
  // the volume cap lets go when the gear or scale changes: the cut is folded into the player volume first
  const pick = (id: string) => { foldCap(); player.boostOverride = null; switchGear(app.settings, id); };
  const remove = () => { foldCap(); player.boostOverride = null; removeGear(app.settings); };
  const toggleUnknown = (on: boolean) => { foldCap(); setUnknown(app.settings, on); };
</script>

<div class="set-card">
  <div class="set-row"><ProfileBar label="Gear profile" profiles={app.settings.gearProfiles} activeId={app.settings.gearProfileId} onpick={pick} onremove={remove}
    onadd={() => addGear(app.settings, "g" + Date.now().toString(36))}
    onrename={(v) => { const p = app.settings.gearProfiles.find((x) => x.id === app.settings.gearProfileId); if (p) p.name = v; }} /></div>
  <div class="lab set-row"><div class="t">Listening on</div>
    <Seg label="Listening on" value={g.kind} options={kinds} onpick={(v) => (g.kind = v)} /></div>
  <div class="lab set-row"><div class="t">{name}</div>
    <select class="input" aria-label={name} value={g.iemCurveId} onchange={(e) => (g.iemCurveId = e.currentTarget.value)}>
      {#each iems as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !iems.some((c) => c.id === g.iemCurveId)}<option value={g.iemCurveId}>{g.iemCurveId}</option>{/if}
    </select></div>
  <div class="lab set-row"><div class="t">Target</div>
    <select class="input" aria-label="Target" value={g.targetCurveId} onchange={(e) => (g.targetCurveId = e.currentTarget.value)}>
      {#each targets as c}<option value={c.id}>{c.name}</option>{/each}
      {#if !targets.some((c) => c.id === g.targetCurveId)}<option value={g.targetCurveId}>{g.targetCurveId}</option>{/if}
    </select></div>
  <div class="lab set-row"><div class="t">Import a file{#if msg}<small>{msg}</small>{/if}</div>
    <div class="imp"><Seg label="Import as" value={importKind} options={[{ id: "iem", label: name }, { id: "target", label: "Target" }]} onpick={(v) => (importKind = v)} />
      <button class="btn" onclick={() => file.click()}><Icon name="folder-search" size={14} />Choose file</button>
      <input bind:this={file} hidden type="file" accept=".csv,.txt,text/*" onchange={onFile} /></div></div>
  {#if !isWeb}<!-- the web version sets its scale with "Make it loud" (Gain card), not from gear specs -->
  <div class="lab set-row">
    <div class="t">I don't know my sensitivity or DAC volume
      {#if g.unknown}<small>{g.referenceDb === null ? "Not set up yet." : `Set up: your loudest comfortable volume counts as ${fmt(g.comfortDb, 0)} dB.`}</small>{/if}</div>
    <span class="end">{#if g.unknown}<button class="link" onclick={() => nav.openTab("volume")}>Find my volume</button>{/if}
      <Switch label="I don't know my sensitivity or DAC volume" checked={g.unknown} onchange={toggleUnknown} /></span>
  </div>
  <div class="set-rows dim" class:off={g.unknown}>
    <NumRow title={sensitivityName(g.kind)} sub={speakers ? "dB/Vrms at your listening spot" : "dB/Vrms"} value={g.sensitivityDb} min={60} max={150} step={0.5} onchange={(v) => (g.sensitivityDb = v)} disabled={g.unknown} />
    <NumRow title={speakers ? "Amp output" : "DAC output"} sub="Vrms at full volume." value={g.dacVrms} min={0.01} max={20} step={0.1} onchange={(v) => (g.dacVrms = v)} disabled={g.unknown} />
    <NumRow title="DAC volume" sub="dB, 0 is 100%." value={g.dacVolumeDb} min={-100} max={0} step={0.5} onchange={(v) => (g.dacVolumeDb = v)} disabled={g.unknown} />
  </div>
  {/if}
  {#if !isWeb}<!-- on web, Make it loud sets Flat at to the loud level -->
  <div class="lab set-row"><div class="t">Flat at<small>No boost at this level or louder.</small></div>
    <div class="flat">
      <select class="input" aria-label="Flat at" value={flatPick} onchange={(e) => pickFlat(e.currentTarget.value)}>
        {#each marks as m (m.id)}<option value={m.id}>{m.name} · {fmt(m.db, 0)} dB</option>{/each}
        <option value="custom">Custom</option>
      </select>
      {#if flatPick === "custom"}<NumInput value={g.flatAtDb} min={40} max={120} step={1} decimals={1} onchange={(v) => (g.flatAtDb = v)} title="Flat at, dB" />{/if}
    </div></div>
  {/if}
  {#if isWeb}<Reminder />{/if}
  {#if !isWeb}<!-- the browser cannot read the system volume -->
  <NumRow title="System volume warning" sub="%, shows a red warning at the top right at this system volume or louder." value={app.settings.volumeWarnPercent} min={1} max={100} step={1} onchange={(v) => (app.settings.volumeWarnPercent = v)} />
  {/if}
</div>

<style>
  .lab > select { max-width: 300px; }
  .end { flex: none; display: flex; align-items: center; gap: 16px; }
  .flat { display: flex; align-items: center; gap: 8px; }
  .flat select { max-width: 220px; }
  .imp { display: flex; align-items: center; gap: 8px; }
  .dim.off { opacity: .6; }
  .link { min-height: 24px; color: var(--primary); text-decoration: underline; font-size: 14px; }
</style>
