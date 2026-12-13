<script lang="ts">
  // Gain modes: High, Mid, Low or a custom gain, all one value, the EQ preamp (shared/gain.ts). "Make it loud" sets what
  // High means: with the player at 100%, the gain the user finds loud plays a song at LOUD_DB.
  import { onDestroy } from "svelte";
  import { calibrateLoud, GAIN_MAX_DB, GAIN_MIN_DB, GAIN_MODES, gainModeOf, LOUD_DB, setGain, setGainMode, type GainMode } from "../../shared/gain";
  import { api, app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { dbToPos, posToDb } from "../../shared/taper";
  import NumInput from "./NumInput.svelte";
  import { fmt, foldCap } from "./util";
  import { features } from "../core/platform";
  import { gainPct, gainPctMax, gainState, loudIsSet, setGainPct, systemDb } from "./gain.svelte";

  const s = $derived(app.settings);
  const mode = $derived(gainModeOf(s, systemDb()));
  const options: { id: GainMode; label: string }[] = [...GAIN_MODES.map((m) => ({ id: m.id as GainMode, label: m.label })), { id: "custom", label: "Custom" }];
  const pickMode = (m: GainMode) => { if (m !== "custom") { foldCap(); setGainMode(s, m, systemDb()); } };

  // ----- Make it loud -----
  const measuring = $derived(gainState.measuring);
  let before: { vol: number; gain: number; scalar: number } | null = null;
  const desk = features.systemVolume; // desktop: the gain is the system volume, 100% = the system volume warning
  let done = $state(false);
  const sounding = $derived(player.playing || player.testing);
  function start() {
    foldCap();
    before = { vol: s.playerVolumeDb, gain: s.preampDb, scalar: app.windowsVolume.scalar };
    s.preampDb = desk ? 0 : GAIN_MIN_DB; // desktop: no attenuation, the system volume is the gain; web: starts quiet, at 100%
    s.playerVolumeDb = 0;
    gainState.measuring = true;
    done = false;
    player.measuring = true; // no volume cap while it is found
    if (!player.playing) void player.startTest(); // music that is already playing is used as it is
  }
  function end(keepGain: boolean) {
    if (!gainState.measuring) return;
    void player.stopTest();
    player.measuring = false;
    gainState.measuring = false;
    if (before) {
      s.playerVolumeDb = before.vol;
      if (!keepGain) { s.preampDb = before.gain; if (desk) api.setSystemVolumeScalar(before.scalar).catch(() => {}); }
    }
    before = null;
  }
  function take() {
    calibrateLoud(s, systemDb());
    if (desk) { const at = Math.round(app.windowsVolume.scalar * 100); if (at > s.volumeWarnPercent) s.volumeWarnPercent = Math.min(100, at); } // a loud above the warning moves the warning up
    end(true);
    done = true;
  }
  onDestroy(() => end(false));
  $effect(() => nav.stopWith(measuring, () => end(false)));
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
<div class="set-card">
  <div class="lab set-row"><div class="t">Preamp<small>dB. The same value as the preamp in the equalizer.</small></div>
    <NumInput value={s.preampDb} min={GAIN_MIN_DB} max={GAIN_MAX_DB} step={0.5} decimals={1} onchange={(v) => { foldCap(); setGain(s, v); }} title="Preamp, dB" /></div>
</div>
{:else}
<div class="set-card">
  <div class="lab set-row"><div class="t">Gain<small>How loud Dreepy plays. High, Mid and Low set the preamp of the equalizer; each is 10 dB quieter than the one before.</small></div>
    <div class="seg"><Seg label="Gain" value={mode} {options} onpick={pickMode} /></div></div>
  <div class="lab set-row"><div class="t">Custom gain<small>dB. The same value as the preamp in the equalizer.</small></div>
    <NumInput value={s.preampDb} min={GAIN_MIN_DB} max={GAIN_MAX_DB} step={0.5} decimals={1} disabled={measuring} onchange={(v) => { foldCap(); setGain(s, v); }} title="Gain, dB" /></div>
</div>
{/if}
{#if !desk}
<div class="set-card pad">
  <div class="sec-title sm">Make it loud</div>
  {#if measuring}
    <ol>
      {#if desk}
        <li>Your DAC or amp at 100%. The player volume is at 100% and nothing is cut (0 dB).</li>
        <li>Raise the gain slowly (it moves the system volume) until the music is as loud as you would ever want it. If that is above the warning, the warning moves up to it.</li>
      {:else}
        <li>Your DAC or amp at 100%, and the system volume as high as it goes before it gets too loud.</li>
        <li>The player volume is at 100% now. Raise the gain slowly until the music is as loud as you would ever want it.</li>
      {/if}
      <li>Press the button. That gain becomes High: {LOUD_DB} dB, the top of the scale.</li>
    </ol>
    {#if desk}
      <LevelSlider label="Gain" value={gainPct() ?? 0} min={0} max={gainPctMax()} step={1} text={`${Math.round(gainPct() ?? 0)}%`} oninput={setGainPct} />
    {:else}
      <LevelSlider label="Gain" value={dbToPos(s.preampDb, GAIN_MIN_DB, GAIN_MAX_DB)} min={0} max={1} step={0.02} text={`${fmt(s.preampDb, 1)} dB`} oninput={(p) => setGain(s, posToDb(p, GAIN_MIN_DB, GAIN_MAX_DB))} />
    {/if}
    {#if !sounding}<p class="warn">Nothing is playing. Play your music from the bar below, or the test song.</p>{/if}
    <div class="row">
      <button class="btn primary" onclick={take} disabled={!sounding}>This is loud</button>
      <button class="btn" onclick={() => void (player.testing ? player.stopTest() : player.startTest())}>{player.testing ? "Stop test song" : "Play test song"}</button>
      <button class="btn" onclick={() => end(false)}>Cancel</button>
    </div>
  {:else}
    <p>{#if done}Done. High is now your loud, at {LOUD_DB} dB with the player at 100%; Mid and Low are 10 and 20 dB quieter.
      {:else if loudIsSet()}Set. High plays at {LOUD_DB} dB with the player at 100%. Do it again if you changed your DAC, amp or system volume.
      {:else}Not set yet. Find the gain that is loud for you, so High, Mid and Low and the volume boost fit your gear.{/if}</p>
    <div class="row"><button class="btn" class:primary={!loudIsSet()} onclick={start}>{loudIsSet() ? "Do it again" : "Start"}</button></div>
  {/if}
</div>
{/if}
<style>
  .warnbox { border: 1px solid var(--warn, #e5484d); }
  .warnbox .sec-title { color: var(--warn, #e5484d); }
  .seg { width: 280px; }
  .sm { margin-bottom: 8px; }
  p, li { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 8px; }
  ol { margin: 0 0 12px; padding-left: 20px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  p + .row { margin-top: 8px; }
</style>
