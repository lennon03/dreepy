<script lang="ts">
  // Web version: the Chrome extension (this app's EQ on other tabs) and the volume helper (the system volume).
  import { HELPER_LAUNCH_URL, type ExtensionStatus, type HelperStatus } from "../../shared/extension";
  import { app } from "../core";
  import { extensionRequest } from "../core/extension-link";
  import { helper, helperAutostart, helperInfo, useHelper } from "../core/helper.svelte";
  import Switch from "../player/ui/Switch.svelte";

  const RELEASES = "https://github.com/lennon03/dreepy/releases";
  let ext = $state<ExtensionStatus | null>(null);
  let info = $state<HelperStatus | null>(null);
  let asked = $state(false);

  async function refresh() {
    [ext, info] = await Promise.all([extensionRequest({ type: "status" }), helperInfo()]);
    asked = true;
  }
  $effect(() => {
    helper.connected; // ask again as soon as the helper comes or goes
    void refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  });

  const live = async (on: boolean) => { ext = await extensionRequest({ type: "live", on }); };
  const autostart = async (on: boolean) => { await helperAutostart(on); await refresh(); };
  const vol = $derived(app.windowsVolume);
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Browser extension</h3></div>
  <p class="sec-sub">Puts your profile, its volume boost and your EQ on any tab, such as YouTube. Everything you change here reaches it at once.</p>
  <div class="set-card">
    {#if ext}
      <div class="lab set-row"><div class="t">Installed, version {ext.version}<small>{ext.tabs ? `On ${ext.tabs} ${ext.tabs === 1 ? "tab" : "tabs"} now.` : "Off. Click the Dreepy icon on a tab that plays sound."}</small></div></div>
      <div class="lab set-row">
        <div class="t">Live correction<small>Tabs cannot be measured first, so each track's loudness is estimated as it plays and brought to the level of your own songs.</small></div>
        <Switch label="Live correction" checked={ext.liveCorrection} onchange={live} />
      </div>
    {:else}
      <div class="lab set-row">
        <div class="t">{asked ? "Not installed in this browser" : "Looking for the extension"}<small>Chrome or Edge. Download the zip, unpack it, then on the extensions page turn on Developer mode and choose Load unpacked.</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
      </div>
    {/if}
  </div>
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Volume helper</h3></div>
  <p class="sec-sub">A small Windows program in the tray. It lets Dreepy read your system volume, so the boost follows it.</p>
  <div class="set-card">
    {#if helper.connected}
      <div class="lab set-row">
        <div class="t">Running{info ? `, version ${info.version}` : ""}<small>{vol.available ? `System volume ${Math.round(vol.scalar * 100)}% (${vol.db.toFixed(1)} dB)${vol.muted ? ", muted" : ""}` : "It cannot read this output."}{helper.via === "extension" ? ", through the extension" : ""}</small></div>
      </div>
      {#if info}
        <div class="lab set-row">
          <div class="t">Start with Windows<small>The helper starts when you sign in.</small></div>
          <Switch label="Start the helper with Windows" checked={info.autostart} onchange={autostart} />
        </div>
      {/if}
    {:else}
      <div class="lab set-row">
        <div class="t">Not connected<small>Only needed for the boost to follow your Windows volume. Download DreepyHelper.exe and open it once, then connect. Your browser may ask to allow local network access.</small></div>
        <a class="btn" href={RELEASES} target="_blank" rel="noreferrer">Download</a>
        <a class="btn" href={HELPER_LAUNCH_URL} onclick={useHelper}>Start</a>
        <button class="btn primary" onclick={useHelper}>Connect</button>
      </div>
    {/if}
  </div>
</section>

<style>
  a.btn { text-decoration: none; }
</style>
