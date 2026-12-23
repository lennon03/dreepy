<script lang="ts">
  // Set by ear: pick a volume, set each group's boost there, plot it, and do the same at other volumes; a curve is fitted through the dots.
  // The sliders start from the boost in use, then from the curve so far. "Use this sound" saves the dots and puts the curve in the profile.
  // The draft lives in earSession (memory), so leaving the tab loses nothing. A saved result goes to the history (on Volume boost).
  import { onDestroy, onMount, untrack } from "svelte";
  import { widestGap } from "../../shared/boostcurves";
  import { DEFAULT_MARKERS } from "../../shared/defaults";
  import type { EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { borrowSound } from "../core/output.svelte";
  import { nav, type Menu } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import BoostChart from "./BoostChart.svelte";
  import EarCard from "./EarCard.svelte";
  import { ear, earGroups, loadResult, newDraft, songLabel, useResult, type Plotted } from "./earSession.svelte";
  import Groups from "./Groups.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import NumberRow from "./NumberRow.svelte";
  import NumInput from "./NumInput.svelte";
  import { remove } from "./remove";
  import ResponseGraph from "./ResponseGraph.svelte";
  import { atLevel, bounds, chartRange, clamp, earFitAt, earLabel, earRows, fmt, fmtLevel, groupColor, largestGain, marksOf, reachDb, setPlayerLevel, sgn } from "./util";

  const MAX_RESULTS = 30, MAX_DOTS = 20, NEXT_GAP_DB = 10;
  let active = $state(false); // the flow is open (else: start, continue the draft, or the result)
  $effect(() => { if (active) return borrowSound(); }); // it changes the sound: not while the helper plays bit-perfect
  let startVol: number | null = null; // the player volume when the flow was opened

  const s = $derived(app.settings);
  const d = $derived(ear.draft!); // only used while there is a draft
  const cur = $derived(player.current);
  const lvl = $derived(app.live.levelDb);
  const on = $derived(s.eqEnabled && s.volumeEqEnabled);
  const untagged = $derived(cur !== null && cur.trackGainDb === null);
  const groups = $derived(earGroups());
  const list = $derived(marksOf(s.markers)); // quietest first, with colours
  const saved = $derived(ear.draft?.editing ? s.earResults.find((x) => x.id === d.editing) : undefined);

  // ----- the sound: at a level the sliders were moved at, what they were set to; at a dot, the dot; elsewhere the curve through the dots, or the boost in use -----
  const at = $derived(Math.round(lvl * 10) / 10);
  const rows = $derived(ear.draft?.plotted.length ? earRows({ points: d.plotted }) : []);
  /** The boost in use at a level, by group; kept until the settings change. */
  const inUse = $derived.by(() => {
    JSON.stringify([s.groups, s.boostAmount, s.markers, s.gear]);
    const known = new Map<number, Record<string, number>>();
    return (level: number) => untrack(() => {
      let v = known.get(level);
      if (!v) known.set(level, v = Object.fromEntries(atLevel(level, { settings: { ...s, eqEnabled: true, volumeEqEnabled: true } }).groups.map((g) => [g.id, g.boostDb])));
      return v;
    });
  });
  const curve = (id: string, level: number) => { const row = rows.find((x) => x.id === id); return row?.fit ? earFitAt(row, level) : inUse(level)[id] ?? 0; };
  const dotAt = (level: number) => d.plotted.find((p) => Math.abs(p.levelDb - level) < 0.5);
  const dot = $derived(ear.draft ? dotAt(at) : undefined);
  const touched = $derived(ear.draft?.touched && Math.abs(d.touched!.levelDb - at) < 0.5 ? d.touched!.boosts : null);
  const sound = $derived<Record<string, number>>(Object.fromEntries(groups.map((g) => [g.id, touched?.[g.id] ?? dot?.boosts[g.id] ?? Math.round(curve(g.id, lvl) * 10) / 10])));
  let bare = $state(false); // "No boost" is held
  $effect(() => {
    const next = !active || !ear.draft ? null : bare ? Object.fromEntries(groups.map((g) => [g.id, 0])) : { ...sound };
    untrack(() => { if (JSON.stringify(player.boostOverride) !== JSON.stringify(next)) player.boostOverride = next; });
  });
  // the loop that is set belongs to the draft
  $effect(() => { if (active && ear.draft && player.loop && cur?.id === d.songId) d.loop = { ...player.loop }; });

  // ----- start, continue, leave -----
  function open() { startVol = s.playerVolumeDb; active = true; }
  const measured = () => JSON.stringify(s.markers.map((m) => m.db)) !== JSON.stringify(DEFAULT_MARKERS.map((m) => m.db));
  function start() {
    if (!cur) return;
    ear.draft = newDraft(measured() ? "map" : "markers"); // the markers are asked for once: they stay
    open();
  }
  function resume() {
    if (!cur) return;
    d.songId ??= cur.id;
    d.song ||= songLabel();
    if (d.loop && d.songId === cur.id) player.loop = { ...d.loop };
    open();
  }
  /** Leaves the flow, not the draft: no override, no loop, and never louder than it was. */
  function end() {
    bare = false; back = null;
    player.boostOverride = null;
    if (active) player.loop = null;
    if (startVol !== null && s.playerVolumeDb > startVol) s.playerVolumeDb = startVol;
    active = false; startVol = null;
    if (ear.draft && saved && !changed && !d.touched) ear.draft = null; // nothing to come back to
  }
  // a result opened with Edit starts by itself
  $effect(() => {
    const e = ear.draft;
    if (!e?.resume) return;
    untrack(() => {
      e.resume = false;
      e.songId = cur?.id ?? null; e.song = saved?.song || songLabel();
      if (!active) open();
    });
  });
  // the draft was dropped (deleted result, new): the flow closes
  $effect(() => { if (!ear.draft && untrack(() => active)) untrack(end); });
  onMount(() => { if (ear.draft && !ear.draft.resume && saved && !changed) ear.draft = null; });
  // also runs when the tab changes or the settings window closes
  onDestroy(end);
  $effect(() => nav.stopWith(active, end)); // Escape is "Stop for now" first (S4): the draft is kept

  // ----- volume: one scale for the slider, the graph and the page's header -----
  const reach = $derived(reachDb());
  const scale = $derived.by((): [number, number] => {
    const [lo, hi] = chartRange();
    return ear.draft?.cur === "markers" ? [Math.floor(lo) - 10, Math.max(hi, reach[1])] : [lo, hi];
  });
  let back = $state<number | null>(null); // the player volume to go back to after "Turn up to"
  function goLevel(db: number) { back = null; setPlayerLevel(db); }
  const turn = (db: number) => (db > lvl ? `Turn up to ${fmtLevel(db)}` : `Turn down to ${fmtLevel(db)}`);
  // the loud volume to compare with: the loudest marker but one (the loudest is a limit, not a listening volume), as far as the player reaches
  const loud = $derived.by(() => {
    const ok = list.length > 2 ? list.slice(0, -1) : list;
    return Math.min(ok.at(-1)?.db ?? chartRange()[1], reach[1]);
  });
  function toLoud() { const was = s.playerVolumeDb; setPlayerLevel(loud); back = was; }
  function goBack() { if (back !== null) s.playerVolumeDb = Math.min(back, s.playerVolumeDb); back = null; }
  /** Held (mouse, finger, Space or Enter): the sound without the boost. */
  const hold = (n: HTMLElement) => {
    const down = (e: Event) => { if (e instanceof KeyboardEvent) { if (e.key !== " " && e.key !== "Enter") return; e.preventDefault(); } bare = true; };
    const up = () => (bare = false);
    const stop = (e: Event) => e.preventDefault();
    n.addEventListener("pointerdown", down); n.addEventListener("keydown", down); n.addEventListener("keyup", up); n.addEventListener("blur", up); n.addEventListener("contextmenu", stop);
    for (const t of ["pointerup", "pointercancel", "blur"]) window.addEventListener(t, up);
    return { destroy() { up(); for (const t of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(t, up); } };
  };

  // ----- markers -----
  const untilWhy = (id: string): string => {
    const [lo, hi] = bounds(s.markers, id), top = list.at(-1);
    return at < lo ? `Must be louder than ${list.at(-2)?.name}` : at > hi ? `Must be quieter than ${top?.name}` : "";
  };
  function setMarker(id: string) {
    const m = s.markers.find((x) => x.id === id);
    if (m) m.db = at;
  }
  function loop() {
    if (player.loop) { player.loop = null; d.loop = null; return; }
    if (!cur) return;
    const a = Math.max(0, player.timeSec), b = Math.min(cur.durationSec || a + 10, a + 10);
    if (b - a >= 1) player.loop = { startSec: a, endSec: b };
    if (!player.playing) player.toggle();
  }

  // ----- the sliders and the dots -----
  function range(id: string): [number, number] {
    const g = s.groups.find((x) => x.id === id);
    const big = g ? Math.max(0, ...g.filters.map((f) => Math.abs(f.gainDb))) : 0;
    const ext = Math.max(6, big * 2);
    return g && largestGain(g) < 0 ? [-ext, Math.min(3, ext / 4)] : [Math.max(-3, -ext / 4), ext];
  }
  const setBoost = (id: string, v: number) => { d.touched = { levelDb: at, boosts: { ...sound, [id]: v } }; };
  const moved = $derived(!!touched && (!dot || groups.some((g) => touched[g.id] !== dot.boosts[g.id]))); // the sliders hold something the graph has no dot for
  /** Adds the level now and the boosts of the sliders as dots; dots at the same level are replaced. */
  function plot() {
    const mk = list.find((x) => Math.abs(x.db - at) < 0.5);
    const p: Plotted = { levelDb: at, ...(mk ? { marker: mk.id } : {}), name: mk?.name ?? fmtLevel(at), boosts: { ...dot?.boosts, ...sound } };
    d.plotted = [...d.plotted.filter((x) => x !== dot), p].sort((a, b) => a.levelDb - b.levelDb);
    d.touched = null;
  }
  function drag(level: number, id: string, v: number) {
    const p = d.plotted.find((x) => x.levelDb === level), [lo, hi] = range(id);
    if (p) p.boosts[id] = clamp(v, lo - 6, hi + 6);
    if (d.touched?.levelDb === level) d.touched = null;
  }
  const dropDot = (level: number) => { d.plotted = d.plotted.filter((x) => x.levelDb !== level); };
  /** Where the second or third dot would help most: in the widest gap, at a marker when one is near. */
  const next = $derived.by(() => {
    if (!ear.draft || !d.plotted.length || d.plotted.length > 2) return null;
    const [lo, hi] = chartRange(), dots = d.plotted.map((p) => p.levelDb), mid = widestGap(dots, lo, hi, NEXT_GAP_DB);
    if (mid === null) return null;
    const mk = list.filter((m) => Math.abs(m.db - mid) <= 4 && dots.every((l) => Math.abs(l - m.db) > 3)).sort((a, b) => Math.abs(a.db - mid) - Math.abs(b.db - mid))[0];
    const l = Math.min(mk?.db ?? Math.round(mid), Math.floor(reach[1]));
    return dots.every((x) => Math.abs(x - l) > 3) ? l : null;
  });

  // ----- finishing -----
  const plain = (ps: { levelDb: number; name: string; boosts: Record<string, number> }[]) => JSON.stringify(ps.map((p) => [p.levelDb, p.name, Object.entries(p.boosts).sort(([a], [b]) => (a < b ? -1 : 1))]));
  const changed = $derived(!!saved && !!ear.draft && plain(d.plotted) !== plain(saved.points));
  const count = $derived(ear.draft ? d.plotted.length + (moved && !dot ? 1 : 0) : 0); // what is set now counts: it is plotted when you finish
  const missing = $derived(!ear.draft ? "" : count < 2 ? (count ? "1 more dot" : "2 dots needed") : rows.some((x) => x.sendable) ? "" : `A dot below ${fmtLevel(chartRange()[1])} is needed`);
  /** Saves the dots, puts the curve through them in the profile and closes the flow. Undo is on the card that shows then. */
  function use() {
    if (missing) return;
    if (moved) plot(); // what is heard now is part of it
    const names = { ...saved?.names, ...Object.fromEntries(groups.map((g) => [g.id, g.name])) };
    const r: EarResult = { id: saved?.id ?? "e" + Date.now().toString(36), ...(saved?.name ? { name: saved.name } : {}), at: Date.now(), song: d.song || songLabel(), names, points: $state.snapshot(d.plotted) as EarResult["points"] };
    const i = s.earResults.findIndex((x) => x.id === r.id);
    if (i >= 0) s.earResults.splice(i, 1);
    s.earResults.unshift(r);
    if (s.earResults.length > MAX_RESULTS) s.earResults.length = MAX_RESULTS;
    ear.activeId = r.id; ear.draft = null;
    end();
    useResult(r);
  }
  /** Drops the unfinished draft. G1: the confirm dialog first, see remove.ts. */
  function startOver() {
    remove({ title: saved ? "Discard changes" : "Start over", label: saved ? "Discard" : "Start over",
      message: saved ? "Discard the changes to this result? It keeps the dots it had." : "Throw away the unfinished Set by ear? Its dots are not saved.",
      run: () => (ear.draft = null) });
  }

  // ----- the saved results: a list to pick from, the rest behind the dots -----
  const activeResult = $derived(s.earResults.find((x) => x.id === ear.activeId));
  let renaming = $state(false);
  const focus = (n: HTMLInputElement) => { n.focus(); n.select(); };
  /** Runs `go` at once, or after asking when the draft has dots that are not saved. */
  function guard(go: () => void) {
    if (ear.draft && d.plotted.length && (!saved || changed)) nav.confirm = { title: "Leave this one", message: "Its dots are not saved.", label: "Leave", run: go };
    else go();
  }
  function show(id: string) { guard(() => { ear.draft = null; end(); ear.activeId = id; }); }
  function pick(e: Event & { currentTarget: HTMLSelectElement }) {
    const v = e.currentTarget.value;
    e.currentTarget.value = activeResult?.id ?? ""; // it moves when the question, if any, is answered
    if (v) show(v);
  }
  function edit(r: EarResult) { loadResult($state.snapshot(r) as EarResult); }
  const more = (): Menu => [
    { label: "New", icon: "plus", run: () => guard(() => { ear.draft = null; end(); ear.activeId = null; if (cur && on) start(); }) },
    ...(activeResult ? ([
      { label: "Rename", icon: "pencil", run: () => { renaming = true; } },
      ...(s.earResults.length < MAX_RESULTS ? [{ label: "Duplicate", icon: "layout-grid", run: duplicate } as const] : []),
      "sep",
      { label: "Delete", icon: "trash", run: () => remove({ title: "Delete result", label: "Delete", message: `Delete "${earLabel(activeResult)}"? The sound in use stays.`, run: () => { s.earResults.splice(s.earResults.findIndex((x) => x.id === activeResult.id), 1); ear.activeId = null; ear.draft = null; } }) },
    ] satisfies Menu) : []),
  ];
  function duplicate() {
    const r = activeResult;
    if (!r) return;
    const copy: EarResult = { ...$state.snapshot(r) as EarResult, id: "e" + Date.now().toString(36), name: `${earLabel(r)} copy`.slice(0, 100), at: Date.now() };
    s.earResults.unshift(copy);
    show(copy.id);
  }

  let graph = $state<"volume" | "response">("volume"); // one graph at a time, as in the preview
</script>

<div class="ear">
{#if s.earResults.length || active}
<div class="pick">
  {#if active && ear.draft}<div class="steps"><Seg label="Steps" value={d.cur} options={[{ id: "markers", label: "Markers" }, { id: "map", label: "Map" }]} onpick={(v) => (d.cur = v as typeof d.cur)} /></div>{/if}
  <span class="grow"></span>
  {#if s.earResults.length}
    {#if renaming && activeResult}
      <input use:focus class="input res" aria-label="Result name" maxlength="100" value={activeResult.name ?? ""} onblur={(e) => { const v = e.currentTarget.value.trim(); if (v) activeResult.name = v; renaming = false; }}
        onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { e.preventDefault(); e.currentTarget.value = ""; renaming = false; } }} />
    {:else}
      <select class="input res" aria-label="Saved results" value={activeResult?.id ?? ""} onchange={pick}><button><selectedcontent></selectedcontent></button>
        {#if !activeResult}<option value="">{ear.draft ? "New" : "Saved results"}</option>{/if}
        {#each s.earResults as r (r.id)}<option value={r.id}>{earLabel(r)}</option>{/each}
      </select>
    {/if}
    <button class="btn minimal" aria-label="More" aria-haspopup="menu" onclick={(e) => nav.openMenuAt(e, more())}><Icon name="dots-vertical" size={16} /></button>
  {/if}
</div>
{/if}
{#if !active || !ear.draft}
  {#if ear.draft || !activeResult}<p class="muted">Set the bass and treble that sound right at a few volumes. Dreepy draws the curve through them.</p>{/if}
  {#if !cur && !activeResult}<p class="warn">Play a song first.</p>{/if}
  {@render offNote()}
  {#if ear.draft}
    <div class="set-card pad">
      <p>Unfinished{d.song ? `: ${d.song}` : ""}, {d.plotted.length} {d.plotted.length === 1 ? "dot" : "dots"}</p>
      <div class="row">
        <button class="btn primary" onclick={resume} disabled={!cur || !on}>Continue</button>
        <button class="btn" onclick={startOver}>{saved ? "Discard changes" : "Start over"}</button>
      </div>
    </div>
  {:else if activeResult}
    <EarCard r={activeResult} chart onedit={() => edit(activeResult)} />
  {:else}
    <button class="btn primary" onclick={start} disabled={!cur || !on}>Start Set by ear</button>
  {/if}
{:else}
  <div class="set-card pad">
    <LevelSlider label="Volume" text={fmtLevel(lvl)} value={lvl} min={scale[0]} max={scale[1]} limit={reach[1]} step={1} marks={list.map((m) => ({ value: m.db, name: m.name, color: m.color }))} oninput={goLevel} />
    {#if reach[1] < scale[1] - 0.5 && lvl > reach[1] - 1}<p class="muted">The player is at its loudest. Turn up the system volume to go further.</p>{/if}
    {@render offNote()}
    {#if app.globalNeutral}<p class="warn">Whole computer is on, so changes made here are only heard once they are in use.</p>{/if}
    {#if untagged}<p class="warn">This song could not be measured. Pick another one.</p>{/if}
    {#if !groups.length}<p class="warn">No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.</p>{/if}

    {#if d.cur === "markers"}
      <p>{player.playing ? "For each marker," : "Play the song. For each marker,"} move the volume until it fits the name, then press Set.</p>
      <div class="mks">
      {#each list as m (m.id)}
        {@const why = untilWhy(m.id)}
        <div class="mk">
          <i style:background={m.color}></i>
          <span class="nm ellipsis" style:color={m.color}>{m.name}</span>
          <span class="num">{fmtLevel(m.db)}</span>
          {#if why}<span class="muted why">{why}</span>
          {:else}<button class="btn" onclick={() => setMarker(m.id)} disabled={!player.playing || m.db === at}>Set to {fmtLevel(at)}</button>{/if}
        </div>
      {/each}
      </div>
      <div class="row">
        {@render playRow()}
        <button class="btn minimal" onclick={() => { nav.toRange = true; nav.openTab("main"); }}>All markers</button>
      </div>
      <div class="row foot">
        <button class="btn primary" onclick={() => (d.cur = "map")} disabled={!groups.length}>Next: map the sound</button>
        <button class="btn" onclick={end}>Stop for now</button>
      </div>
    {:else}
      <div class="gains">{#each groups as g (g.id)}{@render boost(g)}{/each}</div>
      <div class="row">
        <button class="btn primary plot" onclick={plot} disabled={(!!dot && !moved) || (!dot && d.plotted.length >= MAX_DOTS)}>{dot && !moved ? "Plotted" : "Plot values"}</button>
        <button class="btn hold" class:on={bare} use:hold use:tip={"Hold to hear it without the boost"}>Hold: no boost</button>
        {#if back !== null}<button class="btn" onclick={goBack}>Turn back down</button>
        {:else if loud - lvl >= 1}<button class="btn" onclick={toLoud}>{turn(loud)}</button>{/if}
        <span class="grow"></span>
        {@render playRow()}
      </div>

      <div class="views">
        <Seg label="Graph" value={graph} options={[{ id: "volume", label: "Volume change" }, { id: "response", label: "Frequency response" }]} onpick={(v) => (graph = v as typeof graph)} />
        <span class="grow"></span>
        {#if next !== null && Math.abs(next - lvl) >= 1}<span class="next">Next dot <button class="btn sm" onclick={() => goLevel(next)}>{turn(next)}</button></span>{/if}
      </div>
      {#if graph === "volume"}
        <BoostChart level={lvl} height={260} ear={{ points: d.plotted, groups: groups.map((g) => g.id), curve, open: d.touched && !touched ? d.touched : null, next, ondrag: drag, onremove: dropDot }} />
      {:else}
        <div class="nums"><NumberRow level={lvl} word="Volume now" override={player.boostOverride} /></div>
        <ResponseGraph level={lvl} override={player.boostOverride} />
      {/if}
      {#if d.plotted.length}
        <table class="dots num" aria-label="Plotted dots">
          <thead><tr><th>Volume</th>{#each groups as g (g.id)}<th>{g.name}</th>{/each}<th></th></tr></thead>
          <tbody>
            {#each d.plotted as p (p.levelDb)}
              {@const here = Math.abs(lvl - p.levelDb) < 0.5}
              <tr class:here>
                <td>{p.name === fmtLevel(p.levelDb) || p.name.endsWith("%") ? "" : `${p.name} `}{fmtLevel(p.levelDb)}</td>
                {#each groups as g (g.id)}<td>{#if g.id in p.boosts}{sgn(p.boosts[g.id]!)}<span class="wide">&nbsp;dB</span>{/if}</td>{/each}
                <td class="act">
                  <button class="btn sm" onclick={() => goLevel(p.levelDb)} disabled={here || p.levelDb > reach[1] + 0.5}>{here ? "Here" : p.levelDb > lvl ? "Turn up" : "Turn down"}</button>
                  <button class="btn minimal sm" onclick={() => dropDot(p.levelDb)} aria-label={`Remove the dot at ${fmtLevel(p.levelDb)}`} title="Remove"><Icon name="x" size={14} /></button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
      <details><summary>Filters</summary><Groups byEar /></details>

      <div class="row foot">
        <button class="btn primary" onclick={use} disabled={!!missing}>Use this sound</button>
        <button class="btn" onclick={end}>Stop for now</button>
        {#if missing}<span class="muted">{missing}</span>{/if}
      </div>
    {/if}
  </div>
{/if}
</div>

{#snippet boost(g: (typeof groups)[number])}
  {@const [lo, hi] = range(g.id)}
  {@const v = sound[g.id] ?? 0}
  {@const c = groupColor(s.groups.findIndex((x) => x.id === g.id))}
  <div class="sl">
    <i style:background={c}></i>
    <span class="lbl ellipsis">{g.name}</span>
    <span class="sld"><Slider label={`${g.name} boost`} text={`${sgn(v)} dB`} value={v} min={lo} max={hi} step={0.1} oninput={(x) => setBoost(g.id, Math.round(x * 10) / 10)} /><b style:left="{((0 - lo) / (hi - lo)) * 100}%"></b></span>
    <NumInput value={v} min={lo - 6} max={hi + 6} step={0.1} decimals={1} label={`${g.name} boost, dB`} onchange={(x) => setBoost(g.id, x)} />
    <span class="muted">dB</span>
  </div>
{/snippet}

{#snippet offNote()}
  {#if !s.eqEnabled}<p class="warn">All effects are off. <button class="btn sm" onclick={() => (s.eqEnabled = true)}>Switch on</button></p>
  {:else if !s.volumeEqEnabled}<p class="warn">Volume boost is off. <button class="btn sm" onclick={() => (s.volumeEqEnabled = true)}>Switch on</button></p>{/if}
{/snippet}

{#snippet playRow()}
  {#if !player.playing}<button class="btn" onclick={() => player.toggle()} disabled={!cur}><Icon name="player-play" size={14} />Play</button>{/if}
  <button class="btn loop" class:on={!!player.loop} aria-pressed={!!player.loop} onclick={loop} disabled={!cur}><Icon name="repeat" size={14} /><span>{#if player.loop}Loop {fmt(player.loop.startSec, 0)}–{fmt(player.loop.endSec, 0)} s{:else}Loop 10 s<span class="wide">&nbsp;from here</span>{/if}</span></button>
{/snippet}

<style>
  /* block layout, so the paragraphs keep their own spacing; 8 px grid */
  .ear { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 8px; }
  p .btn { margin-left: 4px; }
  .ear > p { padding-inline: 16px; } /* top-level text lines up with the section title */
  .ear > p:has(+ .set-card) { margin-bottom: 16px; }
  .ear > .btn { margin-left: 16px; }
  .pad > p { margin: 12px 0 0; }
  .pad > p:first-child { margin-top: 0; }
  .pick { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 32px; margin: 0 0 12px; }
  .steps { width: 180px; }
  .grow { flex: 1; }
  .res { width: auto; max-width: 300px; min-width: 0; font-size: 12px; background-color: transparent; border-color: transparent; color: var(--text2); }
  .res:is(input) { width: 280px; }
  .res:is(input), .res:hover { border-color: var(--control-border); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 0; }
  .foot { margin-top: 20px; }
  .gains { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
  .sl { display: flex; gap: 8px; align-items: center; }
  .sl i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .sld { position: relative; flex: 1; min-width: 80px; }
  .sld b { position: absolute; top: -3px; width: 1px; height: 12px; background: var(--text2); pointer-events: none; } /* 0 dB */
  .lbl { width: 96px; font-weight: 500; }
  .hold { touch-action: none; user-select: none; -webkit-touch-callout: none; }
  .btn.on { background: var(--secondary-hover); border-color: var(--control-border-hover); }
  .loop.on { color: var(--link); }
  .mks { margin-top: 8px; }
  .mk { display: flex; align-items: center; gap: 8px; min-height: 40px; }
  .mk i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .nm { width: 150px; font-weight: 600; }
  .mk .num { width: 60px; }
  .why { font-size: 12px; }
  .num { font-variant-numeric: tabular-nums; }
  .nums { margin-bottom: 8px; }
  .views { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 20px 0 12px; }
  .views > :global(.seg) { width: 300px; max-width: 100%; }
  .next { font-size: 12px; color: var(--text2); }
  .next .btn { margin-left: 6px; }
  .dots { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 12px; }
  .dots th { text-align: left; font-weight: 600; color: var(--text2); padding: 4px 8px; }
  .dots td { padding: 4px 8px; border-top: 1px solid var(--eq-grid); }
  .dots tr.here td { background: color-mix(in srgb, var(--text) 6%, transparent); }
  .dots .act { text-align: right; white-space: nowrap; }
  .dots .act .btn { vertical-align: middle; }
  details { margin-top: 16px; }
  summary { width: max-content; color: var(--text2); cursor: pointer; }
  summary:hover { color: var(--text); }
  @media (max-width: 700px) {
    .lbl { width: 52px; }
    .wide { display: none; }
    .row > .grow { display: none; }
    .row > .btn { flex: 1 1 calc(50% - 4px); justify-content: center; padding-inline: 8px; white-space: nowrap; } /* even rows: two side by side, one alone fills its row */
    .row > .plot { flex-basis: 100%; }
    .row > .loop { padding-inline: 4px; gap: 6px; }
    .pick .grow { display: none; }
    .steps { width: 100%; }
    .res { flex: 1; max-width: none; }
    .nm { flex: 1; } .mk .num { width: 38px; }
    .dots :is(th, td) { padding-inline: 4px; white-space: nowrap; }
  }
</style>
