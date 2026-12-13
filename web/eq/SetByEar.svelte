<script lang="ts">
  // Set by ear: every marker is a step; set them, then map freely: change the volume and set each group's boost, in any order. Between two markers you hear the blend of their gains.
  // The draft lives in earSession (memory), so leaving the tab loses nothing. A saved result goes to the history (Preview, Profile).
  import { onDestroy, onMount, untrack } from "svelte";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
    import type { EarResult, VolumeGroup } from "../../shared/types";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
    import Slider from "../player/ui/Slider.svelte";
  import BoostChart from "./BoostChart.svelte";
  import Groups from "./Groups.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import EarCard from "./EarCard.svelte";
  import ProfileBar from "./ProfileBar.svelte";
  import { ear, earGroups, loadResult, newDraft, seedBoosts, songLabel, type Plotted, type Step } from "./earSession.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumInput from "./NumInput.svelte";
  import ResponseGraph from "./ResponseGraph.svelte";
  import { bounds, earLabel, fmt, largestGain, marksOf, sgn } from "./util";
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
  // any song can play while mapping (e.g. switching between the A/B songs); the draft keeps the song it started with as its label
  const sameSong = $derived(!!cur && (!d || d.songId === null || d.songId === cur.id));
  const loopDiffers = $derived(sameSong && !!d?.loop && !!player.loop && (player.loop.startSec !== d.loop.startSec || player.loop.endSec !== d.loop.endSec));
  const isStep = $derived(active && !!ear.draft && d.confirmed && d.cur === "map");
  const saved = $derived(d?.editing ? s.earResults.find((x) => x.id === d.editing) : undefined);

  // ----- the sliders start from the profile's boosts at the level you hear, and follow the volume until you move one -----
  $effect(() => {
    if (!isStep || d.touched) return;
    const seed = seedBoosts(lvl);
    untrack(() => { if (JSON.stringify(seed) !== JSON.stringify(d.now)) d.now = seed; });
  });

  // ----- what you hear: the boosts of the sliders, at any level -----
  $effect(() => {
    if (!isStep) { untrack(() => { if (player.boostOverride) player.boostOverride = null; }); return; }
    JSON.stringify([d.now, groups.map((g) => g.id)]); // watched, deep
    untrack(() => {
      const next = Object.fromEntries(groups.map((g) => [g.id, d.now[g.id] ?? 0]));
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
    if (!cur) return;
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
  // a result opened from the picker or the history starts by itself
  $effect(() => {
    const e = ear.draft;
    if (!e?.resume) return;
    untrack(() => {
      e.resume = false;
      e.songId = cur?.id ?? null; e.song = songLabel();
      if (!active) open();
    });
  });
  // the draft was dropped (deleted result, new): the flow closes
  $effect(() => { if (!ear.draft && untrack(() => active)) untrack(end); });
  onMount(() => {
    // after a reload the remembered result comes back as "Continue"
    const r = s.earResults.find((x) => x.id === ear.activeId);
    if (!ear.draft && r) { loadResult($state.snapshot(r) as EarResult); ear.draft!.resume = false; }
  });
  // also runs when the tab changes or the settings window closes
  onDestroy(end);
  $effect(() => nav.stopWith(active, end)); // Escape is "Stop for now" first (S4): the draft is kept

  // ----- markers step -----
  const chosen = $derived(list); // every marker is a step
  const spread = $derived(chosen.length ? chosen.at(-1)!.db - chosen[0]!.db : 0);
  const tight = $derived(chosen.some((m, i) => i > 0 && m.db - chosen[i - 1]!.db < STEP_GAP_DB));
  const now = $derived(Math.round(lvl));
  const canSet = (id: string) => { const [lo, hi] = bounds(s.markers, id); return player.playing && now >= lo && now <= hi; };
  function setMarker(id: string) {
    const m = s.markers.find((x) => x.id === id), x = d.steps.find((y) => y.id === id);
    if (m) m.db = now;
    if (x) { x.db = now; d.steps.sort((p, q) => p.db - q.db); } // the steps already made follow
  }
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
    d.now = { ...seedBoosts(lvl), ...d.now };
    d.steps = steps; d.confirmed = true;
    if (player.loop) d.loop = { ...player.loop };
    d.cur = "map";
  }

  // ----- steps -----
  function setBoost(id: string, v: number) { d.now[id] = v; d.touched = true; }
  function range(id: string): [number, number] {
    const g = s.groups.find((x) => x.id === id);
    const big = g ? Math.max(0, ...g.filters.map((f) => Math.abs(f.gainDb))) : 0;
    const ext = Math.max(6, big * 2);
    return g && largestGain(g) < 0 ? [-ext, Math.min(3, ext / 4)] : [Math.max(-3, -ext / 4), ext];
  }
  /** Adds the level now and the boosts of the sliders as dots on the volume change graph; a dot at the same level is replaced. */
  function plot() {
    const level = Math.round(lvl), mk = d.steps.find((x) => Math.abs(x.db - level) < 0.5);
    const p: Plotted = { levelDb: level, ...(mk ? { marker: mk.id } : {}), name: mk?.name ?? `${level} dB`, boosts: Object.fromEntries(groups.map((g) => [g.id, d.now[g.id] ?? 0])) };
    d.plotted = [...d.plotted.filter((x) => x.levelDb !== level), p].sort((a, b) => a.levelDb - b.levelDb);
  }
  /** Goes back to a plotted dot: the player volume (listening gain) moves to its level and the sliders (filter gains) to its boosts. */
  function goTo(p: Plotted) {
    s.playerVolumeDb = Math.min(0, Math.max(PLAYER_MIN_DB, s.playerVolumeDb + (p.levelDb - lvl)));
    d.now = Object.fromEntries(groups.map((g) => [g.id, p.boosts[g.id] ?? 0]));
    d.touched = true;
  }
  const dropDot = (p: Plotted) => { d.plotted = d.plotted.filter((x) => x !== p); };
  /** The points the draft would save now: the plotted dots. */
  function points(): EarResult["points"] {
    return d.plotted.map((p) => ({ levelDb: p.levelDb, ...(p.marker ? { marker: p.marker } : {}), name: p.name, boosts: Object.fromEntries(groups.map((g) => [g.id, p.boosts[g.id] ?? 0])) }));
  }
  /** Saved once, but the gains or levels changed since (S2): then it is "not saved" again. */
  const changed = $derived(!!saved && !!ear.draft && JSON.stringify(points()) !== JSON.stringify(saved.points));
  function save() {
    if (d.plotted.length < 2) return;
    const names = Object.fromEntries(groups.map((g) => [g.id, g.name]));
    const r: EarResult = { id: d.editing ?? "e" + Date.now().toString(36), ...(saved?.name ? { name: saved.name } : {}), at: Date.now(), song: d.song || songLabel(), names, points: points() };
    const i = s.earResults.findIndex((x) => x.id === r.id);
    if (i >= 0) s.earResults.splice(i, 1);
    s.earResults.unshift(r);
    if (s.earResults.length > MAX_RESULTS) s.earResults.length = MAX_RESULTS;
    d.editing = r.id; ear.activeId = r.id; d.cur = "result";
  }
  /** Closes the draft. Done is only offered while the result is saved as it is (S1, S2); otherwise Discard asks. */
  function finish() { ear.draft = null; end(); } // the result stays the remembered one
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

  // ----- the picker: results are like mini profiles -----
  const activeResult = $derived(s.earResults.find((x) => x.id === ear.activeId));
  const pickList = $derived([...(activeResult ? [] : [{ id: "", name: "New (not saved)" }]), ...s.earResults.map((r) => ({ id: r.id, name: earLabel(r) }))]);
  /** Runs `go` at once, or after asking when the draft has gains that are not saved. */
  function guard(go: () => void) {
    const lost = !!ear.draft && ear.draft.plotted.length > 0 && (!saved || changed);
    if (lost) nav.confirm = { title: "Leave this result", message: "The changes since you last saved are lost.", label: "Leave", run: go };
    else go();
  }
  function openResult(id: string) {
    const r = s.earResults.find((x) => x.id === id);
    if (r) guard(() => loadResult($state.snapshot(r) as EarResult));
  }
  function newResult() {
    guard(() => { ear.activeId = null; ear.draft = null; end(); if (cur && eqOn) start(); });
  }
  function duplicate() {
    const r = activeResult;
    if (!r) return;
    const copy: EarResult = { ...$state.snapshot(r) as EarResult, id: "e" + Date.now().toString(36), name: `${earLabel(r)} copy`.slice(0, 100), at: Date.now() };
    s.earResults.unshift(copy);
    if (s.earResults.length > MAX_RESULTS) s.earResults.length = MAX_RESULTS;
    guard(() => loadResult(copy));
  }
  function removeActive() {
    const i = s.earResults.findIndex((x) => x.id === ear.activeId);
    if (i >= 0) s.earResults.splice(i, 1);
    ear.activeId = null; ear.draft = null;
  }
  function rename(v: string) { if (activeResult) activeResult.name = v; }

  let graph = $state<"volume" | "response">("volume"); // one graph at a time, as in the preview
  // the markers on the volume slider (not the loudest, the flat one): the volume that puts the level at the ear on the marker
  const volMarks = $derived.by(() => {
    const ms = marksOf(s.markers), now = app.live.levelDb - app.live.capCutDb;
    return ms.slice(0, -1).map((m) => ({ value: Math.round(s.playerVolumeDb + (m.db - now)), name: m.name, color: m.color }));
  });
</script>

<div class="ear">
<div class="pick">
  <ProfileBar label="Result" profiles={pickList} activeId={activeResult ? activeResult.id : ""} locked={!activeResult} canEmpty full={s.earResults.length >= MAX_RESULTS}
    addTip="A fresh Set by ear" onpick={(id) => id && openResult(id)} onadd={newResult} onremove={removeActive} onrename={rename} />
  <button class="btn" disabled={!activeResult || s.earResults.length >= MAX_RESULTS} onclick={duplicate}>Duplicate</button>
</div>
{#if !active || !ear.draft}
  <p class="muted">Tune the bass and treble by ear at the volumes of your markers. Only the differences between the levels matter, so errors in the gear specs cancel out.
    The volume only changes when you press a button that says so. The result is saved under Preview, Profile, where you can send it to your groups.</p>
  {#if !cur}<p class="warn">Load a song in the player first (queue it, then pause).</p>{/if}
  {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
  {#if !ear.draft && activeResult}
    <button class="btn primary" onclick={() => loadResult($state.snapshot(activeResult) as EarResult)} disabled={!cur || !eqOn}>Open {earLabel(activeResult)}</button>
  {:else if ear.draft}
    <div class="set-card pad">
      <p>You have an unfinished Set by ear{ear.draft.song ? ` (${ear.draft.song})` : ""}{ear.draft.steps.length ? `, ${ear.draft.steps.length} steps` : ""}.</p>
      <div class="row">
        <button class="btn primary" onclick={resume} disabled={!cur || !eqOn}>Continue</button>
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
      <p>Every marker is a step. Play a 10 second loop and set each marker to the right volume: move the volume until it feels right, then press Set.
        Use Quiet markers for your quietest normal volume and Loud ones for your loudest comfortable volume, not the maximum.</p>
      <p class="muted">Song: {songLabel() || "none"}. ReplayGain is held on during this flow. Switching songs (e.g. the A/B songs) is fine.</p>
      {@render loopRow()}
      <p class="muted small">Level now {fmt(lvl, 1)} dB. System volume also counts{app.windowsVolume.available ? ` (now ${Math.round(app.windowsVolume.scalar * 100)}%)` : ""}: change it if the slider runs out.</p>
      {#each list as m (m.id)}
        <div class="row mk">
          <i style:background={m.color}></i>
          <span class="nm" style:color={m.color}>{m.name}</span>
          <span class="num">{fmt(m.db, 0)} dB</span>
          <button class="btn" onclick={() => setMarker(m.id)} disabled={!canSet(m.id)}>Set to the level now ({now} dB)</button>
        </div>
      {/each}
      <div class="row"><button class="btn minimal" onclick={() => { nav.toRange = true; nav.openTab("main"); }}>All markers</button></div>
      {#if chosen.length < 2}<p class="warn">Add at least 2 markers (All markers).</p>{:else}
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
  {:else if isStep}
    <div class="set-card pad">
      {@render volumeRow()}
      <p>Change the volume to a level you want to tune (the lines in the graph are your markers), set the boost of each group where it sounds right, then press Plot values to add the dots to the volume change graph. Repeat at other volumes.</p>
      <p class="muted">Song: {songLabel() || "none"}. ReplayGain is held on during this flow. Switching songs (e.g. the A/B songs) is fine.</p>
      {#if !eqOn}<p class="warn">The equalizer is switched off. Switch it on first.</p>{/if}
      {#if untagged}<p class="warn">The loudness of this song could not be measured, so it is only guessed. Pick another song.</p>{/if}
      {#if !player.loop}<p class="warn">No loop is set, so the passage may differ.</p>{:else if loopDiffers}
        <p class="warn">This is not the loop used before ({fmt(d.loop!.startSec, 1)} to {fmt(d.loop!.endSec, 1)} s).
          <button class="btn" onclick={() => (player.loop = { ...d.loop! })}>Restore that loop</button></p>
      {/if}
      {@render loopRow()}

      <div class="graphs">
        <div class="views"><Seg label="Graph" value={graph} options={[{ id: "volume", label: "Volume change" }, { id: "response", label: "Frequency response" }]} onpick={(v) => (graph = v as typeof graph)} /></div>
        {#if graph === "volume"}<BoostChart level={lvl} points={d.plotted} />{:else}<ResponseGraph level={lvl} override={player.boostOverride} />{/if}
      </div>
      <div class="groups"><Groups gain={boost} /></div>
      <div class="row">
        <button class="btn primary" onclick={plot}>Plot values</button>
        <span class="muted">{d.plotted.length} plotted</span>
      </div>
      {#if d.plotted.length}
        <table class="dots num" aria-label="Plotted dots">
          <thead><tr><th>Level</th><th>Listening gain</th>{#each groups as g (g.id)}<th>{g.name}</th>{/each}<th></th></tr></thead>
          <tbody>
            {#each d.plotted as p (p.levelDb)}
              <tr class:here={Math.round(lvl) === p.levelDb}>
                <td>{p.name}</td>
                <td>{fmt(Math.min(0, Math.max(PLAYER_MIN_DB, vol + p.levelDb - lvl)), 0)} dB</td>
                {#each groups as g (g.id)}<td>{sgn(p.boosts[g.id] ?? 0)} dB</td>{/each}
                <td class="act">
                  <button class="btn" onclick={() => goTo(p)} title="Set the volume and the sliders to this dot">Go to</button>
                  <button class="btn" onclick={() => dropDot(p)} aria-label={`Remove the dot at ${p.levelDb} dB`} title="Remove this dot">×</button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}

      <div class="row">
        <button class="btn primary" onclick={save} disabled={d.plotted.length < 2}>{changed ? "Save changes" : "Save result"}</button>
        <button class="btn" onclick={end}>Stop for now</button>
      </div>
    </div>
  {/if}
{/if}
</div>

{#snippet boost(g: VolumeGroup)}
  {#if groups.some((x) => x.id === g.id)}
    {@const [lo, hi] = range(g.id)}
    {@const v = d.now[g.id] ?? 0}
    <div class="sl">
      <span class="lbl">Gain</span>
      <span class="sld"><Slider label={`${g.name} boost`} text={`${sgn(v)} dB`} value={v} min={lo} max={hi} step={0.1} oninput={(x) => setBoost(g.id, x)} /></span>
      <NumInput value={v} min={lo - 6} max={hi + 6} step={0.1} decimals={1} label={`${g.name} boost, dB`} onchange={(x) => setBoost(g.id, x)} />
      <span class="muted">dB</span>
    </div>
  {:else}
    <span class="muted">Not tuned: the group is off or has no gain.</span>
  {/if}
{/snippet}

{#snippet volumeRow()}
  <div class="row first">
    <LevelSlider label="Player volume" text={vol <= PLAYER_MIN_DB ? "Muted" : `${fmt(vol, 0)} dB`} value={vol} min={PLAYER_MIN_DB} max={0} step={1} flip marks={volMarks} oninput={(v) => (s.playerVolumeDb = v)} />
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
  .dots { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 12px; }
  .dots th { text-align: left; font-weight: 600; color: var(--text2); padding: 4px 8px; }
  .dots td { padding: 4px 8px; border-top: 1px solid var(--eq-grid); }
  .dots tr.here td { background: color-mix(in srgb, var(--text) 8%, transparent); }
  .dots .act { text-align: right; white-space: nowrap; }
  /* block layout, so the paragraphs keep their own spacing; 8 px grid */
  .ear { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 8px; }
  .ear > p { padding-inline: 16px; } /* top-level text lines up with the section title */
  .ear > p:has(+ .set-card) { margin-bottom: 16px; }
  .ear > .btn, .ear > .chips { margin-left: 16px; }
  .pick { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 16px 16px; }
  .small { font-size: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  .row.first { margin-top: 0; }
  .row + p { margin-top: 16px; }
  .sl { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .sld { flex: 1; min-width: 160px; }
  .nm { font-weight: 600; }
  .lbl { width: 62px; font-size: 12px; color: var(--text2); } /* lines up with the filters' labels */
  .mk i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .mk .nm { width: 150px; }
  .mk .num { width: 60px; }
  .num { font-variant-numeric: tabular-nums; }
  .chips { display: flex; flex-wrap: wrap; gap: 2px; width: max-content; max-width: 100%; margin: 0 0 16px; padding: 2px; border: 1px solid var(--control-border); border-radius: 6px; background: var(--bg2); }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 12px 2px; border-radius: 4px; font-size: 12px; color: var(--text2); }
  .chip:hover:not(:disabled) { background: var(--nav-hover); }
  .chip:disabled { opacity: .6; }
  .chip.on { background: var(--primary); color: var(--primary-text) !important; }
  /* one above the other, so they have the same shape as in the preview */
  .graphs { min-width: 0; margin-top: 16px; }
  .views { max-width: 420px; margin-bottom: 16px; }
  .groups { margin-top: 16px; }
</style>
