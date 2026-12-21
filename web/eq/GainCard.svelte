<script lang="ts">
  // Gain: High, Mid, Low or a custom gain, all one value, the EQ preamp (shared/gain.ts).
  // System volume read (through the helper): the gain is the system volume as a share of the system volume warning, plus a dB preamp number.
  // Otherwise: no system volume to read, so just the preamp (as High / Mid / Low or a dB number); no "Make it loud".
  import { GAIN_MAX_DB, GAIN_MIN_DB, GAIN_MODES, gainModeOf, setGain, setGainMode, type GainMode } from "../../shared/gain";
  import { app } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import { foldCap } from "./util";
  import { features } from "../core/platform";
  import { gainPct, gainState, setGainPct, systemDb } from "./gain.svelte";

  const s = $derived(app.settings);
  const mode = $derived(gainModeOf(s, systemDb()));
  const options: { id: GainMode; label: string }[] = [...GAIN_MODES.map((m) => ({ id: m.id as GainMode, label: m.label })), { id: "custom", label: "Custom" }];
  const pickMode = (m: GainMode) => { if (m !== "custom") { foldCap(); setGainMode(s, m, systemDb()); } };
  const desk = $derived(features.systemVolume); // follows the mode
  const measuring = $derived(gainState.measuring);
</script>

{#if desk}
<div class="set-card pad warnbox">
  <div class="sec-title sm">1. System volume warning</div>
  <p>Set this first. It is the highest system volume you ever want to use, so keep it low: the gain below is a share of it (100% = exactly this volume), and the red warning shows at this volume or louder.</p>
  <div class="row"><NumInput value={s.volumeWarnPercent} min={1} max={100} step={1} decimals={0} disabled={measuring} onchange={(v) => (s.volumeWarnPercent = v)} title="System volume warning, %" /><span class="muted">% of the system volume</span></div>
</div>
<div class="set-card pad">
  <div class="sec-title sm">2. Gain</div>
  {#if gainPct() === null}<p class="warn">The system volume cannot be read here.</p>
  {:else}<LevelSlider label="Gain" value={gainPct()!} min={0} max={100} step={1} text={`${Math.round(gainPct()!)}%`} oninput={(p) => setGainPct(Math.min(100, p))} />
  <p class="muted">The gain moves the system volume: 100% is the warning ({s.volumeWarnPercent}%), the most it goes. System volume now {Math.round(app.windowsVolume.scalar * 100)}%.</p>{/if}
</div>
{/if}
<div class="set-card">
  {#if !desk}
  <div class="lab set-row"><div class="t">Gain<small>How loud Dreepy plays at full player volume. High, Mid and Low set the preamp; each is 10 dB quieter than the one before.</small></div>
    <div class="seg"><Seg label="Gain" value={mode} {options} onpick={pickMode} /></div></div>
  {/if}
  <div class="lab set-row"><div class="t">Preamp<small>dB. The same value as the preamp in the equalizer.</small></div>
    <NumInput value={s.preampDb} min={GAIN_MIN_DB} max={GAIN_MAX_DB} step={0.5} decimals={1} onchange={(v) => { foldCap(); setGain(s, v); }} title="Preamp, dB" /></div>
</div>
<style>
  .warnbox { border: 1px solid var(--warn, #e5484d); }
  .warnbox .sec-title { color: var(--warn, #e5484d); }
  .seg { width: 280px; }
  .sm { margin-bottom: 8px; }
  p { font-size: 14px; line-height: 20px; margin: 0 0 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
</style>
