<script lang="ts">
  // Export and import of all settings, and the reset of this page's settings (the EQ goes back to the built-in profile).
  import { BUILTIN_ID, DEFAULT_PROFILE_NAME, DEFAULT_SETTINGS } from "../../shared/defaults";
  import { switchProfile } from "../../shared/profiles";
  import { readExport } from "../../shared/settings";
  import { changeProfile } from "../core/store.svelte";
  import { nav } from "../player/nav.svelte";
  import { exportSettings, importSettings } from "./export";

  let problem = $state("");
  let file: HTMLInputElement;
  const attempt = async (what: string, run: () => Promise<void>) => {
    problem = "";
    try { await run(); } catch (err) { problem = `${what} failed: ${(err as Error).message}`; }
  };
  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement, f = input.files?.[0];
    input.value = "";
    if (f) await attempt("Import", async () => {
      const x = readExport(await f.text());
      if (!x) throw new Error("this is not a Dreepy settings file, or it is damaged.");
      nav.confirm = { title: "Import settings", message: "Replace all your settings and profiles with the ones in this file?", label: "Replace", run: () => void attempt("Import", () => importSettings(x)) };
    });
  }

  const ask = () => (nav.confirm = { title: "Reset to defaults", message: `Go back to the built-in profile "${DEFAULT_PROFILE_NAME}" with default headphones, markers, gain and boost amount, and the loudness lab off? Your other profiles and Set by ear results stay.`, label: "Reset", run: reset });
  const reset = () => void changeProfile((s) => {
    const d = structuredClone(DEFAULT_SETTINGS);
    switchProfile(s, BUILTIN_ID); // the defaults are the built-in profile; the others stay
    s.eqEnabled = d.eqEnabled; s.fixedEnabled = d.fixedEnabled; s.volumeEqEnabled = d.volumeEqEnabled; s.boostAmount = d.boostAmount;
    s.gear = d.gear; s.markers = d.markers; s.volumeWarnPercent = d.volumeWarnPercent; s.preampDb = d.preampDb;
    s.levelUnit = d.levelUnit;
    delete s.loudnessLab;
  });
</script>
<div class="set-card">
  <div class="lab set-row"><div class="t">All settings{#if problem}<small role="alert">{problem}</small>{/if}</div>
    <div class="io"><button class="btn" onclick={() => file.click()}>Import</button><button class="btn" onclick={() => attempt("Export", exportSettings)}>Export</button></div>
    <input bind:this={file} hidden type="file" accept=".json,application/json" onchange={pick} /></div>
  <div class="lab set-row"><div class="t">Defaults</div><button class="btn danger" onclick={ask}>Reset to defaults</button></div>
</div>

<style>
  .io { display: flex; gap: 8px; }
</style>
