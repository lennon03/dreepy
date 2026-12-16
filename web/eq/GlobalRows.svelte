<script lang="ts">
  // The rows of All system sound (docs/next/GLOBAL.md): the switch, the loudness choice and what is applied. Both versions.
  // `master` (the desktop page): the page has its own on/off switch and says when the helper is missing. Without it (Settings, Mode, where
  // the mode is the switch) a "Turn on" button shows while Whole computer is picked but off, and the setup rows say what is missing.
  import { globalMode, setGlobal } from "../core/global.svelte";
  import { isWeb } from "../core/platform";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { RELEASES, linux } from "./globalText";

  let { master = true }: { master?: boolean } = $props();
  const st = $derived(globalMode.status);
  let busy = $state(false);

  async function change(patch: { enabled?: boolean; loudness?: boolean; eq?: boolean }) {
    busy = true;
    try { await setGlobal(patch); } finally { busy = false; }
  }
  const db = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)} dB`;
  const problem = $derived(globalMode.tableProblem ?? globalMode.error ?? st?.problem ?? null);
</script>

{#if st}
  {#if master}
    <div class="lab set-row">
      <div class="t">All system sound{st.enabled ? (st.active ? ", on" : ", not active yet") : ""}<small>{st.enabled ? "While it is on, this player does not apply its own EQ and gain, so nothing is applied twice." : (linux ? "Dreepy sets the gain and EQ of the last Equalizer effect in EasyEffects." : "The first time, this adds one line to Equalizer APO's config.txt and makes a backup of it.")}</small></div>
      <Switch label="All system sound" checked={st.enabled} disabled={busy || (!st.supported && !st.enabled)} onchange={(v) => change({ enabled: v })} />
    </div>
  {:else if !st.enabled}
    <div class="lab set-row">
      <div class="t">Whole computer is not on yet<small>{linux ? "Dreepy sets the gain and EQ of the last Equalizer effect in EasyEffects." : "The first time, this adds one line to Equalizer APO's config.txt and makes a backup of it."}</small></div>
      <button class="btn primary" disabled={busy || !st.supported} onclick={() => change({ enabled: true })}>Turn on</button>
    </div>
  {:else}
    <div class="lab set-row"><div class="t">Whole computer is {st.active ? "on" : "not active yet"}<small>While it is on, this player does not apply its own EQ and gain, so nothing is applied twice.</small></div></div>
  {/if}
  {#if st.enabled}
    <div class="lab set-row">
      <div class="t">Loudness<small>{st.loudness ? "Dreepy listens to the sound, measures how loud it is and brings it to your level." : "For music with ReplayGain or loudness normalization. Dreepy only applies your EQ and follows the volume."}</small></div>
      <div class="seg"><Seg label="Loudness" value={st.loudness ? "measure" : "even"} options={[{ id: "measure", label: "Measure and even out" }, { id: "even", label: "Already evened out" }]} onpick={(v) => change({ loudness: v === "measure" })} /></div>
    </div>
    {#if st.loudness}
      <div class="lab set-row">
        <div class="t">EQ and volume boost<small>Your EQ, and the boost that follows the system volume.</small></div>
        <Switch label="EQ and volume boost" checked={st.eq} disabled={busy} onchange={(v) => change({ eq: v })} />
      </div>
      <div class="lab set-row"><div class="t">Loudness now<small>{st.lufs === null ? "Waiting for sound." : `${st.lufs.toFixed(1)} LUFS`}</small></div></div>
      <div class="lab set-row"><div class="t">Correction<small>{db(st.correctionDb)}</small></div></div>
    {/if}
    <div class="lab set-row"><div class="t">Gain applied<small>{db(st.gainDb)}{st.peakDb !== null ? `, loudest peak ${st.peakDb.toFixed(1)} dBFS` : ""}</small></div></div>
  {/if}
  {#if problem && (master || st.supported)}<div class="lab set-row"><div class="t err" role="alert">{problem}<small>{globalMode.tableProblem ? "Dreepy is still using the last table it sent." : ""}</small></div></div>{/if}
{:else if master}
  <div class="lab set-row">
    <div class="t">{globalMode.old ? "The helper needs an update" : "The helper is not running"}<small>{linux ? (globalMode.old ? "Update Dreepy, then turn this on again." : "On Linux the Dreepy app starts its helper when you turn this on. Needs EasyEffects 8.2.8 or newer with a second Equalizer effect added at the end of its output effects (Dreepy controls only that one), and parec or pw-record. In the web version, start it yourself with Dreepy --volume-helper.") : globalMode.old ? "Download the newest DreepyHelper.exe, open it, and this turns on." : "Needs the Dreepy helper, a small Windows program in the tray, and Equalizer APO (sourceforge.net/projects/equalizerapo) installed and turned on for your output device."}{isWeb ? " The web version reaches the helper through the extension or directly." : ""}</small></div>
    <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
  </div>
{/if}

<style>
  a.btn { text-decoration: none; }
  .seg { width: 340px; max-width: 100%; }
  .err { color: var(--error); }
</style>
