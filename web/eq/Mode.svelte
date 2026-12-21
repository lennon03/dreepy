<script lang="ts">
  // Web version: Settings, Mode. The mode is chosen with the Mode button; this page names it, shows what the
  // modes need (the extension, the helper, Equalizer APO) with a way to get each, and has the settings of the current mode only.
  import { tick } from "svelte";
  import { HELPER_LAUNCH_URL, type HelperStatus } from "../../shared/extension";
  import { MODES, modeTitle } from "../../shared/mode";
  import { ext, setLiveCorrection, watchExtension } from "../core/ext.svelte";
  import { globalMode, pollGlobal } from "../core/global.svelte";
  import { helper, helperAutostart, helperInfo, useHelper } from "../core/helper.svelte";
  import { currentMode } from "../core/mode.svelte";
  import { usesSystem } from "../../shared/mode";
  import { app } from "../core";
  import { needsSetup } from "../core/modes.svelte";
  import { nav } from "../player/nav.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import GlobalRows from "./GlobalRows.svelte";
  import { APO_URL, RELEASES, helperFile, helperOpen, linux, where } from "./globalText";
  import WebVolume from "./WebVolume.svelte";

  const mode = $derived(currentMode());
  const line = $derived(MODES.find((m) => m.id === mode)!.line);
  const x = $derived(ext.status);
  const oldExt = $derived(!!x && x.webVolumeDb === undefined);
  const st = $derived(globalMode.status);
  let info = $state<HelperStatus | null>(null);

  $effect(() => watchExtension()); // asks the extension every 2 s while this page shows
  $effect(() => {
    helper.connected; // ask again as soon as the helper comes or goes
    const stop = pollGlobal();
    const ask = async () => { info = await helperInfo(); };
    void ask();
    const t = setInterval(ask, 2000);
    return () => { stop(); clearInterval(t); };
  });
  // the mode menu's "Set up": scroll to the row that needs something
  $effect(() => {
    const what = nav.toSetup;
    if (!what) return;
    nav.toSetup = null;
    void tick().then(() => { const el = document.querySelector<HTMLElement>(`[data-setup="${what}"]`); el?.scrollIntoView({ block: "center" }); el?.focus(); });
  });

  const autostart = async (on: boolean) => { await helperAutostart(on); info = await helperInfo(); };
  const vol = $derived(app.windowsVolume);
  // what the mode needs comes first; a row that is ready or not needed has one short line
  const needs = $derived({ extension: mode === "tabs" || mode === "web", helper: usesSystem(mode), apo: mode === "computer" });
  const NOT = "Not needed in this mode.";
  const rank = (k: "extension" | "helper" | "apo", ready: boolean) => (needs[k] ? (ready ? 2 : 1) : 3);
  const helperLine = $derived([!usesSystem(mode) ? "Not used in this mode." : vol.available ? `System volume ${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}.` : "It cannot read this output.", helper.via === "extension" ? "Connected through the extension." : ""].filter(Boolean).join(" "));
  const tabs = $derived(x ? (x.tabs ? `On ${x.tabs} ${x.tabs === 1 ? "tab" : "tabs"} now.` : "Off. Click the Dreepy icon on a tab that plays sound.") : "");
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">{modeTitle(mode)}</h3></div>
  <p class="sec-sub">{line}</p>
  {#if needsSetup()}<p class="sec-sub err" role="alert">Something this mode needs is missing. Set it up below.</p>{/if}
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Setup</h3></div>
  <p class="sec-sub">What the modes need. A mode that needs something missing stays greyed out in the Mode menu until it is here.</p>
  <div class="set-card cards">
    {#if mode === "music"}<div class="lab set-row" style:order="0"><div class="t">Ready<small>Nothing to install for this mode.</small></div></div>{/if}
    <div class="lab set-row" data-setup="extension" tabindex="-1" style:order={rank("extension", !!x && !oldExt)}>
      {#if x && !oldExt}
        <div class="t">Extension {x.version} installed<small>{needs.extension ? tabs : NOT}</small></div>
      {:else if x}
        <div class="t">Extension {x.version} installed: update it<small>{needs.extension ? "This version has no web volume. Download the newest zip, unpack it over the old folder and reload it on the extensions page." : NOT}</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
      {:else}
        <div class="t">{ext.asked ? "Extension not installed in this browser" : "Looking for the extension"}<small>{needs.extension ? "For Music + browser tabs and Web volume. Chrome or Edge: download the zip, unpack it, then on the extensions page turn on Developer mode and choose Load unpacked." : NOT}</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
      {/if}
    </div>
    <div class="lab set-row" data-setup="helper" tabindex="-1" style:order={rank("helper", helper.connected && !globalMode.old)}>
      {#if helper.connected && !globalMode.old}
        <div class="t">Helper running{info ? `, version ${info.version}` : ""}<small>{helperLine}</small></div>
      {:else if helper.connected}
        <div class="t">The helper needs an update<small>{needs.helper ? `Download the newest ${helperFile} and ${helperOpen}.` : NOT}</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
      {:else}
        <div class="t">Helper not connected<small>{needs.helper ? `For Music + browser tabs and Whole computer: a small program that reads your system volume. Download ${helperFile} and ${helperOpen} once, then connect. Your browser may ask to allow local network access.` : NOT}</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
        <a class="btn" href={HELPER_LAUNCH_URL} onclick={useHelper}>Start</a>
        <button class="btn primary" onclick={useHelper}>Connect</button>
      {/if}
    </div>
    <div class="lab set-row" data-setup="apo" tabindex="-1" style:order={rank("apo", !!st?.supported)}>
      {#if st?.supported}
        <div class="t">{where} ready<small>{needs.apo ? "Whole computer sets the gain and EQ there." : NOT}</small></div>
      {:else if st}
        <div class="t" class:err={needs.apo}>{st.problem ?? `${where} was not found.`}<small>{needs.apo ? `Whole computer needs ${where}${linux ? " 8.2.8 or newer, with a second Equalizer effect added at the end of its output effects" : " installed and turned on for your output device"}.` : NOT}</small></div>
        {#if !linux}<a class="btn" href={APO_URL} target="_blank" rel="noreferrer">Download</a>{/if}
      {:else}
        <div class="t">{where}<small>{needs.apo ? "For Whole computer. It is checked once the helper is connected." : NOT}</small></div>
      {/if}
    </div>
  </div>
</section>

{#if mode !== "music"}
  <section class="set-sec">
    <div class="set-sec-hd"><h3 class="sec-title">Settings for this mode</h3></div>
    <div class="set-card">
      {#if mode === "web"}
        <div class="set-row web"><div class="lab"><div class="t">Web volume<small>The volume of browser tabs, also in the extension's popup and the Mode menu. Your system volume is ignored: leave it where it is.</small></div></div><WebVolume /></div>
      {/if}
      {#if mode === "tabs" || mode === "web"}
        {#if x}
          <div class="lab set-row">
            <div class="t">Live correction<small>Tabs cannot be measured first, so each track's loudness is estimated as it plays and brought to the level of your own songs.</small></div>
            <Switch label="Live correction" checked={x.liveCorrection} onchange={setLiveCorrection} />
          </div>
        {:else}
          <div class="lab set-row"><div class="t">Live correction<small>Needs the browser extension.</small></div></div>
        {/if}
      {/if}
      {#if mode === "tabs"}
        <div class="lab set-row"><div class="t">System volume<small>{vol.available ? "Read by the helper. Dreepy's boost follows it." : "Not read: start the helper."}</small></div><span class="read">{vol.available ? `${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}` : "-"}</span></div>
      {/if}
      {#if mode === "computer"}<GlobalRows />{/if}
      {#if (mode === "tabs" || mode === "computer") && info}
        <div class="lab set-row">
          <div class="t">Start with Windows<small>The helper starts when you sign in.</small></div>
          <Switch label="Start the helper with Windows" checked={info.autostart} onchange={autostart} />
        </div>
      {/if}
    </div>
  </section>
{/if}

<style>
  a.btn { text-decoration: none; }
  .cards { display: flex; flex-direction: column; } /* the rows come in the order the mode needs them */
  .err { color: var(--error); }
  .read { font-weight: 600; font-variant-numeric: tabular-nums; }
  .web { flex-direction: column; align-items: stretch; gap: 8px; }
  [data-setup]:focus-visible { outline-offset: -2px; }
</style>
