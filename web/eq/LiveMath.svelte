<script lang="ts">
  import { app } from "../core";
  import { fmt, sgn } from "./util";

  const live = $derived(app.live);
  const flat = $derived(app.settings.gear.flatAtDb);
</script>

<table>
  <tbody>
    {#each live.rows as r}
      <tr><td>{r.label}</td><td class="n">{sgn(r.db, 2)} dB</td></tr>
    {/each}
    <tr class="sum"><td>Level at the ear</td><td class="n">{fmt(live.levelDb, 2)} dB</td></tr>
    <tr><td>d = flat at ({fmt(flat, 1)}) - level, at least 0</td><td class="n">{fmt(live.belowFlatDb, 2)} dB</td></tr>
  </tbody>
</table>

<table class="g">
  <thead><tr><th>Group</th><th>u</th><th>u^p (curve)</th><th>Boost (largest filter)</th></tr></thead>
  <tbody>
    {#each live.groups as g}
      <tr>
        <td>{g.name} <span class="muted">({g.curve}{g.curve === "power" ? ` ${fmt(g.power, 2)}` : ""})</span></td>
        <td class="n">{fmt(g.u, 3)}</td>
        <td class="n">{fmt(g.shaped, 3)}</td>
        <td class="n">{sgn(g.boostDb, 2)} dB</td>
      </tr>
    {/each}
  </tbody>
</table>

<table>
  <tbody>
    <tr><td>Peak boost of all filters</td><td class="n">{fmt(live.peakBoostDb, 2)} dB</td></tr>
    <tr><td>ReplayGain applied + player volume</td><td class="n">{sgn(live.replayGainDb + live.playerVolumeDb, 2)} dB</td></tr>
    <tr><td>Clip cut</td><td class="n">{sgn(live.clipCutDb, 2)} dB</td></tr>
    <tr class="sum"><td>Final level (level + clip cut)</td><td class="n">{fmt(live.finalLevelDb, 2)} dB</td></tr>
  </tbody>
</table>
<p class="muted note">Live from the same function the audio uses.</p>

<style>
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 13px; }
  td, th { padding: 3px 8px; border-bottom: 1px solid var(--border); text-align: left; }
  th { color: var(--text-2); font-weight: 500; font-size: 12px; }
  .n { text-align: right; font-variant-numeric: tabular-nums; }
  th:not(:first-child) { text-align: right; }
  .sum td { font-weight: 600; border-bottom-color: var(--border); }
  .note { font-size: 12px; margin: 0; }
</style>
