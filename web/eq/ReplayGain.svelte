<script lang="ts">
  // ReplayGain is always on. Only the preamp is shown here; it is set in the equalizer. Global, not part of a gear profile.
  import { app } from "../core";
  import { nav } from "../player/nav.svelte";
  import { fmt } from "./util";
</script>
<div class="col">
  <div class="lab"><div class="t">ReplayGain<small>Always on: every song plays at the same loudness. Songs without a gain are measured first.</small></div></div>
  <div class="lab"><div class="t">Preamp<small>dB, added to every song. Set in the equalizer.</small></div>
    <span class="val">{fmt(app.settings.preampDb, 1)} dB</span>
    <button class="btn" onclick={() => { nav.eq.tab = "peq"; nav.openTab("equalizer"); }}>Open EQ</button></div>
</div>
<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
  .val { font-variant-numeric: tabular-nums; }
</style>
