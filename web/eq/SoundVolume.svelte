<script lang="ts">
  // The volume on the Sound page when it stands alone (in the player its bar has it). In the player's place: the player volume, with the
  // test song to hear it. Elsewhere: the volume the boost follows there, the system's or the tabs'.
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { hasPlayer } from "../../shared/mode";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { app, player } from "../core";
  import { currentPlace } from "../core/mode.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Range from "../ui/Range.svelte";
  import { loud, setSystemScalar } from "./loud.svelte";
  import WebVolume from "./WebVolume.svelte";
  import { fmtPlayerVolume } from "./util";

  const there = $derived(hasPlayer(currentPlace()));
  const db = $derived(app.settings.playerVolumeDb);
  const pos = $derived(dbToPos(db, PLAYER_MIN_DB, 0));
  const scalar = $derived(app.windowsVolume.scalar);
  onDestroy(() => void player.stopTest());
</script>

<div class="vline">
  {#if there}
    <button class="pp" aria-label={player.testing ? "Stop" : "Play a test song"} onclick={() => void (player.testing ? player.stopTest() : player.startTest())}>
      <Icon name={player.testing ? "player-pause" : "player-play"} size={16} /></button>
    <Icon name="volume" size={20} />
    <div class="grow"><Range label="Volume" disabled={loud.direct} value={pos} step={0.005} text={loud.direct ? loud.spoken : fmtPlayerVolume(db)} oninput={(p) => (app.settings.playerVolumeDb = posToDb(p, PLAYER_MIN_DB, 0))} /></div>
    <output>{loud.direct ? "Direct" : `${Math.round(pos * 100)}%`}</output>
  {:else if loud.systemDb !== null}
    <Icon name="volume" size={20} />
    <div class="grow"><Range label="System volume" disabled={loud.direct} value={scalar} step={0.01} text="{Math.round(scalar * 100)}%" oninput={setSystemScalar} /></div>
    <output>{Math.round(scalar * 100)}%</output>
  {:else if currentPlace() === "browser"}
    <div class="grow"><WebVolume /></div>
  {:else}
    <Icon name="volume" size={20} /><span class="grow muted">System volume needs the helper</span>
  {/if}
</div>

<style>
  .vline { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 20px; border-top: 1px solid var(--line); }
  .pp { display: flex; flex: none; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; background: var(--bg3); }
  .pp:hover { background: var(--secondary-hover); }
  .vline > :global(.icon) { color: var(--text2); }
  .grow { flex: 1; min-width: 0; }
  output { flex: none; min-width: 3em; text-align: right; font-weight: 500; }
</style>
