<script lang="ts">
  // Experimental: the loudness lab (shared/loudness/, web/core/lab.ts). Off by default; absent in the settings means off.
  import { cleanLab, DEFAULT_LOUDNESS_LAB } from "../../shared/loudness/config";
  import type { LoudnessLab, LoudnessLabMode } from "../../shared/types";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import NumRow from "./NumRow.svelte";

  const lab = $derived(cleanLab(app.settings.loudnessLab) ?? DEFAULT_LOUDNESS_LAB);
  const on = $derived(lab.mode !== "off");
  const set = (patch: Partial<LoudnessLab>) => (app.settings.loudnessLab = { ...lab, ...patch });
  const modes: { id: LoudnessLabMode; label: string }[] = [
    { id: "off", label: "Off" }, { id: "iso-static", label: "ISO static" }, { id: "dynamic", label: "Dynamic" }, { id: "hybrid", label: "Hybrid" },
  ];
</script>
<div class="set-card">
  <div class="lab set-row"><div class="t">Mode<small>Off: nothing changes. ISO static: each song's gain from its ISO 226-weighted loudness instead of LUFS. Dynamic: also a slow gain that evens out quiet and loud parts, read ahead of playback. Hybrid: also an equal-loudness EQ that follows the level, in place of the volume groups. Each song is analysed once (a few seconds) the first time it plays.</small></div>
    <div class="seg-w"><Seg label="Loudness lab mode" value={lab.mode} options={modes} onpick={(v) => set({ mode: v })} /></div></div>
  {#if on}
    <NumRow title="Strength" sub="Share of the ISO 226 difference that the EQ applies (hybrid), 0 to 1.25." value={lab.strength} min={0} max={1.25} step={0.05} onchange={(v) => set({ strength: v })} />
    <NumRow title="Max swing" sub="dB, the most the dynamic gain moves a song up or down (dynamic and hybrid)." value={lab.maxSwingDb} min={0} max={12} step={0.5} onchange={(v) => set({ maxSwingDb: v })} />
    <NumRow title="Lookahead" sub="Seconds, how early the gain and EQ start to move before a change." value={lab.lookaheadSec} min={0.2} max={5} step={0.1} onchange={(v) => set({ lookaheadSec: v })} />
    <div class="lab set-row"><div class="t">EQ shape<small>Hybrid: 3 bands (bass shelf, mud dip, treble shelf) or 6 bands fitted to the ISO 226 curves.</small></div>
      <div class="seg-w"><Seg label="EQ shape" value={lab.eqTopology} options={[{ id: "musical-3band", label: "3 bands" }, { id: "iso-fitted-6band", label: "6 bands" }]} onpick={(v) => set({ eqTopology: v })} /></div></div>
    <div class="lab set-row"><div class="t">Spectral tilt<small>Less bass boost in bass-heavy passages (hybrid).</small></div>
      <Switch label="Spectral tilt" checked={lab.spectralTilt} onchange={(v) => set({ spectralTilt: v })} /></div>
    <NumRow title="Min bass scale" sub="How much of the bass boost is left in the most bass-heavy passages, 0 to 1." value={lab.minBassScale} min={0} max={1} step={0.05} disabled={!lab.spectralTilt} onchange={(v) => set({ minBassScale: v })} />
  {/if}
</div>
<style>
  .seg-w { flex: none; width: min(100%, 300px); }
</style>
