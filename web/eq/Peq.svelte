<script lang="ts" module>
  // Kept outside the component, so undo history survives switching tabs.
  const history: string[] = [];
  const undone: string[] = [];
</script>

<script lang="ts">
  // A second way to edit the same bands as the Graph tab, laid out like a hardware PEQ editor.
  import { untrack } from "svelte";
  import { DEFAULT_FIXED, PRESETS } from "../../shared/defaults";
  import { combinedResponseDb, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import { formatPeq, parsePeq } from "../../shared/peqtext";
  import type { CurveData, Filter } from "../../shared/types";
  import { api, app } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import NumInput from "./NumInput.svelte";
  import { change, clamp, filtersOf, FIXED, fmt, groupColor, loadCurve, logX, MAX_FILTERS, MAX_FREQ, MAX_GAIN, MAX_Q, MIN_FREQ, MIN_Q, niceStep, path, sgn, SR } from "./util";

  const s = $derived(app.settings);
  let picked = $state("fixed");
  const set = $derived(picked === "fixed" || s.groups.some((g) => g.id === picked) ? picked : "fixed");
  const bands = $derived(filtersOf(set));

  // ----- curves -----
  let iem = $state<CurveData | null>(null);
  let target = $state<CurveData | null>(null);
  let message = $state("");
  $effect(() => {
    const a = app.settings.gear.iemCurveId, b = app.settings.gear.targetCurveId;
    let live = true;
    Promise.all([loadCurve(a), loadCurve(b)])
      .then(([i, t]) => { if (live) { iem = i; target = t; } })
      .catch((e) => { if (live) message = `Could not load curves: ${(e as Error).message}`; });
    return () => { live = false; };
  });
  let normDb = $state(60);
  let normHz = $state(500);
  let show = $state({ iem: true, eq: true, target: true });

  const freqs = logFreqs(300, MIN_FREQ, MAX_FREQ);
  // The set being edited is drawn at its stored gains; the other volume groups as applied at the level now.
  const drawn = $derived([
    ...(set === "fixed" ? s.fixedFilters : app.live.fixed),
    ...s.groups.flatMap((g, i) => (g.id === set ? g.filters : (app.live.groups[i]?.filters ?? []))),
  ]);
  const eq = $derived(combinedResponseDb(drawn, freqs, SR));
  const offset = $derived(iem ? normDb - interpolateCurve(iem.points, [normHz])[0]! : 0);
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : freqs.map(() => normDb));
  const eqY = $derived(iemY.map((v, i) => v + eq[i]!));
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const lines = $derived([
    { key: "iem" as const, name: "IEM", ys: iemY, color: "var(--warn)", dash: "" },
    { key: "eq" as const, name: "IEM (equalized)", ys: eqY, color: "var(--toggled)", dash: "" },
    ...(tgtY ? [{ key: "target" as const, name: "Target", ys: tgtY, color: "var(--text-off)", dash: "6 4" }] : []),
  ]);

  const X0 = 52, T = 12, XAXIS = 28;
  let W = $state(700), H = $state(300);
  const PW = $derived(Math.max(100, W - X0 - 16));
  const PH = $derived(Math.max(60, H - T - XAXIS));
  const xs = $derived(freqs.map((f) => logX(f, X0, PW)));
  const yr = $derived.by(() => {
    const all = lines.filter((l) => show[l.key]).flatMap((l) => l.ys).filter(Number.isFinite);
    const lo = all.length ? Math.min(...all) : normDb - 5, hi = all.length ? Math.max(...all) : normDb + 5;
    const step = niceStep(Math.max(10, hi - lo), 4);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const ticks = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const hz = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(1)}kHz` : `${Math.round(f)}Hz`);
  const MINOR = [30, 40, 60, 70, 80, 90, 300, 400, 600, 700, 800, 900, 3000, 4000, 6000, 7000, 8000, 9000];
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    hover = t >= 0 && t <= 1 ? Math.round(t * (freqs.length - 1)) : null;
  }

  // ----- curve lists -----
  let kind = $state<"iem" | "target">("iem");
  let query = $state("");
  const curveList = $derived(app.curves.filter((c) => c.kind === kind && c.name.toLowerCase().includes(query.trim().toLowerCase())));
  const chosen = $derived(kind === "iem" ? s.gear.iemCurveId : s.gear.targetCurveId);
  const choose = (id: string) => { if (kind === "iem") s.gear.iemCurveId = id; else s.gear.targetCurveId = id; };

  // ----- bands -----
  const region = (f: number) =>
    f < 60 ? "Sub bass" : f < 250 ? "Mid bass" : f < 500 ? "Lower mids" : f < 2000 ? "Upper mids" : f < 4000 ? "Presence" : f < 10000 ? "Treble" : "Air";
  const REGIONS = ["Sub bass", "Mid bass", "Lower mids", "Upper mids", "Presence", "Treble", "Air"];
  let strip: HTMLDivElement;
  function jump(name: string) {
    const i = bands.findIndex((f) => region(f.freq) === name);
    strip.querySelectorAll(".band")[i]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
  }
  const edit = (i: number, fn: (f: Filter) => void) => change(set, (l) => { if (l[i]) fn(l[i]!); });
  const setGain = (i: number, v: number) => edit(i, (f) => (f.gainDb = clamp(Math.round(v * 10) / 10, -MAX_GAIN, MAX_GAIN)));
  const setFreq = (i: number, v: number) => edit(i, (f) => (f.freq = clamp(v, MIN_FREQ, MAX_FREQ)));
  const setQ = (i: number, v: number) => edit(i, (f) => (f.q = clamp(Math.round(v * 100) / 100, MIN_Q, MAX_Q)));
  const toggle = (i: number) => edit(i, (f) => { if (f.enabled === false) delete f.enabled; else f.enabled = false; });
  const addBand = () => change(set, (l) => { if (l.length < MAX_FILTERS) l.push({ freq: 1000, q: 1, gainDb: 0 }); });
  const removeBand = (i: number) => change(set, (l) => l.splice(i, 1));

  // ----- undo / redo -----
  const snapshot = () => JSON.stringify({ preset: s.preset, groups: s.groups, fixedFilters: s.fixedFilters, preampDb: s.preampDb });
  let depth = $state({ undo: Math.max(0, history.length - 1), redo: undone.length });
  const sync = () => (depth = { undo: Math.max(0, history.length - 1), redo: undone.length });
  function record(now: string) {
    if (history.at(-1) === now) return;
    history.push(now);
    if (history.length > 50) history.shift();
    undone.length = 0;
    sync();
  }
  untrack(() => record(snapshot()));
  // Recorded after a short pause, so one drag is one step.
  $effect(() => {
    const now = snapshot();
    const timer = setTimeout(() => record(now), 400);
    return () => clearTimeout(timer);
  });
  function apply(json: string) {
    const v = JSON.parse(json);
    s.preset = v.preset; s.groups = v.groups; s.fixedFilters = v.fixedFilters; s.preampDb = v.preampDb;
    sync();
  }
  function undo() {
    record(snapshot());
    if (history.length < 2) return;
    undone.push(history.pop()!);
    apply(history.at(-1)!);
  }
  function redo() {
    const next = undone.pop();
    if (!next) return;
    history.push(next);
    apply(next);
  }

  // ----- stash, reset, files -----
  const STASH = "sev-peq-stash";
  let stashed = $state(localStorage.getItem(STASH) !== null);
  function stash() { localStorage.setItem(STASH, snapshot()); stashed = true; message = "Stashed. Restore brings this EQ back."; }
  function restore() { const j = localStorage.getItem(STASH); if (j) { record(snapshot()); apply(j); message = "Restored the stashed EQ."; } }
  const setName = $derived(set === "fixed" ? "Fixed" : (s.groups.find((g) => g.id === set)?.name ?? set));
  function reset() {
    const id = set;
    nav.confirm = {
      title: "Reset bands", message: `Reset the ${setName} bands to their defaults?`, label: "Reset",
      run: () => {
        const preset = PRESETS["airpods-pro-3"].groups.find((g) => g.id === id);
        change(id, (l) => {
          if (id === "fixed") l.splice(0, l.length, ...structuredClone(DEFAULT_FIXED));
          else if (preset) l.splice(0, l.length, ...structuredClone(preset.filters));
          else for (const f of l) f.gainDb = 0;
        });
      },
    };
  }
  function save() {
    const url = URL.createObjectURL(new Blob([formatPeq(bands, s.preampDb)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${setName} EQ.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function takeFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    return file ? { name: file.name, text: await file.text() } : null;
  }
  async function importEq(e: Event) {
    const file = await takeFile(e);
    if (!file) return;
    const r = parsePeq(file.text, MAX_FILTERS);
    if (!r.filters.length) { message = "No peaking filters found in that file."; return; }
    record(snapshot());
    change(set, (l) => l.splice(0, l.length, ...r.filters));
    if (r.preampDb !== null) s.preampDb = clamp(r.preampDb, -20, 20);
    message = `Imported ${r.filters.length} bands into ${setName}${r.skipped ? `; skipped ${r.skipped} that are not peaking filters` : ""}.`;
  }
  async function importCurve(e: Event, kind: "iem" | "target") {
    const file = await takeFile(e);
    if (!file) return;
    try {
      const c = await api.importCurve(file.name.replace(/\.[^.]+$/, ""), kind, file.text);
      if (kind === "iem") s.gear.iemCurveId = c.id; else s.gear.targetCurveId = c.id;
      message = `Imported "${c.name}".`;
    } catch (err) { message = `Import failed: ${(err as Error).message}`; }
  }
  let eqFile: HTMLInputElement, curveFile: HTMLInputElement;
</script>

{#snippet stepper(label: string, value: number, min: number, max: number, step: number, decimals: number, down: () => void, up: () => void, onchange: (v: number) => void, boxed: boolean)}
  <div class="stepper" class:boxed role="group" aria-label={label}>
    <button aria-label={`Lower ${label}`} onclick={down}>&minus;</button>
    <NumInput {value} {min} {max} {step} {decimals} {onchange} width="100%" title={label} />
    <button aria-label={`Raise ${label}`} onclick={up}>+</button>
  </div>
{/snippet}

<div class="peq">
  <aside>
    <div class="panel pick">
      <label class="search"><Icon name="search" size={16} /><input bind:value={query} placeholder="Searching..." aria-label="Search curves" /></label>
      <Seg label="Curve list" value={kind} options={[{ id: "iem", label: "Original FR" }, { id: "target", label: "Target FR" }]} onpick={(v) => (kind = v)} />
      <div class="curves">
        {#each curveList as c (c.id)}
          <button class="curve" class:on={c.id === chosen} aria-pressed={c.id === chosen} onclick={() => choose(c.id)}>
            <span class="ellipsis">{c.name}</span>{#if c.id === chosen}<Icon name="check" size={14} />{/if}
          </button>
        {:else}<p class="muted small">Nothing matches.</p>{/each}
      </div>
      <button class="btn" onclick={() => curveFile.click()}>Upload {kind === "iem" ? "Original" : "Target"} FR</button>
    </div>
    <div class="panel frlines">
      <h3>FR Lines</h3>
      {#each lines as l (l.key)}
        <div class="fr" class:off={!show[l.key]}>
          <i style:background={l.color}></i><span class="ellipsis">{l.name}</span>
          {#if l.key === "eq"}<button class="ic" aria-label="Export the bands" onclick={save}><Icon name="folder-search" size={14} /></button>{/if}
          <button class="ic" aria-label={`${show[l.key] ? "Hide" : "Show"} ${l.name}`} aria-pressed={show[l.key]} onclick={() => (show[l.key] = !show[l.key])}><Icon name={show[l.key] ? "eye" : "eye-off"} size={14} /></button>
        </div>
      {/each}
    </div>
  </aside>

  <div class="panel work">
    <div class="top">
      <span>Normalize</span>
      <NumInput value={normDb} min={0} max={130} step={1} decimals={0} width="4em" onchange={(v) => (normDb = v)} title="Level in dB" /><span class="muted">dB</span>
      <NumInput value={normHz} min={MIN_FREQ} max={MAX_FREQ} step={50} decimals={0} width="5em" onchange={(v) => (normHz = v)} title="Frequency in Hz" /><span class="muted">Hz</span>
      <button class="ic" aria-label="Reset normalize" onclick={() => { normDb = 60; normHz = 500; }}><Icon name="refresh" size={14} /></button>
      <span class="sep"></span>
      <span title="Turned down automatically so the boosts cannot clip">Pre Gain</span>
      <span class="ro">{fmt(app.live.clipCutDb, 1)}</span><span class="muted">dB</span>
      <span class="grow"></span>
      <button class="ic" aria-label="Undo" disabled={!depth.undo} onclick={undo}><Icon name="arrow-back-up" size={18} /></button>
      <button class="ic" aria-label="Redo" disabled={!depth.redo} onclick={redo}><Icon name="arrow-forward-up" size={18} /></button>
    </div>

    <div class="plot" bind:clientWidth={W} bind:clientHeight={H}>
      <svg width={W} height={H} role="img" aria-label="Frequency response" onpointermove={move} onpointerleave={() => (hover = null)}>
        {#each ticks as v}
          <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid dash" />
          <text x={X0 - 8} y={y(v) + 4} text-anchor="end">+{+v.toFixed(1)}dB</text>
        {/each}
        {#each MINOR as f}<line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={T + PH} class="grid dash minor" />{/each}
        {#each [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] as f}
          <line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={T + PH} class="grid" />
          <text x={logX(f, X0, PW)} y={T + PH + 20} text-anchor="middle">{hz(f)}</text>
        {/each}
        {#each lines as l (l.key)}
          {#if show[l.key]}<path d={path(xs, l.ys.map(y))} class="line" stroke={l.color} stroke-dasharray={l.dash} />{/if}
        {/each}
        {#if hover !== null}
          <line x1={xs[hover]} x2={xs[hover]} y1={T} y2={T + PH} class="cross" />
          {#each lines as l (l.key)}{#if show[l.key]}<circle cx={xs[hover]} cy={y(l.ys[hover]!)} r="4" fill={l.color} />{/if}{/each}
        {/if}
      </svg>
      <div class="elev legend">
        {#each lines as l (l.key)}{#if show[l.key]}<span><i style:background={l.color}></i>{l.name}</span>{/if}{/each}
      </div>
      {#if hover !== null}
        <div class="elev tipcard" style:left="{xs[hover]! > W / 2 ? xs[hover]! - 200 : xs[hover]! + 12}px">
          <b>{hz(freqs[hover]!)}</b>
          {#each lines as l (l.key)}{#if show[l.key]}<span><i style:background={l.color}></i>{l.name}<em>{fmt(l.ys[hover]!, 1)} dB</em></span>{/if}{/each}
        </div>
      {/if}
    </div>

    <div class="regions">
      {#each REGIONS as r}<button class:has={bands.some((f) => region(f.freq) === r)} onclick={() => jump(r)}>{r}</button>{/each}
      <select class="input" aria-label="Bands to edit" value={set} onchange={(e) => (picked = e.currentTarget.value)}>
        <option value="fixed">Fixed</option>
        {#each s.groups as g}<option value={g.id}>{g.name} (full boost)</option>{/each}
      </select>
    </div>

    <div class="editor">
      <div class="labels"><span class="lf">Filter</span><span class="lg">Gain</span><span class="ln">Frequency</span><span class="ln">Q</span></div>
      <div class="bands" bind:this={strip}>
        {#each bands as f, i (i)}
          <div class="band" class:off={f.enabled === false}>
            <div class="type">
              <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M1 12C6 12 6 2 9 2s3 10 8 10" fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
              <span class="grow">Peaking</span>
              <button class="ic" aria-label={`Remove band ${i + 1}`} onclick={() => removeBand(i)}><Icon name="x" size={12} /></button>
            </div>
            <div class="gain">
              <button class="switch" class:on={f.enabled !== false} role="switch" aria-checked={f.enabled !== false} aria-label={`Band ${i + 1} on`} onclick={() => toggle(i)}></button>
              <input class="vert" type="range" min={-MAX_GAIN} max={MAX_GAIN} step="0.1" value={f.gainDb} style:--part={(f.gainDb + MAX_GAIN) / (2 * MAX_GAIN)} aria-label={`Band ${i + 1} gain`} oninput={(e) => setGain(i, +e.currentTarget.value)} />
              {@render stepper(`band ${i + 1} gain in dB`, f.gainDb, -MAX_GAIN, MAX_GAIN, 0.5, 1, () => setGain(i, f.gainDb - 0.5), () => setGain(i, f.gainDb + 0.5), (v) => setGain(i, v), false)}
            </div>
            {@render stepper(`band ${i + 1} frequency`, f.freq, MIN_FREQ, MAX_FREQ, 10, 0, () => setFreq(i, f.freq / 2 ** (1 / 12)), () => setFreq(i, f.freq * 2 ** (1 / 12)), (v) => setFreq(i, v), true)}
            {@render stepper(`band ${i + 1} Q`, f.q, MIN_Q, MAX_Q, 0.1, 2, () => setQ(i, f.q - 0.1), () => setQ(i, f.q + 0.1), (v) => setQ(i, v), true)}
          </div>
        {/each}
        <button class="add" disabled={bands.length >= MAX_FILTERS} onclick={addBand}><Icon name="circle-plus" size={16} />Add band</button>
      </div>

      <div class="side">
        <span>Global Gain</span>
        <input class="vert" type="range" min="-20" max="20" step="0.5" value={s.preampDb} style:--part={(s.preampDb + 20) / 40} aria-label="Global gain" title={s.replayGainMode === "off" ? "Needs ReplayGain switched on" : "Added to the ReplayGain of every song"} disabled={s.replayGainMode === "off"} oninput={(e) => (s.preampDb = +e.currentTarget.value)} />
        <span class="muted">{sgn(s.preampDb)} dB</span>
        <span>Enable</span>
        <button class="switch" class:on={s.eqEnabled} role="switch" aria-checked={s.eqEnabled} aria-label="Equalizer on" onclick={() => (s.eqEnabled = !s.eqEnabled)}></button>
      </div>

      <div class="actions">
        <button class="btn" onclick={reset}>Reset</button>
        <button class="btn" onclick={stash}>Stash EQ</button>
        <button class="btn" disabled={!stashed} onclick={restore}>Restore</button>
        <button class="btn" onclick={() => eqFile.click()}>Import</button>
        <button class="btn primary" onclick={save}>Export</button>
      </div>
    </div>
    {#if message}<p class="status muted small" role="status">{message}</p>{/if}
  </div>
</div>

<input bind:this={eqFile} hidden type="file" accept=".txt,text/plain" onchange={importEq} />
<input bind:this={curveFile} hidden type="file" accept=".csv,.txt,text/*" onchange={(e) => importCurve(e, kind)} />

<style>
  .peq { flex: 1; min-height: 0; display: flex; gap: 6px; }
  aside { flex: none; width: 250px; min-height: 0; display: flex; flex-direction: column; gap: 6px; }
  .pick { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 10px; }
  .search { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--elev-border); border-radius: 8px; color: var(--text2); background: var(--bg2); }
  .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--text); font: inherit; font-size: 14px; }
  .curves { flex: 1; min-height: 40px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
  .curve { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; font-size: 14px; border: 1px solid var(--elev-border); border-radius: 8px; text-align: left; }
  .curve:hover { background: var(--nav-hover); }
  .curve.on { background: var(--row-sel); border-color: var(--primary); }
  .frlines { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 10px; }
  h3 { margin: 0 0 4px 4px; font-size: 14px; }
  .fr { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px; border: 1px solid var(--elev-border); border-radius: 999px; font-size: 13px; font-weight: 600; }
  .fr i { flex: none; width: 24px; height: 24px; border-radius: 50%; }
  .fr span { flex: 1; min-width: 0; }
  .fr.off { color: var(--text-off); }

  .work { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-y: auto; }
  .top { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 14px; font-size: 14px; border-bottom: 1px solid var(--border); }
  .sep { width: 1px; height: 20px; margin: 0 8px; background: var(--inner-border); }
  .grow { flex: 1; }
  .ro { min-width: 4em; padding: 6px 8px; border-radius: 6px; background: var(--bg2); color: var(--text2); text-align: right; }
  .small { font-size: 12px; }
  .ic { display: inline-flex; align-items: center; justify-content: center; flex: none; padding: 4px; border-radius: 4px; color: var(--text2); }
  .ic:hover { background: var(--nav-hover); color: var(--text); }
  .ic:disabled { opacity: .35; pointer-events: none; }

  .plot { position: relative; flex: 1 0 200px; min-width: 0; overflow: hidden; }
  .plot svg { position: absolute; inset: 0; display: block; }
  .grid { stroke: var(--eq-grid); }
  .dash { stroke-dasharray: 5 5; }
  .minor { opacity: .6; }
  text { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .tipcard span, .legend span { display: flex; align-items: center; gap: 6px; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  .legend { position: absolute; left: 64px; bottom: 36px; display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; font-size: 12px; border-radius: 8px; pointer-events: none; }
  .legend i, .tipcard i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }

  .regions { flex: none; display: flex; align-items: center; gap: 4px; padding: 6px 10px; border-block: 1px solid var(--border); }
  .regions button { flex: 1; min-width: 0; padding: 4px 2px; font-size: 13px; white-space: nowrap; overflow: hidden; border-radius: 4px; color: var(--text-off); }
  .regions button:hover { background: var(--nav-hover); }
  .regions button.has { color: var(--text); }
  .regions select { flex: none; max-width: 170px; margin-left: 8px; }

  .editor { flex: none; display: flex; gap: 12px; padding: 12px; }
  .labels { flex: none; width: 76px; display: flex; flex-direction: column; gap: 10px; font-size: 14px; color: var(--text2); }
  .lf { display: flex; align-items: center; height: 36px; }
  .lg { display: flex; align-items: center; height: 172px; }
  .ln { display: flex; align-items: center; height: 36px; }
  .bands { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 24px; overflow-x: auto; padding-bottom: 8px; }
  .band { flex: none; width: 180px; display: flex; flex-direction: column; gap: 10px; }
  .type { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 6px 0 12px; font-size: 14px; border: 1px solid var(--elev-border); border-radius: 8px; background: var(--bg2); }
  .gain { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: space-between; height: 172px; }
  .gain .switch { position: absolute; top: 2px; right: 0; }
  .gain .stepper { width: 130px; }
  .band.off .vert, .band.off .stepper { opacity: .45; }

  .vert { appearance: none; writing-mode: vertical-lr; direction: rtl; width: 20px; height: 136px; margin: 0; background: none; cursor: pointer; }
  .vert::-webkit-slider-runnable-track { width: 6px; border-radius: 3px; background: linear-gradient(to top, var(--primary) calc(var(--part) * 100%), var(--track) 0); }
  .vert::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-left: -6px; border: 2px solid var(--primary); border-radius: 6px; background: var(--text); }
  .vert:disabled { opacity: .45; cursor: default; }

  .stepper { display: flex; align-items: center; height: 28px; }
  .stepper.boxed { height: 36px; border: 1px solid var(--elev-border); border-radius: 8px; background: var(--bg2); }
  .stepper button { flex: none; width: 32px; height: 100%; border-radius: 8px; font-size: 16px; color: var(--text2); }
  .stepper button:hover { background: var(--secondary-hover); color: var(--text); }
  .stepper :global(.input) { min-width: 0; padding-inline: 2px; text-align: center; background: none; }

  .switch { position: relative; flex: none; width: 34px; height: 18px; border-radius: 9px; background: var(--secondary-hover); }
  .switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--text); }
  .switch.on { background: var(--primary); }
  .switch.on::after { left: 18px; }
  .add { flex: none; align-self: stretch; width: 90px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 13px; color: var(--text2); border: 1px dashed var(--inner-border); border-radius: 8px; }
  .add:hover { background: var(--nav-hover); color: var(--text); }
  .add:disabled { opacity: .5; pointer-events: none; }
  .side { flex: none; width: 90px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; font-size: 13px; white-space: nowrap; }
  .actions { flex: none; width: 110px; display: flex; flex-direction: column; justify-content: center; gap: 8px; }
  .status { flex: none; margin: 0; padding: 0 14px 10px; }
  @media (max-width: 1000px) { aside { width: 190px; } .labels { display: none; } .actions { width: 84px; } }
</style>
