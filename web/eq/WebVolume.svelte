<script lang="ts">
  // The volume of browser tabs that do not follow the system volume (kept by the extension), in % like the player's slider. On the Sound page.
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { ext, setWebVolume } from "../core/ext.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { fmtPlayerVolume } from "./util";

  const db = $derived(ext.status?.webVolumeDb);
  const set = (p: number) => setWebVolume(posToDb(p, PLAYER_MIN_DB, 0));
</script>

{#if db === undefined}
  <p class="sec-sub note">{ext.status ? "Update the browser extension to set the tab volume." : "The tab volume needs the browser extension."}</p>
{:else}
  <LevelSlider label="Tab volume" text={fmtPlayerVolume(db)} value={dbToPos(db, PLAYER_MIN_DB, 0)} min={0} max={1} step={0.005} oninput={set} />
{/if}

<style>
  .note { margin: 0; }
</style>
