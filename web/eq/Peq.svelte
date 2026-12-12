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

  const H = 250, X0 = 46, T = 10, PH = 214;
  let W = $state(700);
  const PW = $derived(Math.max(100, W - X0 - 14));
  const xs = $derived(freqs.map((f) => logX(f, X0, PW)));
  const yr = $derived.by(() => {
    const all = lines.filter((l) => show[l.key]).flatMap((l) => l.ys).filter(Number.isFinite);
    const lo = all.length ? Math.min(...all) : normDb - 5, hi = all.length ? Math.max(...all) : normDb + 5;
    const step = niceStep(Math.max(10, hi - lo), 4);
    return { lo: Math.floor((lo - 1) / step) * step, hi: Math.ceil((hi + 1) / step) * step, step };
  });
  const y = (v: number) => T + PH - ((v - yr.lo) / (yr.hi - yr.lo)) * PH;
  const ticks = $derived.by(() => { const a: number[] = []; for (let v = yr.lo; v <= yr.hi + 1e-6; v += yr.step) a.push(v); return a; });
  const hz = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(1)}k` : String(Math.round(f)));
  let hover = $state<number | null>(null);
  function move(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - X0) / PW;
    hover = t >= 0 && t <= 1 ? Math.round(t * (freqs.length - 1)) : null;
  }

  // ----- bands -----
  const region = (f: number) =>
    f < 60 ? "Sub bass" : f < 250 ? "Mid bass" : f < 500 ? "Lower mids" : f < 2000 ? "Upper mids" : f < 4000 ? "Presence" : f < 10000 ? "Treble" : "Air";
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
  let eqFile: HTMLInputElement, iemFile: HTMLInputElement, targetFile: HTMLInputElement;
</script>

{#snippet stepper(label: string, value: number, min: number, max: number, step: number, decimals: number, down: () => void, up: () => void, onchange: (v: number) => void)}
  <div class="stepper" role="group" aria-label={label}>
    <button aria-label={`Lower ${label}`} onclick={down}>&minus;</button>
    <NumInput {value} {min} {max} {step} {decimals} {onchange} width="100%" title={label} />
    <button aria-label={`Raise ${label}`} onclick={up}>+</button>
  </div>
{/snippet}

<div class="bar">
  <span>Normalize</span>
  <NumInput value={normDb} min={0} max={130} step={1} decimals={0} width="4em" onchange={(v) => (normDb = v)} title="Level in dB" /><span class="muted">dB at</span>
  <NumInput value={normHz} min={MIN_FREQ} max={MAX_FREQ} step={50} decimals={0} width="5em" onchange={(v) => (normHz = v)} title="Frequency in Hz" /><span class="muted">Hz</span>
  <span class="sep"></span>
  <span class="muted">Clip cut {sgn(app.live.clipCutDb)} dB</span>
  <span class="grow"></span>
  <button class="btn sm" disabled={!depth.undo} onclick={undo}>Undo</button>
  <button class="btn sm" disabled={!depth.redo} onclick={redo}>Redo</button>
</div>

<div class="bar">
  <label>IEM <select class="input" value={s.gear.iemCurveId} onchange={(e) => (s.gear.iemCurveId = e.currentTarget.value)}>
    {#each app.curves.filter((c) => c.kind === "iem") as c}<option value={c.id}>{c.name}</option>{/each}
  </select></label>
  <button class="btn sm" onclick={() => iemFile.click()}>Upload</button>
  <label>Target <select class="input" value={s.gear.targetCurveId} onchange={(e) => (s.gear.targetCurveId = e.currentTarget.value)}>
    {#each app.curves.filter((c) => c.kind === "target") as c}<option value={c.id}>{c.name}</option>{/each}
  </select></label>
  <button class="btn sm" onclick={() => targetFile.click()}>Upload</button>
</div>

<div class="plot" bind:clientWidth={W}>
  <svg width={W} height={H} role="img" aria-label="Frequency response" onpointermove={move} onpointerleave={() => (hover = null)}>
    {#each ticks as v}
      <line x1={X0} x2={X0 + PW} y1={y(v)} y2={y(v)} class="grid" />
      <text x={X0 - 6} y={y(v) + 4} text-anchor="end">{+v.toFixed(1)}</text>
    {/each}
    {#each [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] as f}
      <line x1={logX(f, X0, PW)} x2={logX(f, X0, PW)} y1={T} y2={T + PH} class="grid" />
      <text x={logX(f, X0, PW)} y={T + PH + 18} text-anchor="middle">{hz(f)}</text>
    {/each}
    {#each lines as l (l.key)}
      {#if show[l.key]}<path d={path(xs, l.ys.map(y))} class="line" stroke={l.color} stroke-dasharray={l.dash} />{/if}
    {/each}
    {#if hover !== null}
      <line x1={xs[hover]} x2={xs[hover]} y1={T} y2={T + PH} class="cross" />
      {#each lines as l (l.key)}{#if show[l.key]}<circle cx={xs[hover]} cy={y(l.ys[hover]!)} r="4" fill={l.color} />{/if}{/each}
    {/if}
  </svg>
  {#if hover !== null}
    <div class="elev tipcard" style:left="{xs[hover]! > W / 2 ? xs[hover]! - 200 : xs[hover]! + 12}px">
      <b>{hz(freqs[hover]!)} Hz</b>
      {#each lines as l (l.key)}{#if show[l.key]}<span><i style:background={l.color}></i>{l.name}<em>{fmt(l.ys[hover]!, 1)} dB</em></span>{/if}{/each}
    </div>
  {/if}
</div>
<div class="legend">
  {#each lines as l (l.key)}
    <button class:off={!show[l.key]} aria-pressed={show[l.key]} onclick={() => (show[l.key] = !show[l.key])}><i style:background={l.color}></i>{l.name}</button>
  {/each}
</div>

<div class="bar">
  <Seg label="Bands to edit" value={set} options={[{ id: "fixed", label: "Fixed", color: FIXED }, ...s.groups.map((g, i) => ({ id: g.id, label: g.name, color: groupColor(i) }))]} onpick={(v) => (picked = v)} />
  <span class="muted small">{set === "fixed" ? "Always applied." : "Gains are at full boost; less is applied at louder levels."}</span>
</div>

<div class="editor">
  <div class="bands">
    {#each bands as f, i (i)}
      <div class="band" class:off={f.enabled === false}>
        <div class="head"><span class="ellipsis">{region(f.freq)}</span><button class="x" aria-label={`Remove band ${i + 1}`} onclick={() => removeBand(i)}>&times;</button></div>
        <div class="type"><span class="muted">Peaking</span>
          <button class="switch" class:on={f.enabled !== false} role="switch" aria-checked={f.enabled !== false} aria-label={`Band ${i + 1} on`} onclick={() => toggle(i)}></button>
        </div>
        <input class="vert" type="range" min={-MAX_GAIN} max={MAX_GAIN} step="0.1" value={f.gainDb} aria-label={`Band ${i + 1} gain`} oninput={(e) => setGain(i, +e.currentTarget.value)} />
        {@render stepper(`band ${i + 1} gain in dB`, f.gainDb, -MAX_GAIN, MAX_GAIN, 0.5, 1, () => setGain(i, f.gainDb - 0.5), () => setGain(i, f.gainDb + 0.5), (v) => setGain(i, v))}
        <small>Frequency (Hz)</small>
        {@render stepper(`band ${i + 1} frequency`, f.freq, MIN_FREQ, MAX_FREQ, 10, 0, () => setFreq(i, f.freq / 2 ** (1 / 12)), () => setFreq(i, f.freq * 2 ** (1 / 12)), (v) => setFreq(i, v))}
        <small>Q</small>
        {@render stepper(`band ${i + 1} Q`, f.q, MIN_Q, MAX_Q, 0.1, 2, () => setQ(i, f.q - 0.1), () => setQ(i, f.q + 0.1), (v) => setQ(i, v))}
      </div>
    {/each}
    <button class="add" disabled={bands.length >= MAX_FILTERS} onclick={addBand}><Icon name="circle-plus" size={16} />Add band</button>
  </div>

  <div class="side">
    <span>Preamp</span>
    <input class="vert" type="range" min="-20" max="20" step="0.5" value={s.preampDb} aria-label="Preamp" disabled={s.replayGainMode === "off"} oninput={(e) => (s.preampDb = +e.currentTarget.value)} />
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
{#if message}<p class="muted small" role="status">{message}</p>{/if}

<input bind:this={eqFile} hidden type="file" accept=".txt,text/plain" onchange={importEq} />
<input bind:this={iemFile} hidden type="file" accept=".csv,.txt,text/*" onchange={(e) => importCurve(e, "iem")} />
<input bind:this={targetFile} hidden type="file" accept=".csv,.txt,text/*" onchange={(e) => importCurve(e, "target")} />

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; font-size: 14px; }
  .bar label { display: flex; align-items: center; gap: 8px; }
  .bar select { max-width: 190px; }
  .sep { width: 1px; height: 20px; margin: 0 4px; background: var(--inner-border); }
  .grow { flex: 1; }
  .small { font-size: 12px; }
  .plot { position: relative; border-radius: 6px; background: var(--bg2); overflow: hidden; }
  svg { display: block; }
  .grid { stroke: var(--eq-grid); }
  text { fill: var(--text2); font-size: 12px; }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .cross { stroke: var(--eq-off); stroke-dasharray: 4 4; }
  .tipcard { position: absolute; top: 14px; width: 188px; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; font-size: 12px; border-radius: 6px; pointer-events: none; }
  .tipcard span { display: flex; align-items: center; gap: 6px; }
  .tipcard em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
  i { display: inline-block; width: 4px; height: 12px; border-radius: 2px; }
  .legend { display: flex; gap: 6px; margin: 8px 0 12px; }
  .legend button { display: flex; align-items: center; gap: 6px; padding: 3px 8px; font-size: 12px; border: 1px solid var(--border); border-radius: 6px; }
  .legend button:hover { background: var(--nav-hover); }
  .legend .off { color: var(--text-off); text-decoration: line-through; }

  .editor { display: flex; gap: 10px; align-items: stretch; }
  .bands { flex: 1; min-width: 0; display: flex; gap: 8px; overflow-x: auto; padding-bottom: 6px; }
  .band { flex: none; width: 132px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .band.off .vert, .band.off .stepper { opacity: .45; }
  .head, .type { display: flex; align-items: center; justify-content: space-between; width: 100%; font-size: 13px; }
  .head { font-weight: 600; }
  .x { padding: 0 4px; font-size: 16px; color: var(--text2); border-radius: 4px; }
  .x:hover { background: var(--nav-hover); color: var(--text); }
  small { font-size: 12px; color: var(--text2); }
  .vert { writing-mode: vertical-lr; direction: rtl; width: 26px; height: 130px; margin: 0; accent-color: var(--primary); cursor: pointer; }
  .stepper { display: flex; align-items: center; width: 100%; border-radius: 6px; background: var(--bg3); }
  .stepper button { flex: none; width: 24px; height: 26px; border-radius: 6px; color: var(--text2); }
  .stepper button:hover { background: var(--secondary-hover); color: var(--text); }
  .stepper :global(.input) { min-width: 0; padding-inline: 2px; text-align: center; font-size: 13px; }
  .switch { position: relative; flex: none; width: 30px; height: 16px; border-radius: 8px; background: var(--secondary-hover); }
  .switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--text); }
  .switch.on { background: var(--primary); }
  .switch.on::after { left: 16px; }
  .add { flex: none; width: 90px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 13px; color: var(--text2); border: 1px dashed var(--inner-border); border-radius: 6px; }
  .add:hover { background: var(--nav-hover); color: var(--text); }
  .add:disabled { opacity: .5; pointer-events: none; }
  .side { flex: none; width: 62px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; font-size: 13px; }
  .actions { flex: none; display: flex; flex-direction: column; justify-content: center; gap: 8px; }
</style>
