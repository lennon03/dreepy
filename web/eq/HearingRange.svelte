<script lang="ts">
  // The user's volume markers, found with their own music or the built-in test song. Only the loudest is required: it caps the volume.
  // With both ends, levels can be shown as a percentage.
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { app, player } from "../core";
  import Seg from "../player/ui/Seg.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { MARKS, fmt, fmtLevel, marksOf } from "./util";

  const MIN_SPAN_DB = 10;
  const START_DB = -50;
  let step = $state(0); // 0 idle, else 1 + index into MARKS
  let got = $state<(number | null)[]>([]); // per marker; null: skipped
  let before: number | null = null;

  const live = $derived(app.live);
  const saved = $derived(app.settings.hearingRange);
  const mark = $derived(MARKS[step - 1]);
  const last = $derived(step === MARKS.length);
  // each marker must be louder than the ones before it, and the loudest well above barely audible
  const floor = $derived(Math.max(-Infinity, ...got.slice(0, step - 1).filter((v) => v !== null)));
  const needed = $derived(Math.max(floor + 0.5, last && typeof got[0] === "number" ? got[0] + MIN_SPAN_DB : -Infinity));
  const win = $derived(app.windowsVolume);
  const vol = $derived(app.settings.playerVolumeDb);
  const sounding = $derived(player.playing || player.testing); // nothing to mark in silence

  function start() {
    before = app.settings.playerVolumeDb;
    app.settings.playerVolumeDb = Math.min(before, START_DB); // never starts louder than it was
    got = [];
    step = 1;
    player.measuring = true;
    if (!player.playing) void player.startTest(); // music that is already playing is used as it is
  }
  function end() {
    void player.stopTest();
    player.measuring = false;
    if (before !== null) app.settings.playerVolumeDb = before;
    before = null;
    step = 0;
  }
  // also runs when the tab changes or the settings window closes
  onDestroy(end);

  function record(db: number | null) {
    got[step - 1] = db;
    step++;
  }
  function saveMax() {
    const [minDb = null, lowDb = null, midDb = null, highDb = null] = got;
    app.settings.hearingRange = { minDb, lowDb, midDb, highDb, maxDb: app.live.levelDb };
    app.settings.levelUnit = minDb === null ? "db" : "percent";
    end();
  }
</script>

{#if step === 0}
  <p class="muted">Play your own music or the test song and mark your volumes, from barely audible to dangerously high. Only the last one is required: the player never goes louder than it, so you cannot blast it by accident.
    With barely audible marked too, levels are shown as a percentage between those two. The markers show in the preview.</p>
  {#if saved}
    <div class="box">
      <p>Volume capped at {fmt(saved.maxDb, 1)} dB. Now at {fmtLevel(live.levelDb)}.</p>
      <p class="small">{#each marksOf(saved) as m}<span class="mk" style:color={m.color}>{m.name} {fmtLevel(m.db)}</span>{/each}</p>
      <div class="row">
        {#if saved.minDb !== null}
          <span>Show levels as</span>
          <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
        {/if}
        <button class="btn danger" onclick={() => (app.settings.hearingRange = null)}>Delete range</button>
      </div>
      <p class="muted small">Measure again after changing the gear, trim, DAC volume or earphones.</p>
    </div>
  {/if}
  <button class="btn primary" onclick={start}>{saved ? "Measure again" : "Set my range"}</button>
{:else}
  <div class="box">
    <p><b>Step {step} of {MARKS.length}: {mark.name.toLowerCase()}{last ? "" : " (optional)"}.</b> {mark.help}</p>
    <LevelSlider label="Test volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`}
      oninput={(v) => (app.settings.playerVolumeDb = v)} />
    <p class="muted small">This is the player volume. System volume also counts{win.available ? ` (now ${Math.round(win.scalar * 100)}%)` : ""}: change it if the slider runs out, and lower the slider first.</p>
    {#if live.levelDb < needed && sounding && step > 1}<p class="warn">Raise it {fmt(needed - live.levelDb, 1)} dB more: it has to be above the markers before it.</p>{/if}
    {#if !sounding}<p class="warn">Nothing is playing. Play your music from the bar below, or the test song.</p>{/if}
    <div class="row">
      <button class="btn primary" onclick={() => (last ? saveMax() : record(app.live.levelDb))} disabled={!sounding || vol <= PLAYER_MIN_DB || live.levelDb < needed}>This is {mark.name.toLowerCase()}</button>
      {#if !last}<button class="btn" onclick={() => record(null)}>Skip</button>{/if}
      {#if step > 1}<button class="btn" onclick={() => step--}>Back</button>{/if}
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
  .mk { display: inline-block; margin-right: 12px; font-weight: 600; }
  .small { font-size: 12px; margin: 8px 0 0; }
</style>
