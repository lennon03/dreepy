<script lang="ts">
  // Gain: High, Mid, Low or a custom gain, all one value, the EQ preamp (shared/gain.ts).
  // System volume followed: the system volume itself and its limit, plus the preamp in dB. Otherwise just the preamp, as High / Mid / Low or dB.
  import { GAIN_MAX_DB, GAIN_MIN_DB, GAIN_MODES, gainModeOf, setGain, setGainMode, type GainMode } from "../../shared/gain";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import { foldCap } from "./util";
  import { features } from "../core/platform";
  import { gainPct, setGainPct, systemDb } from "./gain.svelte";

  const s = $derived(app.settings);
  const mode = $derived(gainModeOf(s, systemDb()));
  const options: { id: GainMode; label: string }[] = [...GAIN_MODES.map((m) => ({ id: m.id as GainMode, label: m.label })), { id: "custom", label: "Custom" }];
  const pickMode = (m: GainMode) => { if (m !== "custom") { foldCap(); setGainMode(s, m, systemDb()); } };
  const desk = $derived(features.systemVolume); // follows the mode
</script>

<div class="set-card">
  {#if desk}
    <div class="set-row col">
      <div class="lab"><div class="t">System volume<small>{gainPct() === null ? "It cannot be read on this output." : `Now ${Math.round(app.windowsVolume.scalar * 100)}%. The slider stops at your limit.`}</small></div></div>
      {#if gainPct() !== null}<LevelSlider label="System volume" value={gainPct()!} min={0} max={100} step={1} text={`${Math.round(app.windowsVolume.scalar * 100)}%`} oninput={(p) => setGainPct(Math.min(100, p))} />{/if}
    </div>
    <div class="lab set-row"><div class="t">Volume limit<small>The highest system volume you ever want. Above it Dreepy cuts the sound and shows a warning. The boost is tuned to it, so set it before anything else.</small></div>
      <div class="num"><NumInput value={s.volumeWarnPercent} min={1} max={100} step={1} decimals={0} onchange={(v) => (s.volumeWarnPercent = v)} title="Volume limit, %" /><span class="muted">%</span></div></div>
  {:else}
    <div class="lab set-row"><div class="t">Loudness<small>How loud Dreepy plays at full player volume. Each step is 10 dB.</small></div>
      <div class="seg"><Seg label="Loudness" value={mode} {options} onpick={pickMode} /></div></div>
  {/if}
  <div class="lab set-row"><div class="t">Preamp<small>The same loudness as an exact number, also shown in the equalizer.</small></div>
    <div class="num"><NumInput value={s.preampDb} min={GAIN_MIN_DB} max={GAIN_MAX_DB} step={0.5} decimals={1} onchange={(v) => { foldCap(); setGain(s, v); }} title="Preamp, dB" /><span class="muted">dB</span></div></div>
</div>
<style>
  .seg { width: 280px; }
  .num { display: flex; align-items: center; gap: 8px; }
  .col { flex-direction: column; align-items: stretch; gap: 8px; }
</style>
