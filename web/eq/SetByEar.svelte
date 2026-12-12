<script lang="ts">
  // Set by ear: pick the Quiet and Loud markers, then tune each group by ear at those two levels. The result is saved in the history (Preview, Profile).
  import { onDestroy } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import type { EarPoint, EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import EarCard from "./EarCard.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import { atLevel, bounds, clamp, fmt, largestGain, marksOf, sgn } from "./util";

  const MIN_GAP_DB = 6, MAX_RESULTS = 30, TOL_DB = 1;
  type Mk = { id: string; name: string; db: number };
  let step = $state(0); // 0 idle, 1 markers, 2 quiet, 3 loud, 4 result
  let qId = $state(""), lId = $state(""); // the markers picked in step 1
  let fq = $state<Mk | null>(null), fl = $state<Mk | null>(null); // the two markers as they were when step 2 began
  let quiet = $state<EarPoint | null>(null);
  let result = $state<EarResult | null>(null);
  let songId = $state<number | null>(null);
  let loopSaved = $state<{ startSec: number; endSec: number } | null>(null);
  let boosts = $state<Record<string, number>>({});
  let startVol: number | null = null; // the player volume when the flow began

  const s = $derived(app.settings);
  const cur = $derived(player.current);
  const live = $derived(app.live);
  const eqOn = $derived(s.eqEnabled);
  const untagged = $derived(cur !== null && cur.trackGainDb === null);
  const sameSong = $derived(cur !== null && cur.id === songId);
  const sameLoop = $derived(!!player.loop && !!loopSaved && player.loop.startSec === loopSaved.startSec && player.loop.endSec === loopSaved.endSec);
  const vol = $derived(s.playerVolumeDb);
  const groups = $derived(s.groups.filter((g) => largestGain(g) !== 0)); // a group with no enabled filter that does something has nothing to tune

  // ----- the markers -----
  const list = $derived(marksOf(s.markers)); // quietest first, with colours
  const quietM = $derived(list.find((m) => m.id === qId) ?? list.find((m) => m.id === "low") ?? list[0]);
  const loudM = $derived(list.find((m) => m.id === lId) ?? list.find((m) => m.id === "high") ?? list.at(-2) ?? list.at(-1));
  const gap = $derived(quietM && loudM ? loudM.db - quietM.db : 0);
  const now = $derived(Math.round(live.levelDb));
  function setMarker(id: string) {
    const m = s.markers.find((x) => x.id === id);
    if (m) m.db = now;
  }
  const canSet = (id: string) => { const [lo, hi] = bounds(s.markers, id); return player.playing && now >= lo && now <= hi; };

  // ----- the levels of the steps -----
  const tgt = $derived(step === 2 ? fq : step === 3 ? fl : null);
  const off = $derived(tgt ? live.levelDb - tgt.db : 0); // > 0: too loud
  /** Moves the player volume so the level at the ear is the marker's. Only called from a click that names the marker. */
  function goTo(m: Mk) {
    s.playerVolumeDb = clamp(s.playerVolumeDb + m.db - (app.live.levelDb - app.live.capCutDb), PLAYER_MIN_DB, 0);
  }

  const push = () => (player.boostOverride = { ...boosts });
  function setBoost(id: string, v: number) { boosts[id] = v; push(); }
  /** Start the sliders from the preset curve at the current level. */
  function seed() {
    const r = atLevel(app.live.levelDb, { settings: { ...app.settings, eqEnabled: true, volumeEqEnabled: true } });
    const b: Record<string, number> = {};
    for (const g of groups) b[g.id] = r.groups.find((x) => x.id === g.id)?.boostDb ?? 0;
    boosts = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Number.isFinite(v) ? v : 0]));
    push();
  }
  function range(id: string): [number, number] {
    const g = s.groups.find((x) => x.id === id);
    const big = g ? Math.max(0, ...g.filters.map((f) => Math.abs(f.gainDb))) : 0;
    const ext = Math.max(6, big * 2);
    return g && largestGain(g) < 0 ? [-ext, Math.min(3, ext / 4)] : [Math.max(-3, -ext / 4), ext];
  }

  function start() {
    if (!player.current) return;
    songId = player.current.id;
    quiet = null; result = null; loopSaved = null; qId = quietM?.id ?? ""; lId = loudM?.id ?? "";
    startVol = s.playerVolumeDb;
    step = 1;
  }
  /** Leaves the flow: no override, no loop, and never louder than it was. */
  function end() {
    player.boostOverride = null;
    if (step > 0) player.loop = null;
    if (startVol !== null && s.playerVolumeDb > startVol) s.playerVolumeDb = startVol;
    step = 0; quiet = null; result = null; loopSaved = null; songId = null; boosts = {}; startVol = null; fq = fl = null;
  }
  // also runs when the tab changes or the settings window closes
  onDestroy(end);

  function loopHere() {
    if (!cur) return;
    const a = Math.max(0, player.timeSec);
    const b = Math.min(cur.durationSec || a + 10, a + 10);
    if (b - a >= 1) player.loop = { startSec: a, endSec: b };
    if (!player.playing) player.toggle();
  }
  function toQuiet() {
    if (!quietM || !loudM || !player.loop) return;
    fq = { id: quietM.id, name: quietM.name, db: quietM.db };
    fl = { id: loudM.id, name: loudM.name, db: loudM.db };
    loopSaved = { ...player.loop };
    step = 2;
    goTo(fq);
    seed();
  }
  const point = (m: Mk): EarPoint => ({ levelDb: m.db, marker: m.id, name: m.name, boosts: { ...boosts } });
  function saveQuiet() {
    if (!fq || !fl || !sameSong || !sameLoop || Math.abs(off) > TOL_DB) return;
    quiet = point(fq);
    step = 3;
    goTo(fl);
    seed();
  }
  function saveLoud() {
    if (!quiet || !fl || !cur || !sameSong || !sameLoop || Math.abs(off) > TOL_DB) return;
    const loud = point(fl);
    const names = Object.fromEntries(groups.filter((g) => g.id in loud.boosts).map((g) => [g.id, g.name]));
    const r: EarResult = { id: "e" + Date.now().toString(36), at: Date.now(), song: `${cur.artist} - ${cur.title}`, names, quiet, loud };
    s.earResults.unshift($state.snapshot(r)); // plain copies: quiet is a proxy
    if (s.earResults.length > MAX_RESULTS) s.earResults.length = MAX_RESULTS;
    result = r;
    player.boostOverride = null;
    player.loop = null;
    step = 4;
  }
  const toProfile = () => (nav.eq.tab = "preview");
</script>

{#if step === 0}
  <p class="muted">Tune the bass and treble by ear at two volumes, your Quiet and Loud markers. Only the difference between the two levels matters, so errors in the gear specs cancel out.
    The volume only changes when you press a button that says so. The result is saved under Preview, Profile, where you can send it to your groups.</p>
  {#if !cur}<p class="warn">Load a song in the player first (queue it, then pause).</p>{/if}
  {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
  <button class="btn primary" onclick={start} disabled={!cur || !eqOn}>Start Set by ear</button>
{:else}
  <ol class="steps">{#each ["Markers", "Quiet", "Loud", "Result"] as n, i}<li class:on={step === i + 1} aria-current={step === i + 1 ? "step" : null}>{i + 1} {n}</li>{/each}</ol>

  {#if step === 4 && result}
    <div class="box">
      <p><b>Step 4.</b> Saved under Preview, Profile. Send it from there at any time, or now.</p>
      <EarCard r={result} />
      <div class="row">
        <button class="btn" onclick={toProfile}>Go to Preview, Profile</button>
        <button class="btn primary" onclick={end}>Done</button>
      </div>
    </div>
  {:else if step === 1}
    <div class="box">
      <p><b>Step 1.</b> First set your markers: <b>Quiet</b> is your quietest normal volume, <b>Loud</b> is your loudest comfortable one, not the maximum.
        Play a 10 second loop, move the volume until it feels right, then press Set.</p>
      <p class="muted">Song: {cur ? `${cur.artist} - ${cur.title}` : "none"}. ReplayGain is held on during this flow.</p>
      <div class="row">
        <button class="btn" onclick={loopHere} disabled={!cur}>Loop 10 s from here</button>
        <button class="btn" onclick={() => (player.loop = null)} disabled={!player.loop}>Clear loop</button>
        <span class="muted">{player.loop ? `Loop ${fmt(player.loop.startSec, 1)} to ${fmt(player.loop.endSec, 1)} s` : "No loop"}</span>
      </div>
      <div class="row">
        <LevelSlider label="Player volume" value={vol} min={PLAYER_MIN_DB} max={0} step={1} text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`} oninput={(v) => (s.playerVolumeDb = v)} />
      </div>
      <p class="muted small">Level now {fmt(live.levelDb, 1)} dB. System volume also counts{app.windowsVolume.available ? ` (now ${Math.round(app.windowsVolume.scalar * 100)}%)` : ""}: change it if the slider runs out.</p>
      {#each [["Quiet", quietM, (v: string) => (qId = v)], ["Loud", loudM, (v: string) => (lId = v)]] as const as [label, m, pick]}
        <div class="row mk">
          <span class="nm">{label}</span>
          <select class="input sel" aria-label={`${label} marker`} value={m?.id} style:color={m?.color} onchange={(e) => pick(e.currentTarget.value)}>
            {#each list as o (o.id)}<option value={o.id} style:color={o.color}>{o.name}</option>{/each}
          </select>
          <span class="num">{m ? fmt(m.db, 0) : "-"} dB</span>
          <button class="btn" onclick={() => m && setMarker(m.id)} disabled={!m || !canSet(m.id)}>Set to the level now ({now} dB)</button>
        </div>
      {/each}
      <div class="row"><button class="btn minimal" onclick={() => { nav.toRange = true; nav.openTab("main"); }}>All markers</button></div>
      {#if list.length < 2}<p class="warn">You need at least 2 markers.</p>{/if}
      {#if list.length >= 2 && gap < MIN_GAP_DB}<p class="warn">Loud must be at least {MIN_GAP_DB} dB above Quiet (now {sgn(gap)} dB).</p>{/if}
      {#if !player.loop}<p class="warn">Set a loop so both levels use the same passage.</p>{/if}
      {#if untagged}<p class="warn">The loudness of this song could not be measured, so it is only guessed. Pick another song.</p>{/if}
      {#if !groups.length}<p class="warn">No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.</p>{/if}
      <div class="row">
        <button class="btn primary" onclick={toQuiet} disabled={!quietM || !loudM || list.length < 2 || gap < MIN_GAP_DB || !player.loop || !groups.length}>Next: go to {quietM?.name ?? "Quiet"} ({quietM ? fmt(quietM.db, 0) : "-"} dB)</button>
        <span class="muted">This changes the volume.</span>
        <button class="btn" onclick={end}>Cancel</button>
      </div>
    </div>
  {:else if tgt}
    <div class="box">
      {#if step === 2}
        <p><b>Step 2, {tgt.name}.</b> The volume is at your Quiet marker. Play the loop, then drag the sliders until bass and treble sound right.</p>
      {:else}
        <p><b>Step 3, {tgt.name}.</b> The volume is at your Loud marker. Use the <b>same song and the same passage</b>. Drag the sliders until it sounds right.</p>
      {/if}
      <p class="muted">Song: {cur ? `${cur.artist} - ${cur.title}` : "none"}. ReplayGain is held on during this flow.</p>
      {#if untagged}<p class="warn">The loudness of this song could not be measured, so it is only guessed. Pick another song.</p>{/if}
      {#if !sameSong}<p class="warn">The song changed. Go back to the same song as step 1.</p>{/if}
      {#if sameSong && !sameLoop}<p class="warn">Use the same loop as step 1 ({loopSaved ? `${fmt(loopSaved.startSec, 1)} to ${fmt(loopSaved.endSec, 1)} s` : ""}).
        <button class="btn" onclick={() => { if (loopSaved) player.loop = { ...loopSaved }; }}>Restore that loop</button></p>{/if}
      {#if Math.abs(off) > TOL_DB}
        <p class="warn">The level is {fmt(Math.abs(off), 1)} dB too {off > 0 ? "loud" : "quiet"} for {tgt.name}.
          {#if off > 0 ? vol <= PLAYER_MIN_DB : vol >= 0}The player volume ran out: change the system volume.{/if}
          <button class="btn" onclick={() => goTo(tgt)}>Go back to {tgt.name}</button></p>
      {/if}
      <div class="row">
        <span>Loop: {player.loop ? `${fmt(player.loop.startSec, 1)} to ${fmt(player.loop.endSec, 1)} s` : "none"}</span>
      </div>

      {#each groups as g (g.id)}
        {@const [lo, hi] = range(g.id)}
        <div class="row sl">
          <span class="nm">{g.name}</span>
          <span class="sld"><Slider label={`${g.name} boost`} text={`${sgn(boosts[g.id] ?? 0)} dB`} value={boosts[g.id] ?? 0} min={lo} max={hi} step={0.1} oninput={(v) => setBoost(g.id, v)} /></span>
          <NumInput value={boosts[g.id] ?? 0} min={lo - 6} max={hi + 6} step={0.1} decimals={1} onchange={(v) => setBoost(g.id, v)} />
          <span class="muted">dB</span>
        </div>
      {/each}
      <div class="row">
        <button class="btn" onclick={seed}>Start from the preset at this level</button>
        <span class="num">Level now {fmt(live.levelDb, 1)} dB, {tgt.name} is {fmt(tgt.db, 0)} dB</span>
      </div>
      <div class="row">
        {#if step === 2}
          <button class="btn primary" onclick={saveQuiet} disabled={!sameSong || !sameLoop || Math.abs(off) > TOL_DB}>Save {tgt.name}, then go to {fl?.name} ({fl ? fmt(fl.db, 0) : "-"} dB)</button>
          <span class="muted">This changes the volume.</span>
        {:else}
          <button class="btn primary" onclick={saveLoud} disabled={!sameSong || !sameLoop || Math.abs(off) > TOL_DB}>Save {tgt.name}</button>
        {/if}
        <button class="btn" onclick={end}>Cancel</button>
      </div>
    </div>
  {/if}
{/if}

<style>
  p, .box { font-size: 14px; line-height: 21px; }
  p { margin: 0 0 10px; }
  .small { font-size: 12px; }
  .box { padding: 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 12px 0 0; }
  .row + p { margin-top: 12px; }
  .sld { flex: 1; min-width: 160px; }
  .nm { width: 90px; font-weight: 600; }
  .sel { width: 190px; }
  .num { font-variant-numeric: tabular-nums; }
  .steps { display: flex; gap: 2px; width: max-content; list-style: none; margin: 0 0 12px; padding: 2px; border: 1px solid var(--elev-border); border-radius: 6px; background: var(--bg2); }
  .steps li { padding: 3px 12px 2px; border-radius: 4px; font-size: 12px; color: var(--text2); }
  .steps li.on { background: var(--primary); color: var(--primary-text); }
</style>
