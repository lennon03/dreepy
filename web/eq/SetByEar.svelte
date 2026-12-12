<script lang="ts">
  import { onDestroy } from "svelte";
  import { PRESETS } from "../../shared/defaults";
  import type { EarPoint, ReplayGainMode } from "../../shared/types";
  import { app, player } from "../core";
  import NumInput from "./NumInput.svelte";
  import { atLevel, fmt, sgn } from "./util";

  const MIN_GAP_DB = 6;
  let step = $state(0); // 0 idle, 1 quiet, 2 loud, 3 review
  let oldMode: ReplayGainMode | null = null;
  let quiet = $state<EarPoint | null>(null);
  let loud = $state<EarPoint | null>(null);
  let songId = $state<number | null>(null);
  let loopSaved = $state<{ startSec: number; endSec: number } | null>(null);
  let boosts = $state<Record<string, number>>({});

  const cur = $derived(player.current);
  const live = $derived(app.live);
  const eqOn = $derived(app.settings.eqEnabled && app.settings.volumeEqEnabled);
  const untagged = $derived(cur !== null && cur.trackGainDb === null);
  const sameSong = $derived(cur !== null && cur.id === songId);
  const sameLoop = $derived(
    !!player.loop && !!loopSaved && player.loop.startSec === loopSaved.startSec && player.loop.endSec === loopSaved.endSec,
  );
  const gap = $derived(quiet ? live.levelDb - quiet.levelDb : 0);

  // ReplayGain stays on during the flow.
  $effect(() => {
    if (step > 0 && app.settings.replayGainMode === "off") app.settings.replayGainMode = "track";
  });

  function push() { player.boostOverride = { ...boosts }; }
  function setBoost(id: string, v: number) { boosts[id] = v; push(); }
  /** Start the sliders from the preset curve at the current level. */
  function seed() {
    const r = atLevel(app.live.levelDb, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true, setByEar: null } });
    const b: Record<string, number> = {};
    for (const g of r.groups) b[g.id] = Number.isFinite(g.boostDb) ? g.boostDb : 0;
    boosts = b;
    push();
  }
  function range(id: string): [number, number] {
    const g = app.settings.groups.find((x) => x.id === id);
    const big = g ? Math.max(0, ...g.filters.map((f) => Math.abs(f.gainDb))) : 0;
    const ext = Math.max(6, big * 2);
    const sign = g && g.filters.reduce((m, f) => (Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0) < 0 ? -1 : 1;
    return sign < 0 ? [-ext, Math.min(3, ext / 4)] : [Math.max(-3, -ext / 4), ext];
  }

  function start() {
    if (!player.current) return;
    oldMode = app.settings.replayGainMode;
    if (oldMode === "off") app.settings.replayGainMode = "track";
    songId = player.current.id;
    quiet = null; loud = null; loopSaved = null;
    step = 1;
    seed();
  }
  function end(restore: boolean) {
    player.boostOverride = null;
    player.loop = null;
    if (restore && oldMode !== null) app.settings.replayGainMode = oldMode;
    oldMode = null;
    step = 0; quiet = null; loud = null; loopSaved = null; songId = null; boosts = {};
  }
  const cancel = () => end(true);
  onDestroy(() => { if (step > 0) end(true); });

  const point = (): EarPoint => ({ levelDb: app.live.levelDb, boosts: { ...boosts } });
  function saveQuiet() {
    if (!sameSong || !player.loop) return;
    loopSaved = { ...player.loop };
    quiet = point();
    step = 2;
    seed();
  }
  function saveLoud() {
    if (!quiet || !sameSong || !sameLoop || gap < MIN_GAP_DB) return;
    loud = point();
    step = 3;
  }
  function finish() {
    if (!quiet || !loud) return;
    const powers: Record<string, number> = {};
    for (const g of app.settings.groups) {
      const apple = PRESETS["airpods-pro-3"].groups.find((x) => x.id === g.id)?.power;
      powers[g.id] = apple ?? (g.curve === "power" ? g.power : 1);
    }
    app.settings.setByEar = { enabled: true, quiet, loud, powers };
    end(false);
  }

  function loopHere() {
    if (!cur) return;
    const a = Math.max(0, player.timeSec);
    const b = Math.min(cur.durationSec || a + 10, a + 10);
    if (b - a >= 1) player.loop = { startSec: a, endSec: b };
  }
  const saved = $derived(app.settings.setByEar);
</script>

{#if saved && step === 0}
  <div class="saved">
    <label class="chk"><input type="checkbox" checked={saved.enabled}
      onchange={(e) => { if (app.settings.setByEar) app.settings.setByEar.enabled = (e.currentTarget as HTMLInputElement).checked; }} />
      Use my Set by ear result</label>
    <span class="muted">Quiet: level {fmt(saved.quiet.levelDb, 1)} dB, {Object.entries(saved.quiet.boosts).map(([k, v]) => `${k} ${sgn(v)}`).join(", ")}.
      Loud: level {fmt(saved.loud.levelDb, 1)} dB, {Object.entries(saved.loud.boosts).map(([k, v]) => `${k} ${sgn(v)}`).join(", ")}.</span>
    <button class="btn danger" onclick={() => (app.settings.setByEar = null)}>Delete result</button>
  </div>
{/if}

{#if step === 0}
  <p class="muted">Tune the bass and treble by ear at two volumes. Only the difference between the two levels matters, so errors in the gear specs cancel out.
    Nothing here starts playback or changes the volume: you do both.</p>
  {#if !cur}<p class="warn">Load a song in the player first (queue it, then pause).</p>{/if}
  {#if !eqOn}<p class="warn">Volume EQ is switched off. Switch it on above to tune by ear.</p>{/if}
  <button class="btn primary" onclick={start} disabled={!cur || !eqOn}>{saved ? "Redo Set by ear" : "Start Set by ear"}</button>
{:else}
  <ol class="steps"><li class:on={step === 1}>1 Quiet</li><li class:on={step === 2}>2 Loud</li><li class:on={step === 3}>3 Review</li></ol>

  {#if step < 3}
    <div class="box">
      {#if step === 1}
        <p><b>Step 1.</b> Set your quietest normal listening volume yourself, play the passage, then drag the sliders until bass and treble sound right.</p>
      {:else}
        <p><b>Step 2.</b> Turn up to the <b>loudest comfortable</b> volume, not 100%. Use the <b>same song and the same passage</b>. Then drag the sliders until it sounds right.
          The two levels must be at least {MIN_GAP_DB} dB apart.</p>
      {/if}
      <p class="muted">Song: {cur ? `${cur.artist} - ${cur.title}` : "none"}. ReplayGain is held on during this flow.</p>
      {#if untagged}<p class="warn">This song has no ReplayGain tag, so its loudness is only guessed. Pick a tagged song for a reliable result.</p>{/if}
      {#if step === 2 && !sameSong}<p class="warn">The song changed. Go back to the same song as step 1.</p>{/if}
      {#if step === 2 && sameSong && !sameLoop}<p class="warn">Use the same loop as step 1 ({loopSaved ? `${fmt(loopSaved.startSec, 1)} to ${fmt(loopSaved.endSec, 1)} s` : ""}).
        <button class="btn" onclick={() => { if (loopSaved) player.loop = { ...loopSaved }; }}>Restore that loop</button></p>{/if}

      <div class="row">
        <span>Loop: {player.loop ? `${fmt(player.loop.startSec, 1)} to ${fmt(player.loop.endSec, 1)} s` : "none"}</span>
        {#if step === 1}
          <button class="btn" onclick={loopHere} disabled={!cur}>Loop 10 s from the current position</button>
          <button class="btn" onclick={() => (player.loop = null)} disabled={!player.loop}>Clear loop</button>
        {/if}
      </div>

      {#each app.settings.groups as g (g.id)}
        {@const [lo, hi] = range(g.id)}
        <div class="row sl">
          <span class="nm">{g.name}</span>
          <input type="range" min={lo} max={hi} step="0.1" value={boosts[g.id] ?? 0}
            oninput={(e) => setBoost(g.id, Number((e.currentTarget as HTMLInputElement).value))} />
          <NumInput value={boosts[g.id] ?? 0} min={lo - 6} max={hi + 6} step={0.1} decimals={1} onchange={(v) => setBoost(g.id, v)} />
          <span class="muted">dB</span>
        </div>
      {/each}
      <div class="row">
        <button class="btn" onclick={seed}>Start from the preset at this level</button>
        <span class="num">Level now {fmt(live.levelDb, 1)} dB{step === 2 && quiet ? `, ${sgn(gap)} dB from step 1` : ""}</span>
      </div>
      {#if step === 2 && sameSong && sameLoop && gap < MIN_GAP_DB}<p class="warn">Level must be at least {MIN_GAP_DB} dB above step 1 (now {sgn(gap)} dB).</p>{/if}
      {#if step === 1 && !player.loop}<p class="warn">Set a loop so both steps use the same passage.</p>{/if}
      <div class="row">
        {#if step === 1}
          <button class="btn primary" onclick={saveQuiet} disabled={!sameSong || !player.loop}>Save quiet point</button>
        {:else}
          <button class="btn primary" onclick={saveLoud} disabled={!sameSong || !sameLoop || gap < MIN_GAP_DB}>Save loud point</button>
        {/if}
        <button class="btn" onclick={cancel}>Cancel</button>
      </div>
    </div>
  {:else if quiet && loud}
    <div class="box">
      <p><b>Step 3.</b> Between the two points each group follows its curve. Check and save.</p>
      <p class="muted">Quiet: level {fmt(quiet.levelDb, 1)} dB, {Object.entries(quiet.boosts).map(([k, v]) => `${k} ${sgn(v)}`).join(", ")}.<br />
        Loud: level {fmt(loud.levelDb, 1)} dB, {Object.entries(loud.boosts).map(([k, v]) => `${k} ${sgn(v)}`).join(", ")}.<br />
        Powers: Apple's by default (bass 1.41, treble 1.13), else the group's own.</p>
      <div class="row">
        <button class="btn primary" onclick={finish}>Save and use</button>
        <button class="btn" onclick={cancel}>Cancel</button>
      </div>
    </div>
  {/if}
{/if}

<style>
  .warn { color: var(--warn); margin: 6px 0; }
  .box { background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; }
  p { margin: 4px 0 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 8px 0; }
  .sl input[type="range"] { flex: 1; min-width: 160px; accent-color: var(--slider-fg); }
  .nm { width: 6em; }
  .steps { display: flex; gap: 8px; list-style: none; padding: 0; margin: 0 0 8px; }
  .steps li { padding: 3px 10px; border-radius: 12px; background: var(--secondary); color: var(--text-2); font-size: 12px; }
  .steps li.on { background: var(--primary); color: var(--primary-text); }
  .saved { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 10px; font-size: 13px; }
  .chk { display: inline-flex; gap: 6px; align-items: center; }
  .num { font-variant-numeric: tabular-nums; }
</style>
