<script lang="ts">
  import { app } from "../core";
  import BoostChart from "./BoostChart.svelte";
  import Gear from "./Gear.svelte";
  import Groups from "./Groups.svelte";
  import LiveMath from "./LiveMath.svelte";
  import Preview from "./Preview.svelte";
  import SetByEar from "./SetByEar.svelte";

  let gearOpen = $state(false);
</script>

<div class="eq">
  <header>
    <h1>Equalizer</h1>
    <label class="master"><input type="checkbox" checked={app.settings.eqEnabled} onchange={(ev) => (app.settings.eqEnabled = (ev.currentTarget as HTMLInputElement).checked)} /> EQ on (master switch, changes the sound)</label>
    <button class="btn" class:primary={gearOpen} onclick={() => (gearOpen = !gearOpen)} aria-expanded={gearOpen}>Gear &amp; settings</button>
  </header>

  {#if gearOpen}<section><h2>Gear</h2><Gear /></section>{/if}
  <section><h2>Preview</h2><Preview /></section>
  <section><h2>Boost by volume</h2><BoostChart /></section>
  <section><h2>Presets and groups</h2><Groups /></section>
  <section><h2>Live math</h2><LiveMath /></section>
  <section><h2>Set by ear</h2><SetByEar /></section>
</div>

<style>
  .eq { height: 100%; overflow-y: auto; padding: 16px 20px 40px; background: var(--bg-primary); color: var(--text); user-select: text; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .master { display: flex; gap: 6px; align-items: center; margin-left: auto; margin-right: 12px; font-size: 13px; }
  h1 { font-size: 20px; }
  section { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; margin-bottom: 14px; max-width: 980px; }
  h2 { font-size: 15px; margin-bottom: 10px; }
</style>
