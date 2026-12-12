<script lang="ts">
  // Export of all settings, and the reset of this page's settings (the EQ goes back to the built-in profile).
  import { BUILTIN_ID, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "../../shared/defaults";
  import { switchProfile } from "../../shared/profiles";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import { exportSettings } from "./export";
  import { foldCap } from "./util";

  let exportError = $state("");
  async function save() {
    exportError = "";
    try { await exportSettings(); } catch (err) { exportError = `Export failed: ${(err as Error).message}`; }
  }

  const ask = () => (nav.confirm = { title: "Reset to defaults", message: `Switch to the built-in profile "${DEFAULT_PROFILE_NAME}" (your own profiles and Set by ear results stay), and reset this gear profile's gear and markers, and the gains?`, label: "Reset", run: reset });
  function reset() {
    const d = structuredClone(DEFAULT_SETTINGS);
    const s = app.settings;
    foldCap();
    player.boostOverride = null;
    s.eqEnabled = d.eqEnabled; s.fixedEnabled = d.fixedEnabled; s.volumeEqEnabled = d.volumeEqEnabled;
    app.forked = null;
    switchProfile(s, BUILTIN_ID); // the defaults are the built-in profile; the others stay
    s.markers = d.markers; s.levelUnit = d.levelUnit; s.volumeWarnPercent = d.volumeWarnPercent;
    s.gear = d.gear; // the active gear profile's content; the other profiles stay
    s.preampDb = d.preampDb;
  }
</script>
<div class="col">
  <div class="lab"><div class="t">Export all settings<small>{exportError || "One JSON file: EQ and gear profiles, gains, folders, imported curves and layout."}</small></div><button class="btn" onclick={save}>Export JSON</button></div>
  <div class="lab"><div class="t">Defaults</div><button class="btn danger" onclick={ask}>Reset to defaults</button></div>
</div>
<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
</style>
