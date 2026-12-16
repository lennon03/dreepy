<script lang="ts">
  // All system sound (docs/next/GLOBAL.md), both versions: the helper puts Dreepy's gain and EQ on everything the computer plays,
  // through Equalizer APO (Windows) or EasyEffects (Linux). The audio never passes through Dreepy. While it is active the player's own chain is neutral.
  import { globalMode, refreshGlobal, setGlobal } from "../core/global.svelte";
  import { helper } from "../core/helper.svelte";
  import { isWeb } from "../core/platform";
  import Seg from "../player/ui/Seg.svelte";
  import Switch from "../player/ui/Switch.svelte";

  const RELEASES = "https://github.com/lennon03/dreepy/releases";
  const linux = typeof navigator !== "undefined" && /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  const where = linux ? "EasyEffects" : "Equalizer APO";
  const st = $derived(globalMode.status);
  let busy = $state(false);

  $effect(() => {
    helper.connected; // ask again as soon as the helper comes or goes (the desktop app's server asks for itself)
    void refreshGlobal();
    const t = setInterval(refreshGlobal, 5000);
    return () => clearInterval(t);
  });

  async function change(patch: { enabled?: boolean; loudness?: boolean; eq?: boolean }) {
    busy = true;
    try { await setGlobal(patch); } finally { busy = false; }
  }
  const db = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)} dB`;
  const problem = $derived(globalMode.tableProblem ?? globalMode.error ?? st?.problem ?? null);
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">All system sound</h3></div>
  <p class="sec-sub">Puts your gain, EQ and volume boost on everything the computer plays, not only this player. The sound does not pass through Dreepy: it is set in {where}.</p>
  <div class="set-card">
    {#if st}
      <div class="lab set-row">
        <div class="t">All system sound{st.enabled ? (st.active ? ", on" : ", not active yet") : ""}<small>{st.enabled ? "While it is on, this player does not apply its own EQ and gain, so nothing is applied twice." : (linux ? "Dreepy sets the gain and EQ of the last Equalizer effect in EasyEffects." : "The first time, this adds one line to Equalizer APO's config.txt and makes a backup of it.")}</small></div>
        <Switch label="All system sound" checked={st.enabled} disabled={busy || (!st.supported && !st.enabled)} onchange={(v) => change({ enabled: v })} />
      </div>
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
      {#if problem}<div class="lab set-row"><div class="t err" role="alert">{problem}<small>{globalMode.tableProblem ? "Dreepy is still using the last table it sent." : ""}</small></div></div>{/if}
    {:else}
      <div class="lab set-row">
        <div class="t">{globalMode.old ? "The helper needs an update" : "The helper is not running"}<small>{linux ? (globalMode.old ? "Update Dreepy, then turn this on again." : "On Linux the Dreepy app starts its helper when you turn this on. Needs EasyEffects 8.2.8 or newer with a second Equalizer effect added at the end of its output effects (Dreepy controls only that one), and parec or pw-record. In the web version, start it yourself with Dreepy --volume-helper.") : globalMode.old ? "Download the newest DreepyHelper.exe, open it, and this turns on." : "Needs the Dreepy helper, a small Windows program in the tray, and Equalizer APO (sourceforge.net/projects/equalizerapo) installed and turned on for your output device."}{isWeb ? " The web version reaches the helper through the extension or directly." : ""}</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
      </div>
    {/if}
  </div>
</section>

<style>
  a.btn { text-decoration: none; }
  .seg { width: 340px; max-width: 100%; }
  .err { color: var(--error); }
</style>
