<script lang="ts">
  import { flatAt } from "../../shared/math";
  import { app } from "../core";
  import { fmt, sgn } from "./util";

  const live = $derived(app.live);
  const flat = $derived(flatAt(app.settings));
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
    <tr><td>ReplayGain, preamp and player volume</td><td class="n">{sgn(live.replayGainDb + live.playerVolumeDb, 2)} dB</td></tr>
    <tr><td>Clip cut</td><td class="n">{sgn(live.clipCutDb, 2)} dB</td></tr>
    <tr class="sum"><td>Final level (level + clip cut)</td><td class="n">{fmt(live.finalLevelDb, 2)} dB</td></tr>
  </tbody>
</table>

<style>
  table { width: 100%; border-collapse: separate; border-spacing: 0; margin-bottom: 12px; font-size: 14px; line-height: 20px; border-radius: 6px; overflow: hidden; border: 1px solid var(--border); }
  td, th { padding: 4px 12px 5px; text-align: left; font-weight: 400; }
  tr:nth-child(even) td { background: var(--row-alt); }
  th { font-weight: 600; border-bottom: 1px solid var(--border); }
  td:first-child { color: var(--text2); }
  .n, th:not(:first-child) { text-align: right; }
  tr.sum td { font-weight: 600; color: var(--text); background: var(--row-current); }
</style>
