<script lang="ts">
  // Set by ear: pick markers as steps, then map freely: change the volume and set each group's boost, in any order. Between two markers you hear the blend of their gains.
  // The draft lives in earSession (memory), so leaving the tab loses nothing. A saved result goes to the history (Preview, Profile).
  import { onDestroy, onMount, untrack } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { earBoostAt } from "../../shared/math";
  import type { EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import BoostChart from "./BoostChart.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import EarCard from "./EarCard.svelte";
  import { ear, earGroups, newDraft, seedBoosts, songLabel, type Step } from "./earSession.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import ResponseGraph from "./ResponseGraph.svelte";
  import { bounds, clamp, fmt, largestGain, marksOf, sgn } from "./util";
  import { remove } from "./remove";

  const MIN_GAP_DB = 6, STEP_GAP_DB = 1, MAX_RESULTS = 30;
  let active = $state(false); // the flow is open (else: start, or continue the draft)
  let startVol: number | null = null; // the player volume when the flow was opened

  const s = $derived(app.settings);
  const d = $derived(ear.draft!); // only used while there is a draft
  const cur = $derived(player.current);
  const lvl = $derived(app.live.levelDb);
  const vol = $derived(s.playerVolumeDb);
  const eqOn = $derived(s.eqEnabled);
  const untagged = $derived(cur !== null && cur.trackGainDb === null);
  const groups = $derived(earGroups());
  const list = $derived(marksOf(s.markers)); // quietest first, with colours
  const sameSong = $derived(!!cur && (!d || d.songId === null || d.songId === cur.id));
  const loopDiffers = $derived(!!d?.loop && !!player.loop && (player.loop.startSec !== d.loop.startSec || player.loop.endSec !== d.loop.endSec));
  const isStep = $derived(active && !!ear.draft && d.confirmed && d.cur === "map");
  // free mapping: the sliders edit the step nearest to the level you hear now; the markers only show what is still needed
  const st = $derived(isStep && d.steps.length ? d.steps.reduce((a, b) => (Math.abs(b.db - lvl) < Math.abs(a.db - lvl) ? b : a)) : null);
  const left = $derived(d?.steps.filter((x) => !d.edited[x.id]).length ?? 0);
  const saved = $derived(d?.editing ? s.earResults.find((x) => x.id === d.editing) : undefined);

  /** Moves the player volume so the level at the ear is `db`. Only called from a click that says where it goes. */
  function moveTo(db: number) {
    s.playerVolumeDb = clamp(s.playerVolumeDb + db - (app.live.levelDb - app.live.capCutDb), PLAYER_MIN_DB, 0);
  }

  // ----- what you hear: the blend of the steps' gains at the live level -----
  $effect(() => {
    if (!isStep) { untrack(() => { if (player.boostOverride) player.boostOverride = null; }); return; }
    const level = lvl;
    JSON.stringify([d.steps, d.boosts, groups.map((g) => g.id)]); // watched, deep
    untrack(() => {
      const next = Object.fromEntries(groups.map((g) => [g.id, earBoostAt(d.steps.map((x) => ({ levelDb: x.db, boost: d.boosts[x.id]?.[g.id] ?? 0 })), level)]));
      const old = player.boostOverride, keys = Object.keys(next);
      if (!old || Object.keys(old).length !== keys.length || keys.some((k) => old[k] !== next[k])) player.boostOverride = next;
    });
  });
  // the loop of the draft is the one that is set when none was kept yet
  $effect(() => { if (active && ear.draft && !d.loop && player.loop) d.loop = { ...player.loop }; });

  // ----- start, continue, leave -----
  function open() { startVol = s.playerVolumeDb; active = true; }
  function start() {
    if (!cur) return;
    ear.draft = newDraft();
    open();
  }
  function resume() {
    if (!cur || !sameSong) return;
    d.songId ??= cur.id;
    d.song ||= songLabel();
    if (d.loop) player.loop = { ...d.loop };
    open();
  }
  /** Leaves the flow, not the draft: no override, no loop, and never louder than it was. */
  function end() {
    player.boostOverride = null;
    if (active) player.loop = null;
    if (startVol !== null && s.playerVolumeDb > startVol) s.playerVolumeDb = startVol;
    active = false; startVol = null;
  }
  onMount(() => {
    const e = ear.draft;
    if (!e?.resume) return;
    e.resume = false;
    e.songId = cur?.id ?? null; e.song = songLabel();
    open();
  });
  // also runs when the tab changes or the settings window closes
  onDestroy(end);
  $effect(() => nav.stopWith(active, end)); // Escape is "Stop for now" first (S4): the draft is kept

  // ----- markers step -----
  const chosen = $derived(list.filter((m) => d?.pick.includes(m.id)));
  const spread = $derived(chosen.length ? chosen.at(-1)!.db - chosen[0]!.db : 0);
  const tight = $derived(chosen.some((m, i) => i > 0 && m.db - chosen[i - 1]!.db < STEP_GAP_DB));
  const now = $derived(Math.round(lvl));
  const canSet = (id: string) => { const [lo, hi] = bounds(s.markers, id); return player.playing && now >= lo && now <= hi; };
  function setMarker(id: string) {
    const m = s.markers.find((x) => x.id === id), x = d.steps.find((y) => y.id === id);
    if (m) m.db = now;
    if (x) { x.db = now; d.steps.sort((p, q) => p.db - q.db); } // the steps already made follow
  }
  function toggle(id: string, on: boolean) { d.pick = on ? [...d.pick, id] : d.pick.filter((x) => x !== id); }
  function loopHere() {
    if (!cur) return;
    const a = Math.max(0, player.timeSec);
    const b = Math.min(cur.durationSec || a + 10, a + 10);
    if (b - a >= 1) { player.loop = { startSec: a, endSec: b }; d.loop = { ...player.loop }; }
    if (!player.playing) player.toggle();
  }
  /** Steps are the chosen markers; gains already made stay, new steps start from the preset at their level. */
  function confirm() {
    const steps: Step[] = chosen.map((m) => ({ id: m.id, name: m.name, db: m.db, color: m.color }));
    for (const x of steps) d.boosts[x.id] = { ...seedBoosts(x.db), ...(d.boosts[x.id] ?? {}) };
    d.steps = steps; d.confirmed = true;
    if (player.loop) d.loop = { ...player.loop };
    d.cur = "map";
  }

  // ----- steps -----
  function setBoost(id: string, v: number) { if (!st) return; (d.boosts[st.id] ??= {})[id] = v; d.edited[st.id] = true; }
  function reseed() { if (!st) return; d.boosts[st.id] = seedBoosts(st.db); d.edited[st.id] = true; }
  function range(id: string): [number, number] {
    const g = s.groups.find((x) => x.id === id);
    const big = g ? Math.max(0, ...g.filters.map((f) => Math.abs(f.gainDb))) : 0;
    const ext = Math.max(6, big * 2);
    return g && largestGain(g) < 0 ? [-ext, Math.min(3, ext / 4)] : [Math.max(-3, -ext / 4), ext];
  }
  /** Puts the values set so far (the steps that were edited) on the volume change graph. */
  function plot() { d.plotted = d.steps.filter((x) => d.edited[x.id]).map((x) => ({ levelDb: x.db, boosts: { ...d.boosts[x.id] } })); }
  /** The points the draft would save now. */
  function points(): EarResult["points"] {
    return d.steps.map((x) => {
      const seed = seedBoosts(x.db);
      return { levelDb: x.db, ...(s.markers.some((m) => m.id === x.id) ? { marker: x.id } : {}), name: x.name, boosts: Object.fromEntries(groups.map((g) => [g.id, d.boosts[x.id]?.[g.id] ?? seed[g.id] ?? 0])) };
    });
  }
  /** Saved once, but the gains or levels changed since (S2): then it is "not saved" again. */
  const changed = $derived(!!saved && !!ear.draft && JSON.stringify(points()) !== JSON.stringify(saved.points));
  function save() {
    if (!d.steps.length) return;
    const names = Object.fromEntries(groups.map((g) => [g.id, g.name]));
    const r: EarResult = { id: d.editing ?? "e" + Date.now().toString(36), at: Date.now(), song: d.song || songLabel(), names, points: points() };
    const i = s.earResults.findIndex((x) => x.id === r.id);
    if (i >= 0) s.earResults.splice(i, 1);
    s.earResults.unshift(r);
    if (s.earResults.length > MAX_RESULTS) s.earResults.length = MAX_RESULTS;
    d.editing = r.id; d.cur = "result";
  }
  /** Closes the draft. Done is only offered while the result is saved as it is (S1, S2); otherwise Discard asks. */
  function finish() { ear.draft = null; end(); }
  function discard() {
    nav.confirm = changed
      ? { title: "Discard changes", message: "Discard the changes since you last saved? The saved result keeps the gains it had.", label: "Discard", run: finish }
      : { title: "Discard result", message: "Discard this Set by ear? The gains you set are not saved.", label: "Discard", run: finish };
  }

  /** "Start over" drops the unfinished draft. G1: the confirm dialog first, see remove.ts. */
  function startOver() {
    remove({ title: "Start over", label: "Start over",
      message: "Throw away the unfinished Set by ear? The gains you set in it are not saved.",
      run: () => (ear.draft = null) });
  }

  let graph = $state<"volume" | "response">("volume"); // one graph at a time, as in the preview
</script>

<div class="ear">
{#if !active || !ear.draft}
  <p class="muted">Tune the bass and treble by ear at the volumes of your markers. Only the differences between the levels matter, so errors in the gear specs cancel out.
    The volume only changes when you press a button that says so. The result is saved under Preview, Profile, where you can send it to your groups.</p>
  {#if !cur}<p class="warn">Load a song in the player first (queue it, then pause).</p>{/if}
  {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
  {#if ear.draft}
    <div class="set-card pad">
      <p>You have an unfinished Set by ear{ear.draft.song ? ` (${ear.draft.song})` : ""}{ear.draft.steps.length ? `, ${ear.draft.steps.length} steps` : ""}.</p>
      {#if cur && !sameSong}<p class="warn">Load the same song to continue: {ear.draft.song}.</p>{/if}
      <div class="row">
        <button class="btn primary" onclick={resume} disabled={!cur || !eqOn || !sameSong}>Continue</button>
        <button class="btn" onclick={startOver}>Start over</button>
      </div>
    </div>
  {:else}
    <button class="btn primary" onclick={start} disabled={!cur || !eqOn}>Start Set by ear</button>
  {/if}
{:else}
  <div class="chips" role="tablist" aria-label="Steps">
    <button class="chip" class:on={d.cur === "markers"} onclick={() => (d.cur = "markers")}>Markers</button>
    <button class="chip" class:on={d.cur === "map"} disabled={!d.confirmed} onclick={() => (d.cur = "map")}>Map</button>
    <button class="chip" class:on={d.cur === "result"} disabled={!d.confirmed} onclick={() => (d.cur = "result")}>Result</button>
  </div>

  {#if d.cur === "markers"}
    <div class="set-card pad">
      {@render volumeRow()}
      <p>Turn on the markers you want to tune at, play a 10 second loop, and set each marker to the right volume: move the volume until it feels right, then press Set.
        Use Quiet markers for your quietest normal volume and Loud ones for your loudest comfortable volume, not the maximum.</p>
      <p class="muted">Song: {d.song || "none"}. ReplayGain is held on during this flow.</p>
      {@render loopRow()}
      <p class="muted small">Level now {fmt(lvl, 1)} dB. System volume also counts{app.windowsVolume.available ? ` (now ${Math.round(app.windowsVolume.scalar * 100)}%)` : ""}: change it if the slider runs out.</p>
      {#each list as m (m.id)}
        <div class="row mk">
          <i style:background={m.color}></i>
          <span class="nm" style:color={m.color}>{m.name}</span>
          <span class="num">{fmt(m.db, 0)} dB</span>
          <label class="step"><input class="check" type="checkbox" aria-label={`Step at ${m.name}`} checked={d.pick.includes(m.id)} onchange={(e) => toggle(m.id, e.currentTarget.checked)} />Step</label>
          <button class="btn" onclick={() => setMarker(m.id)} disabled={!canSet(m.id)}>Set to the level now ({now} dB)</button>
        </div>
      {/each}
      <div class="row"><button class="btn minimal" onclick={() => { nav.toRange = true; nav.openTab("main"); }}>All markers</button></div>
      {#if chosen.length < 2}<p class="warn">Turn on at least 2 markers.</p>{:else}
        {#if spread < MIN_GAP_DB}<p class="warn">The quietest and the loudest step must be at least {MIN_GAP_DB} dB apart (now {fmt(spread, 0)} dB).</p>{/if}
        {#if tight}<p class="warn">Neighbouring steps must be at least {STEP_GAP_DB} dB apart.</p>{/if}
      {/if}
      {#if untagged}<p class="warn">The loudness of this song could not be measured, so it is only guessed. Pick another song.</p>{/if}
      {#if !groups.length}<p class="warn">No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.</p>{/if}
      {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
      <div class="row">
        <button class="btn primary" onclick={confirm} disabled={chosen.length < 2 || spread < MIN_GAP_DB || tight || !groups.length || !cur || !player.loop}>Next: map the sound</button>
        <button class="btn" onclick={end}>Stop for now</button>
      </div>
    </div>
  {:else if d.cur === "result"}
    <div class="set-card pad">
      {#if changed}
        <p class="warn">Changes not saved. The result under Preview, Profile still has the gains you saved before.</p>
      {:else if saved}
        <p>Saved under Preview, Profile. Send it from there at any time, or now. Go back to Map to change the gains and save again: this result is updated.</p>
        <EarCard r={saved} onedit={() => (d.cur = "map")} />
      {:else}
        <p>Not saved yet.</p>
      {/if}
      <div class="row">
        <button class="btn" class:primary={!saved || changed} onclick={save}>{changed ? "Save changes" : saved ? "Save again" : "Save result"}</button>
        <button class="btn" onclick={() => (nav.eq.tab = "preview")}>Go to Preview, Profile</button>
        {#if saved && !changed}
          <button class="btn" onclick={finish}>Done</button>
        {:else}
          <button class="btn" onclick={discard}>Discard</button>
        {/if}
      </div>
    </div>
  {:else if st}
    <div class="set-card pad">
      {@render volumeRow()}
      <p>Change the volume as you like and set the boost of each group where it sounds off. Your adjustment goes to the marker nearest to the volume you hear. The list shows what is still needed.</p>
      <p class="muted">Song: {d.song || "none"}. ReplayGain is held on during this flow.</p>
      {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
      {#if untagged}<p class="warn">The loudness of this song could not be measured, so it is only guessed. Pick another song.</p>{/if}
      {#if !sameSong}<p class="warn">The song changed. Go back to {d.song}.</p>{/if}
      {#if !player.loop}<p class="warn">No loop is set, so the passage may differ.</p>{:else if loopDiffers}
        <p class="warn">This is not the loop used before ({fmt(d.loop!.startSec, 1)} to {fmt(d.loop!.endSec, 1)} s).
          <button class="btn" onclick={() => (player.loop = { ...d.loop! })}>Restore that loop</button></p>
      {/if}
      {@render loopRow()}

      <div class="todo" aria-label="Markers to map">
        {#each d.steps as x (x.id)}
          <div class="row mk">
            <i style:background={x.color}></i>
            <span class="nm" style:color={x.color}>{x.name}</span>
            <span class="num">{fmt(x.db, 0)} dB</span>
            <span class:muted={!d.edited[x.id]}>{#if d.edited[x.id]}<Icon name="check" size={12} /> Done{:else}Still needed{/if}</span>
            <button class="btn" onclick={() => moveTo(x.db)}>Go to this volume</button>
          </div>
        {/each}
        <p class="muted small">{left ? `${left} still needed.` : "All markers are done."} Going to a volume is optional: use the slider.</p>
      </div>

      <p><b>Adjusting at {st.name}</b> <span class="muted">(nearest marker, {fmt(st.db, 0)} dB; you hear {fmt(lvl, 1)} dB)</span></p>
      {#each groups as g (g.id)}
        {@const [lo, hi] = range(g.id)}
        {@const v = d.boosts[st.id]?.[g.id] ?? 0}
        <div class="row sl">
          <span class="nm">{g.name}</span>
          <span class="sld"><Slider label={`${g.name} boost`} text={`${sgn(v)} dB`} value={v} min={lo} max={hi} step={0.1} oninput={(x) => setBoost(g.id, x)} /></span>
          <NumInput value={v} min={lo - 6} max={hi + 6} step={0.1} decimals={1} label={`${g.name} boost, dB`} onchange={(x) => setBoost(g.id, x)} />
          <span class="muted">dB</span>
        </div>
      {/each}
      <div class="row">
        <button class="btn" onclick={reseed}>Start from the preset at this level</button>
        <button class="btn" onclick={plot} disabled={left === d.steps.length}>Plot values</button>
      </div>

      <div class="graphs">
        <div class="views"><Seg label="Graph" value={graph} options={[{ id: "volume", label: "Volume change" }, { id: "response", label: "Frequency response" }]} onpick={(v) => (graph = v as typeof graph)} /></div>
        {#if graph === "volume"}<BoostChart level={lvl} points={d.plotted ?? undefined} />{:else}<ResponseGraph level={lvl} override={player.boostOverride} />{/if}
      </div>

      <div class="row">
        <button class="btn primary" onclick={save}>{changed ? "Save changes" : "Save result"}</button>
        <button class="btn" onclick={end}>Stop for now</button>
      </div>
    </div>
  {/if}
{/if}
</div>

{#snippet volumeRow()}
  <div class="row first">
    <LevelSlider label="Player volume" text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`} value={vol} min={PLAYER_MIN_DB} max={0} step={1} oninput={(v) => (s.playerVolumeDb = v)} />
  </div>
{/snippet}

{#snippet loopRow()}
  <div class="row">
    <button class="btn" onclick={loopHere} disabled={!cur}>Loop 10 s from here</button>
    <button class="btn" onclick={() => (player.loop = null)} disabled={!player.loop}>Clear loop</button>
    <span class="muted">{player.loop ? `Loop ${fmt(player.loop.startSec, 1)} to ${fmt(player.loop.endSec, 1)} s` : "No loop"}</span>
  </div>
{/snippet}

<style>
  /* block layout, so the paragraphs keep their own spacing; 8 px grid */
  .ear { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 8px; }
  .ear > p { padding-inline: 16px; } /* top-level text lines up with the section title */
  .ear > p:has(+ .set-card) { margin-bottom: 16px; }
  .ear > .btn, .ear > .chips { margin-left: 16px; }
  .small { font-size: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  .row.first { margin-top: 0; }
  .row + p { margin-top: 16px; }
  .sld { flex: 1; min-width: 160px; }
  .nm { width: 90px; font-weight: 600; }
  .mk i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .mk .nm { width: 150px; }
  .mk .num { width: 60px; }
  .step { display: inline-flex; align-items: center; gap: 6px; min-height: 24px; font-size: 13px; }
  .num { font-variant-numeric: tabular-nums; }
  .chips { display: flex; flex-wrap: wrap; gap: 2px; width: max-content; max-width: 100%; margin: 0 0 16px; padding: 2px; border: 1px solid var(--control-border); border-radius: 6px; background: var(--bg2); }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 12px 2px; border-radius: 4px; font-size: 12px; color: var(--text2); }
  .chip:hover:not(:disabled) { background: var(--nav-hover); }
  .chip:disabled { opacity: .6; }
  .chip.on { background: var(--primary); color: var(--primary-text) !important; }
  /* one above the other, so they have the same shape as in the preview */
  .graphs { min-width: 0; margin-top: 16px; }
  .views { max-width: 420px; margin-bottom: 16px; }
</style>
