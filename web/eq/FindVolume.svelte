<script lang="ts">
  // Find my volume: for gear whose sensitivity and DAC volume are not known. The loudest comfortable volume counts as comfortDb;
  // that sets the level scale and moves the markers with it. Opened from the Gear settings.
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { calibrate, setComfort } from "../../shared/gear";
  import { capDb } from "../../shared/math";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import PageTitle from "./PageTitle.svelte";
  import { fmt, foldCap } from "./util";

  const START_DB = -50;
  let phase = $state<"idle" | "measuring" | "done">("idle");
  let before: number | null = null;

  const s = $derived(app.settings);
  const live = $derived(app.live);
  const win = $derived(app.windowsVolume);
  const vol = $derived(s.playerVolumeDb);
  const sounding = $derived(player.playing || player.testing); // nothing to take in silence
  const measuring = $derived(phase === "measuring");
  const put = $derived({ iem: "Put on your IEM.", headphones: "Put on your headphones.", speakers: "Go to your listening spot." }[s.gear.kind]);

  function start() {
    foldCap(); // the volume put back at the end must not get louder when the cap moves up
    before = s.playerVolumeDb;
    s.playerVolumeDb = Math.min(before, START_DB); // never starts louder than it was
    phase = "measuring";
    player.measuring = true;
    if (!player.playing) void player.startTest(); // music that is already playing is used as it is
  }
  function end() {
    void player.stopTest();
    player.measuring = false;
    if (before !== null) s.playerVolumeDb = before;
    before = null;
  }
  // also runs when the tab changes or the settings window closes
  onDestroy(end);
  function take() {
    calibrate(s, app.live.levelDb);
    end();
    phase = "done";
  }
  function cancel() { end(); phase = "idle"; }
  $effect(() => nav.stopWith(phase === "measuring", cancel)); // Escape cancels the measurement first (S4)
</script>
<svelte:window onkeydown={(e) => nav.escape(e)} />
<header class="panel hd"><div class="set-hd"><PageTitle /></div></header>
<section class="panel body">
  <Scroll memo="volume"><div class="set-col"><section class="set-sec">
    <div class="set-card pad">
      <ol>
        <li>{put} Set the system volume where you normally keep it, and play music you know, or the test song.</li>
        <li>Raise the slider slowly to the loudest volume that is still comfortable, not the loudest possible.</li>
        <li>Press the button.</li>
      </ol>
      <p>This volume is counted as <NumInput value={s.gear.comfortDb} min={50} max={110} step={1} decimals={0} disabled={measuring} onchange={(v) => setComfort(s, v)} title="Loudest comfortable volume, dB" /> dB. That is an assumption, not a measurement. Your loudest marker, the volume cap, moves there, and the other markers move along.</p>
    </div>
    {#if phase === "measuring"}
      <div class="set-card pad">
        <LevelSlider label="Test volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`}
          oninput={(v) => (s.playerVolumeDb = v)} />
        <p class="muted small">This is the player volume. System volume also counts{win.available ? ` (now ${Math.round(win.scalar * 100)}%)` : ""}: change it if the slider runs out, and lower the slider first.</p>
        {#if !sounding}<p class="warn">Nothing is playing. Play your music from the bar below, or the test song.</p>{/if}
        <div class="row">
          <button class="btn primary" onclick={take} disabled={!sounding || vol <= PLAYER_MIN_DB}>This is my loudest comfortable volume</button>
          <button class="btn" onclick={() => void (player.testing ? player.stopTest() : player.startTest())}>{player.testing ? "Stop test song" : "Play test song"}</button>
          <button class="btn" onclick={cancel}>Cancel</button>
        </div>
      </div>
    {:else}
      <div class="set-card pad">
        {#if phase === "done"}
          <p>Done. Your loudest comfortable volume counts as {fmt(s.gear.comfortDb, 0)} dB, and the volume cap is at {fmt(capDb(s.markers) ?? s.gear.comfortDb, 0)} dB.</p>
        {/if}
        <div class="row">
          {#if phase === "done"}
            <button class="btn primary" onclick={start}>Do it again</button>
            <button class="btn" onclick={() => { nav.main.page = "gear"; nav.openTab("main"); }}>Back to Gear &amp; volume</button>
          {:else}
            <button class="btn primary" onclick={start}>Start</button>
          {/if}
        </div>
      </div>
    {/if}
  </section></div></Scroll>
</section>
<style>
  .hd { flex: none; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  p, li { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 8px; }
  p:last-child, ol:last-child { margin-bottom: 0; }
  ol { margin: 0 0 8px; padding-left: 20px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  .row:first-child { margin-top: 0; }
  .small { font-size: 12px; margin: 8px 0 0; }
</style>
