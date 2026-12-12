<script lang="ts">
  // The user's quietest and loudest volume, found with the built-in test song. Levels can then be shown as a percentage of it.
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { app, player } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { fmt, fmtLevel } from "./util";

  const MIN_SPAN_DB = 10;
  const START_DB = -50;
  let step = $state(0); // 0 idle, 1 quietest, 2 loudest
  let minDb = $state(0);
  let before: number | null = null;

  const live = $derived(app.live);
  const saved = $derived(app.settings.hearingRange);
  const span = $derived(live.levelDb - minDb);
  const win = $derived(app.windowsVolume);
  const vol = $derived(app.settings.playerVolumeDb);

  function start() {
    before = app.settings.playerVolumeDb;
    app.settings.playerVolumeDb = Math.min(before, START_DB); // never starts louder than it was
    step = 1;
    void player.startTest();
  }
  function end() {
    void player.stopTest();
    if (before !== null) app.settings.playerVolumeDb = before;
    before = null;
    step = 0;
  }
  // also runs when the tab changes or the settings window closes
  onDestroy(end);

  function saveMin() { minDb = app.live.levelDb; step = 2; }
  function saveMax() {
    if (span < MIN_SPAN_DB) return;
    app.settings.hearingRange = { minDb, maxDb: app.live.levelDb };
    app.settings.levelUnit = "percent";
    end();
  }
</script>

{#if step === 0}
  <p class="muted">Play a test song and mark the quietest and the loudest volume you listen at. Levels are then shown as a percentage between them: 0% is your quietest, 100% your loudest.
    This changes how levels are shown, not the sound.</p>
  {#if saved}
    <div class="box">
      <p>Your range: {fmt(saved.minDb, 1)} to {fmt(saved.maxDb, 1)} dB. Now at {fmtLevel(live.levelDb)}.</p>
      <div class="row">
        <span>Show levels as</span>
        <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
        <button class="btn danger" onclick={() => (app.settings.hearingRange = null)}>Delete range</button>
      </div>
      <p class="muted small">Measure again after changing the gear, trim, DAC volume or earphones.</p>
    </div>
  {/if}
  <button class="btn primary" onclick={start}>{saved ? "Measure again" : "Set my range"}</button>
{:else}
  <div class="box">
    {#if step === 1}
      <p><b>Step 1 of 2: quietest.</b> Lower the volume until you can only just follow the song.</p>
    {:else}
      <p><b>Step 2 of 2: loudest.</b> Raise the volume slowly to the loudest you are <b>comfortable</b> with, not the loudest possible.</p>
    {/if}
    <LevelSlider label="Test volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`}
      oninput={(v) => (app.settings.playerVolumeDb = v)} />
    <p class="muted small">This is the player volume. System volume also counts{win.available ? ` (now ${Math.round(win.scalar * 100)}%)` : ""}: change it if the slider runs out, and lower the slider first.</p>
    {#if step === 2 && span < MIN_SPAN_DB}<p class="warn">Raise it at least {MIN_SPAN_DB} dB above your quietest (now {fmt(span, 1)} dB).</p>{/if}
    <div class="row">
      {#if step === 1}
        <button class="btn primary" onclick={saveMin}>This is my quietest</button>
      {:else}
        <button class="btn primary" onclick={saveMax} disabled={span < MIN_SPAN_DB}>This is my loudest</button>
        <button class="btn" onclick={() => (step = 1)}>Back</button>
      {/if}
      <button class="btn" onclick={() => void (player.testing ? player.stopTest() : player.startTest())}>{player.testing ? "Stop test song" : "Play test song"}</button>
      <button class="btn" onclick={end}>Cancel</button>
    </div>
  </div>
{/if}

<style>
  p, .box { font-size: 14px; line-height: 21px; }
  p { margin: 0 0 10px; }
  .box { padding: 12px; margin-bottom: 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 12px 0; }
  .unit { width: 120px; }
  .small { font-size: 12px; margin: 8px 0 0; }
</style>
