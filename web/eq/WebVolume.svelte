<script lang="ts">
  // The volume of browser tabs in Web volume mode (kept by the extension), in % like the player's slider: one control for the mode menu
  // (compact) and Settings, Mode.
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { ext, setWebVolume } from "../core/ext.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { fmtPlayerVolume } from "./util";

  let { compact = false }: { compact?: boolean } = $props();
  const db = $derived(ext.status?.webVolumeDb);
  const set = (p: number) => setWebVolume(posToDb(p, PLAYER_MIN_DB, 0));
</script>

{#if db === undefined}
  <p class="sec-sub note">{ext.status ? "Update the browser extension to set the web volume." : "The web volume needs the browser extension."}</p>
{:else if compact}
  <Slider label="Web volume" text={fmtPlayerVolume(db)} value={dbToPos(db, PLAYER_MIN_DB, 0)} min={0} max={1} step={0.005} oninput={set} />
{:else}
  <LevelSlider label="Web volume" text={fmtPlayerVolume(db)} value={dbToPos(db, PLAYER_MIN_DB, 0)} min={0} max={1} step={0.005} oninput={set} />
{/if}

<style>
  .note { margin: 0; }
</style>
