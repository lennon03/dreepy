<script lang="ts">
  // Experimental: the loudness lab (shared/loudness/, web/core/lab.ts). Off by default; absent in the settings means off.
  import { cleanLab, DEFAULT_LOUDNESS_LAB } from "../../shared/loudness/config";
  import type { LoudnessLab, LoudnessLabMode } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import NumRow from "./NumRow.svelte";

  const lab = $derived(cleanLab(app.settings.loudnessLab) ?? DEFAULT_LOUDNESS_LAB);
  const hybrid = $derived(lab.mode === "hybrid");
  const about: Record<LoudnessLabMode, string> = {
    off: "Songs play at an even loudness (LUFS)",
    "iso-static": "Loudness by ISO 226 instead of LUFS",
    dynamic: "Also evens out quiet and loud parts",
    hybrid: "Dynamic, with an ISO 226 EQ in place of the volume boost",
  };
  const set = (patch: Partial<LoudnessLab>) => (app.settings.loudnessLab = { ...lab, ...patch });
  const modes: { id: LoudnessLabMode; label: string }[] = [
    { id: "off", label: "Off" }, { id: "iso-static", label: "ISO static" }, { id: "dynamic", label: "Dynamic" }, { id: "hybrid", label: "Hybrid" },
  ];
</script>
<div class="set-card">
  <div class="lab set-row"><div class="t">Mode<small>{about[lab.mode]}</small></div>
    <div class="seg-w"><Seg label="Loudness lab mode" value={lab.mode} options={modes} onpick={(v) => set({ mode: v })} /></div></div>
  {#if lab.mode === "dynamic" || hybrid}
    <NumRow title="Max swing (dB)" value={lab.maxSwingDb} min={0} max={12} step={0.5} onchange={(v) => set({ maxSwingDb: v })} />
    <NumRow title="Lookahead (s)" value={lab.lookaheadSec} min={0.2} max={5} step={0.1} onchange={(v) => set({ lookaheadSec: v })} />
  {/if}
  {#if hybrid}
    <NumRow title="EQ strength" sub="1 is the full ISO 226 difference" value={lab.strength} min={0} max={1.25} step={0.05} onchange={(v) => set({ strength: v })} />
    <div class="lab set-row"><div class="t">EQ shape</div>
      <div class="seg-w"><Seg label="EQ shape" value={lab.eqTopology} options={[{ id: "musical-3band", label: "3 bands" }, { id: "iso-fitted-6band", label: "6 bands" }]} onpick={(v) => set({ eqTopology: v })} /></div></div>
    <div class="lab set-row"><div class="t">Less bass boost in bass-heavy parts</div>
      <Switch label="Less bass boost in bass-heavy parts" checked={lab.spectralTilt} onchange={(v) => set({ spectralTilt: v })} /></div>
    {#if lab.spectralTilt}<NumRow title="Bass boost left there" sub="0 is none, 1 is all of it" value={lab.minBassScale} min={0} max={1} step={0.05} onchange={(v) => set({ minBassScale: v })} />{/if}
  {/if}
</div>
<style>
  .seg-w { flex: none; width: min(100%, 300px); }
</style>
