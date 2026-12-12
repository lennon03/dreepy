<script lang="ts">
  // The user's volume markers, found with their own music or the built-in test song. Only the loudest is required: it caps the volume.
  // With both ends, levels can be shown as a percentage.
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { app, player } from "../core";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import NumInput from "./NumInput.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { MARKS, fmt, fmtLevel, marksOf } from "./util";

  const MIN_SPAN_DB = 10;
  const START_DB = -50;
  let step = $state(0); // 0 idle, else 1 + index into MARKS
  let got = $state<(number | null)[]>([]); // per marker; null: skipped
  let only = $state(false); // measuring one marker of a saved range
  let before: number | null = null;

  const live = $derived(app.live);
  const saved = $derived(app.settings.hearingRange);
  const mark = $derived(MARKS[step - 1]);
  const last = $derived(step === MARKS.length);
  // each marker lies between its neighbours, and the loudest well above barely audible
  const set = (v: (number | null | undefined)[]) => v.filter((x) => typeof x === "number");
  const bounds = (values: (number | null | undefined)[], i: number): [number, number] => [
    Math.max(-Infinity, ...set(values.slice(0, i)).map((v) => v + 0.5),
      i === MARKS.length - 1 && typeof values[0] === "number" ? values[0] + MIN_SPAN_DB : -Infinity),
    Math.min(Infinity, ...set(values.slice(i + 1)).map((v) => v - 0.5),
      i === 0 && typeof values[MARKS.length - 1] === "number" ? values[MARKS.length - 1]! - MIN_SPAN_DB : Infinity),
  ];
  const savedValues = $derived(MARKS.map((m) => saved?.[m.key] ?? null));
  // while going through all of them, only the earlier steps count
  const limits = $derived(step ? bounds(only ? got : got.slice(0, step - 1).concat(Array(MARKS.length - step + 1).fill(null)), step - 1) : [0, 0]);
  const win = $derived(app.windowsVolume);
  const vol = $derived(app.settings.playerVolumeDb);
  const sounding = $derived(player.playing || player.testing); // nothing to mark in silence

  function start(one?: number) {
    before = app.settings.playerVolumeDb;
    app.settings.playerVolumeDb = Math.min(before, START_DB); // never starts louder than it was
    only = one !== undefined;
    got = only ? [...savedValues] : [];
    step = (one ?? 0) + 1;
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
  function save(values: (number | null)[]) {
    const [minDb = null, lowDb = null, midDb = null, highDb = null, maxDb] = values;
    app.settings.hearingRange = { minDb, lowDb, midDb, highDb, maxDb: maxDb! };
  }
  function take() {
    if (!only && !last) return record(app.live.levelDb);
    const values = [...got];
    values[step - 1] = app.live.levelDb;
    save(values);
    if (!only) app.settings.levelUnit = values[0] === null ? "db" : "percent";
    end();
  }
  function change(i: number, db: number | null) {
    const values = [...savedValues];
    values[i] = db;
    save(values);
  }
</script>

{#if step === 0}
  <p class="muted">Play your own music or the test song and mark your volumes, from barely audible to dangerously high. Only the last one is required: the player never goes louder than it, so you cannot blast it by accident.
    With barely audible marked too, levels are shown as a percentage between those two. The markers show in the preview.</p>
  {#if saved}
    <div class="box">
      <p>Volume capped at {fmt(saved.maxDb, 1)} dB. Now at {fmtLevel(live.levelDb)}.</p>
      {#each MARKS as m, i}
        {@const [lo, hi] = bounds(savedValues, i)}
        <div class="marker">
          <b style:color={m.color}>{m.name}</b>
          {#if savedValues[i] !== null}
            <NumInput value={savedValues[i]!} min={Math.max(-20, lo)} max={Math.min(120, hi)} step={0.5} decimals={1} onchange={(v) => change(i, v)} title={`${m.name}, dB`} />
            <span class="muted">dB{saved.minDb !== null && app.settings.levelUnit === "percent" ? ` · ${fmtLevel(savedValues[i]!)}` : ""}</span>
          {:else}<span class="muted">not set</span>{/if}
          <span class="grow"></span>
          <button class="btn" onclick={() => start(i)}>Measure</button>
          <button class="btn minimal" aria-label={`Remove ${m.name}`} disabled={i === MARKS.length - 1 || savedValues[i] === null} onclick={() => change(i, null)}><Icon name="trash" size={14} /></button>
        </div>
      {/each}
      <div class="row">
        {#if saved.minDb !== null}
          <span>Show levels as</span>
          <div class="unit"><Seg label="Show levels as" value={app.settings.levelUnit} options={[{ id: "percent", label: "%" }, { id: "db", label: "dB" }]} onpick={(v) => (app.settings.levelUnit = v)} /></div>
        {/if}
        <span class="grow"></span>
        <button class="btn danger" onclick={() => (app.settings.hearingRange = null)}>Delete range</button>
      </div>
      <p class="muted small">Measure again after changing the gear, trim, DAC volume or earphones.</p>
    </div>
  {/if}
  <button class="btn primary" onclick={() => start()}>{saved ? "Measure all again" : "Set my range"}</button>
{:else}
  <div class="box">
    <p><b>{only ? "" : `Step ${step} of ${MARKS.length}: `}{mark.name}{only || last ? "" : " (optional)"}.</b> {mark.help}</p>
    <LevelSlider label="Test volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`}
      oninput={(v) => (app.settings.playerVolumeDb = v)} />
    <p class="muted small">This is the player volume. System volume also counts{win.available ? ` (now ${Math.round(win.scalar * 100)}%)` : ""}: change it if the slider runs out, and lower the slider first.</p>
    {#if sounding && live.levelDb < limits[0] && Number.isFinite(limits[0]) && (only || step > 1)}<p class="warn">Raise it {fmt(limits[0] - live.levelDb, 1)} dB more: it has to be above the marker below it.</p>{/if}
    {#if sounding && live.levelDb > limits[1]}<p class="warn">Lower it {fmt(live.levelDb - limits[1], 1)} dB: it has to be below the marker above it.</p>{/if}
    {#if !sounding}<p class="warn">Nothing is playing. Play your music from the bar below, or the test song.</p>{/if}
    <div class="row">
      <button class="btn primary" onclick={take} disabled={!sounding || vol <= PLAYER_MIN_DB || live.levelDb < limits[0] || live.levelDb > limits[1]}>This is {mark.name.toLowerCase()}</button>
      {#if !only && !last}<button class="btn" onclick={() => record(null)}>Skip</button>{/if}
      {#if !only && step > 1}<button class="btn" onclick={() => step--}>Back</button>{/if}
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
  .marker { display: flex; align-items: center; gap: 10px; padding: 4px 0; border-top: 1px solid var(--border); }
  .marker b { width: 130px; }
  .grow { flex: 1; }
  .small { font-size: 12px; margin: 8px 0 0; }
</style>
