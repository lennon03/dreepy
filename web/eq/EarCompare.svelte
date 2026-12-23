<script lang="ts">
  // Set by ear by comparing (shared/earCompare.ts): a few seconds of the song that plays loop, first at the loud volume, then as A and B at a
  // quieter one, and you press the one that sounds closer. The volume only moves between the two that were chosen before Play was pressed.
  import { onDestroy, untrack } from "svelte";
  import { type Answer, bestAt, firstGuesses, type Guess, louderBy, narrow, plan, versions } from "../../shared/earCompare";
  import { flatAt } from "../../shared/math";
  import type { EarResult } from "../../shared/types";
  import { app, player } from "../core";
  import { borrowSound } from "../core/output.svelte";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import Slider from "../player/ui/Slider.svelte";
  import BoostChart from "./BoostChart.svelte";
  import { dbScale, dbTick, PL, PR } from "./graphScale";
  import NumberRow from "./NumberRow.svelte";
  import EarCard from "./EarCard.svelte";
  import { earGroups, keepResult, songLabel } from "./earSession.svelte";
  import LevelSlider from "./LevelSlider.svelte";
  import { atLevel, chartRange, clamp, earFitAt, earRows, fmtLevel, fromPercent, groupColor, largestGain, marksOf, reachDb, setPlayerLevel, sgn, toPercent } from "./util";

  const GAP = 8, PART_S = 4; // dB between the two volumes, seconds of the song
  type Side = "loud" | "A" | "B" | "off" | "on";
  const s = $derived(app.settings), cur = $derived(player.current);
  const on = $derived(s.eqEnabled && s.volumeEqEnabled);
  const groups = $derived(earGroups());
  const marks = $derived(marksOf(s.markers).map((m) => ({ value: m.db, name: m.name, color: m.color })));
  const lo = $derived(chartRange()[0]), hi = $derived(Math.min(chartRange()[1], reachDb()[1]));

  let quietAt = $state<number | null>(null), loudAt = $state<number | null>(null); // null: from the markers
  const loud = $derived(clamp(loudAt ?? marks.at(-2)?.value ?? hi, lo + GAP, Math.max(lo + GAP, hi)));
  const quiet = $derived(clamp(quietAt ?? marks[1]?.value ?? lo, lo, loud - GAP));
  const possible = $derived(hi - lo >= GAP);

  let run = $state.raw<{ ids: string[]; guesses: Record<string, Guess[]>; a: number; b: number; n: number }[]>([]); // the last is now, the others are for Back
  let scale = $state<Record<string, number>>({}); // the sliders at the end: a share of what the answers say
  let side = $state<Side>("loud"), hold = $state(false), saved = $state<EarResult | null>(null);
  let startVol: number | null = null;
  const now = $derived(run.at(-1)), asked = $derived(now ? plan(now.ids) : []);
  const comparing = $derived(!!now);
  $effect(() => { if (comparing) return borrowSound(); }); // it changes the sound: not while the helper plays bit-perfect
  const done = $derived(!!now && now.n >= asked.length), q = $derived(now && !done ? asked[now.n]! : null);
  const turns = $derived<Side[]>(done ? ["on", "off", "on", "off", "loud"] : ["loud", "A", "B", "A", "B"]);
  let turn = 0;

  const levelOf = (at: number) => loud - (loud - quiet) * at;
  const atOf = (level: number) => (loud - level) / (loud - quiet);
  const best = (id: string, at: number) => clamp(bestAt(now!.guesses[id]!, at).mean * (scale[id] ?? 1), -20, 20);
  /** What is saved: the boost at four volumes. The curve through them is what "On" plays, since it is what you will hear. */
  const points = $derived(!now ? [] : [1, 0.66, 0.33, 0].map((at) => ({ levelDb: Math.round(levelOf(at) * 10) / 10, name: fmtLevel(levelOf(at)), boosts: Object.fromEntries(now.ids.map((id) => [id, Math.round(best(id, at) * 10) / 10])) })));
  const rows = $derived(done ? earRows({ points }) : []);
  const curve = (id: string, level: number) => { const row = rows.find((x) => x.id === id); return row?.fit ? earFitAt(row, level) : now ? best(id, clamp(atOf(level), 0, 1)) : 0; };
  const filtersOf = (id: string, boost: number) => { const g = s.groups.find((x) => x.id === id)!, big = largestGain(g); return g.filters.filter((f) => f.enabled !== false).map((f) => ({ ...f, gainDb: big ? (f.gainDb * boost) / big : 0 })); };

  // ----- the sound -----
  const sound = $derived.by(() => {
    if (!now) return null;
    const none = Object.fromEntries(now.ids.map((id) => [id, 0]));
    if (side === "loud") return { level: loud, boosts: none };
    if (!q) return { level: quiet, boosts: side === "off" ? none : Object.fromEntries(now.ids.map((id) => [id, curve(id, quiet)])) };
    const [mine, other] = side === "A" ? [now.a, now.b] : [now.b, now.a], size = (b: number) => louderBy(filtersOf(q.group, b), 48000);
    // the louder of the two comes down, or it would win for being louder
    return { level: levelOf(q.at) + Math.min(0, size(other) - size(mine)), boosts: { ...Object.fromEntries(now.ids.map((id) => [id, best(id, q.at)])), [q.group]: mine } };
  });
  $effect(() => {
    const x = sound;
    untrack(() => { if (x && on) { player.boostOverride = x.boosts; setPlayerLevel(x.level); } });
  });
  // the same few seconds for every version: the next one starts when they start again
  let last = 0;
  $effect(() => {
    const t = player.timeSec;
    untrack(() => { if (now && player.loop && t < last - 0.5 && !hold) { turn = (turn + 1) % turns.length; side = turns[turn]!; } last = t; });
  });
  /** Where the graphs stand: without the cut that evens out A and B, which would tell them apart. */
  const shown = $derived(side === "loud" ? loud : levelOf(q?.at ?? 1));
  const part = $derived(player.loop ? clamp((player.timeSec - player.loop.startSec) / (player.loop.endSec - player.loop.startSec), 0, 1) : 0);
  function restart() { turn = 0; side = turns[0]!; hold = false; }

  // ----- the questions -----
  function ask(guesses: Record<string, Guess[]>, n: number, ids = now!.ids) {
    const next = plan(ids)[n];
    let a = 0, b = 0;
    if (next) { [a, b] = versions(guesses[next.group]!, next.at); if (Math.random() < 0.5) [a, b] = [b, a]; }
    run = [...run, { ids, guesses, a, b, n }];
    restart();
  }
  function start() {
    if (!cur || !groups.length || !possible) return;
    saved = null; run = []; scale = {}; startVol = s.playerVolumeDb;
    const at = atLevel(quiet).groups, from = Math.max(0, player.timeSec), end = Math.min(cur.durationSec || from + PART_S, from + PART_S);
    player.loop = end - from >= 1.5 ? { startSec: from, endSec: end } : { startSec: Math.max(0, end - PART_S), endSec: end };
    ask(Object.fromEntries(groups.map((g) => [g.id, firstGuesses(at.find((x) => x.id === g.id)?.boostDb ?? 0, largestGain(g))])), 0, groups.map((g) => g.id));
    if (!player.playing) player.toggle();
  }
  function answer(x: Answer) {
    if (!now || !q) return;
    ask({ ...now.guesses, [q.group]: narrow(now.guesses[q.group]!, q.at, now.a, now.b, x) }, now.n + 1);
  }
  function back() { run = run.slice(0, -1); scale = {}; restart(); }
  function press(x: Side) { if (x === "A" || x === "B") answer(x); else { side = x; hold = true; turn = Math.max(0, turns.indexOf(x)); } }
  function point(e: PointerEvent, x: Side | null) { if (e.pointerType !== "mouse") return; if (x) { side = x; hold = true; turn = turns.indexOf(x); } else hold = false; }
  /** Back to how it was, and never louder than before. */
  function end() {
    if (!now) return;
    run = []; hold = false;
    player.boostOverride = null; player.loop = null;
    if (startVol !== null && s.playerVolumeDb > startVol) s.playerVolumeDb = startVol;
    startVol = null;
  }
  function use() {
    if (!now) return;
    const r: EarResult = { id: "e" + Date.now().toString(36), at: Date.now(), song: songLabel(), names: Object.fromEntries(groups.map((g) => [g.id, g.name])), points: $state.snapshot(points) as EarResult["points"] };
    end();
    keepResult(r);
    saved = r;
  }
  onDestroy(end);
  $effect(() => nav.stopWith(!!now, end));
  // another song, or a group that went away, ends it
  let song: number | undefined;
  $effect(() => { const id = cur?.id, all = groups.map((g) => g.id); untrack(() => { if (now && (id !== song || now.ids.some((x) => !all.includes(x)))) end(); song = id; }); });

  const nameOf = (id: string) => s.groups.find((g) => g.id === id)?.name ?? id;
  const colorOf = (id: string) => groupColor(s.groups.findIndex((g) => g.id === id));
  const tiles = $derived<{ id: Side; name: string; level: number }[]>(done ? [{ id: "loud", name: "Loud", level: loud }, { id: "off", name: "Off", level: quiet }, { id: "on", name: "On", level: quiet }]
    : [{ id: "loud", name: "Loud", level: loud }, { id: "A", name: "A", level: levelOf(q?.at ?? 1) }, { id: "B", name: "B", level: levelOf(q?.at ?? 1) }]);
  const most = (id: string) => { const g = s.groups.find((x) => x.id === id)!; return Math.min(20, Math.max(8, 2 * Math.abs(largestGain(g)))) * Math.sign(largestGain(g)); };
  function setAt(id: string, v: number) { const base = bestAt(now!.guesses[id]!, 1).mean; if (Math.abs(base) > 0.01) scale = { ...scale, [id]: v / base }; side = "on"; hold = true; }

  // ----- the simple graph: each curve with how unsure it still is around it -----
  let W = $state(600);
  const X0 = PL, T = 22, N = 40;
  const PH = $derived(W < 480 ? 180 : 200), H = $derived(T + PH + 26);
  const area = $derived.by(() => {
    if (!now || nav.ui.earGraph !== "simple") return null;
    const levels = Array.from({ length: N + 1 }, (_, i) => fromPercent((100 * i) / N)), lines = now.ids.map((id) => ({ id, ys: levels.map((l) => { const at = clamp(atOf(l), 0, 1.6), m = done ? curve(id, l) : best(id, Math.min(1, at)), sd = done ? 0 : bestAt(now.guesses[id]!, Math.min(1, at)).sd; return [m - sd, m, m + sd] as const; }) }));
    const { low, top, step } = dbScale(lines.flatMap((l) => l.ys.map((v) => v[1]))); // the boosts set the scale, not how unsure they are
    const x = (p: number) => X0 + (p / 100) * (W - X0 - PR), y = (v: number) => T + ((top - clamp(v, low, top)) / (top - low)) * PH;
    const path = (l: (typeof lines)[number], j: number) => l.ys.map((v, i) => `${x((100 * i) / N).toFixed(1)} ${y(v[j]!).toFixed(1)}`);
    return { x, y, ticks: Array.from({ length: Math.round((top - low) / step) + 1 }, (_, i) => low + i * step), lines: lines.map((l) => ({ id: l.id, line: "M" + path(l, 1).join("L"), band: "M" + [...path(l, 0), ...path(l, 2).reverse()].join("L") + "Z" })) };
  });
</script>

<div class="cmp">
{#if !s.eqEnabled}<p class="warn">All effects are off. <button class="btn sm" onclick={() => (s.eqEnabled = true)}>Switch on</button></p>
{:else if !s.volumeEqEnabled}<p class="warn">Volume boost is off. <button class="btn sm" onclick={() => (s.volumeEqEnabled = true)}>Switch on</button></p>{/if}
{#if app.globalNeutral}<p class="warn">Whole computer is on, so the versions cannot be heard here. Switch it off first.</p>{/if}
{#if saved}
  <EarCard r={saved} chart />
  <div class="row"><button class="btn" onclick={() => (saved = null)}>Compare again</button></div>
{:else if !now}
  <p class="muted">Dreepy plays a song at your loud volume, then two versions at your quiet one. Press the one that sounds closer.</p>
  <div class="set-card pad">
    <h4 class="vol">Quiet</h4>
    <LevelSlider label="Quiet volume" text={fmtLevel(quiet)} value={quiet} min={lo} max={chartRange()[1]} limit={loud - GAP} step={1} {marks} oninput={(v) => (quietAt = v)} />
    <h4 class="vol">Loud</h4>
    <LevelSlider label="Loud volume" text={fmtLevel(loud)} value={loud} min={lo} max={chartRange()[1]} limit={hi} step={1} {marks} oninput={(v) => { quietAt = Math.min(quiet, v - GAP); loudAt = v; }} />
    {#if !possible}<p class="warn">Turn up the system volume: the player cannot reach a loud volume now.</p>{/if}
    {#if !groups.length}<p class="warn">No group in this profile has a filter that is on and not 0 dB, so there is nothing to tune.</p>{/if}
    <div class="row"><button class="btn primary" onclick={start} disabled={!cur || !on || app.globalNeutral || !groups.length || !possible}><Icon name="player-play" size={14} />Play, up to {fmtLevel(loud)}</button>{#if !cur}<span class="muted">Play a song first</span>{/if}</div>
  </div>
{:else}
  <div class="set-card pad">
    <div class="head"><h4>{#if q}Which <span style:color={colorOf(q.group)}>{nameOf(q.group).toLowerCase()}</span> is closer to Loud?{:else}Your sound{/if}</h4>
      {#if !done}<div class="dots" role="img" aria-label="{now.n} of {asked.length} answered">{#each asked as _, i}<i class:full={i < now.n}></i>{/each}</div>{/if}</div>
    <div class="tiles" role="group" aria-label="Versions">
      {#each tiles as t (t.id)}
        <button class="tile" class:playing={side === t.id && player.playing} aria-pressed={side === t.id} onclick={() => press(t.id)} onpointerenter={(e) => point(e, t.id)} onpointerleave={(e) => point(e, null)}>
          <strong>{t.name}</strong><small>{fmtLevel(t.level)}</small><span style:transform="scaleX({side === t.id ? (hold ? 1 : part) : 0})"></span>
        </button>
      {/each}
    </div>
    {#if done}
      <div class="fine">{#each now.ids as id (id)}
        {@const v = best(id, 1)}
        <div><i style:background={colorOf(id)}></i><span class="ellipsis">{nameOf(id)}</span><Slider label="{nameOf(id)} boost" text="{sgn(v)} dB" value={v} min={Math.min(0, most(id))} max={Math.max(0, most(id))} step={0.1} oninput={(x) => setAt(id, x)} /><output>{sgn(v)} dB</output></div>
      {/each}</div>
    {/if}
    <div class="row">
      {#if done}<button class="btn primary" onclick={use} disabled={!rows.some((x) => x.sendable)}>Use this sound</button><button class="btn" onclick={start}>Start over</button>
      {:else}<button class="btn" onclick={() => answer("same")}>Can't tell</button>{/if}
      {#if run.length > 1}<button class="btn minimal" onclick={back}>Back</button>{/if}
      <span class="grow"></span>
      {#if !player.playing}<button class="btn" onclick={() => player.toggle()}><Icon name="player-play" size={14} />Play</button>{/if}
      <button class="btn minimal" onclick={end}>Stop</button>
    </div>
    <div class="views"><Seg label="Graph" value={nav.ui.earGraph} options={[{ id: "detailed", label: "Detailed" }, { id: "simple", label: "Simple" }]} onpick={(v) => (nav.ui.earGraph = v)} /></div>
    {#if area}
      <div class="row0"><NumberRow level={shown} word="Volume now" secret={!done} groups={now.ids.map((id) => ({ id, name: nameOf(id), ci: s.groups.findIndex((g) => g.id === id), boostDb: curve(id, shown) }))} /></div>
      <div bind:clientWidth={W}><svg width={W} height={H} role="img" aria-label="The boost at each volume">
        {#each area.ticks as v}<line x1={X0} x2={W - PR} y1={area.y(v)} y2={area.y(v)} /><text x={X0 - 8} y={area.y(v) + 4} text-anchor="end">{dbTick(v)}</text>{/each}
        <text x={X0 - 8} y={T - 10} text-anchor="end">dB</text>
        {#each W < 480 ? [0, 50, 100] : [0, 25, 50, 75, 100] as p}<text x={p === 100 ? W - 1 : area.x(p)} y={T + PH + 19} text-anchor={p === 100 ? "end" : "middle"}>{p}%</text>{/each}
        <line class="now" x1={area.x(clamp(toPercent(shown), 0, 100))} x2={area.x(clamp(toPercent(shown), 0, 100))} y1={T} y2={T + PH} />
        {#each area.lines as l (l.id)}<path d={l.band} fill={colorOf(l.id)} opacity="0.18" /><path d={l.line} fill="none" stroke={colorOf(l.id)} stroke-width="2" />{/each}
      </svg></div>
    {:else}<BoostChart level={shown} height={240} names ear={{ points: done ? points.filter((p) => p.levelDb < flatAt(s)) : [], groups: now.ids, curve, blind: true, secret: !done }} />{/if}
  </div>
{/if}
</div>

<style>
  .cmp { font-size: 14px; line-height: 20px; }
  p { margin: 0 0 12px; }
  .cmp > p { padding-inline: 16px; }
  .pad > p { margin: 12px 0 0; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
  .grow { flex: 1; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  h4 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
  .vol { margin-bottom: 8px; font-size: 14px; line-height: 20px; }
  .vol:not(:first-child) { margin-top: 16px; }
  .dots { display: flex; gap: 5px; }
  .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--control-border); }
  .dots i.full { background: var(--text); }
  .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
  .tile { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 88px; border: 1px solid var(--control-border); border-radius: 8px; background: var(--bg2); color: var(--text2); }
  .tile strong { font-size: 18px; line-height: 24px; font-weight: 600; }
  .tile small { font-size: 12px; font-variant-numeric: tabular-nums; }
  .tile:hover { border-color: var(--control-border-hover); }
  .tile.playing { color: var(--text); background: var(--secondary-hover); }
  .tile span { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--primary); transform-origin: left; }
  .fine { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
  .fine > div { display: grid; grid-template-columns: 10px 80px 1fr 64px; align-items: center; gap: 8px; }
  .fine i { width: 10px; height: 10px; border-radius: 50%; }
  output { text-align: right; font-variant-numeric: tabular-nums; }
  .views { width: 180px; margin: 20px 0 12px; }
  .row0 { margin-bottom: 8px; }
  svg { display: block; }
  svg line { stroke: var(--eq-grid); }
  svg line.now { stroke: var(--text2); }
  svg text { fill: var(--text2); font-size: 12px; }
</style>
