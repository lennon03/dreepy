<script lang="ts">
  // The gear profile: what you listen on, the curves, how the level at your ear is estimated, and the system volume warning.
  import { addGear, removeGear, switchGear } from "../../shared/profiles";
  import { api, app, player } from "../core";
  import { features } from "../core/platform";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import NumRow from "./NumRow.svelte";
  import Reminder from "./Reminder.svelte";
  import ProfileBar from "./ProfileBar.svelte";
  import { gearName } from "../../shared/math";
  import type { GearKind } from "../../shared/types";
  import { foldCap } from "./util";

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
  {#if !features.systemVolume}<Reminder />{/if}
  {#if features.systemVolume}<!-- the browser cannot read the system volume -->
  <NumRow title="System volume warning" sub="%, shows a red warning at the top right at this system volume or louder." value={app.settings.volumeWarnPercent} min={1} max={100} step={1} onchange={(v) => (app.settings.volumeWarnPercent = v)} />
  {/if}
</div>

<style>
  .lab > select { max-width: 300px; }
  .imp { display: flex; align-items: center; gap: 8px; }
</style>
