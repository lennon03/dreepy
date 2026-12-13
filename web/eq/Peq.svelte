<script lang="ts" module>
  // Kept outside the component, so undo history survives switching tabs.
  const history: string[] = [];
  const undone: string[] = [];
  let historyOf = ""; // the profile the history belongs to
</script>

<script lang="ts">
  // Edits the profile's fixed filters, laid out like a hardware PEQ editor. Volume groups are edited under Preview.
  import { untrack } from "svelte";
  import { BUILTIN_ID } from "../../shared/defaults";
  import { combinedResponseDb, gearName, interpolateCurve, logFreqs, targetShift } from "../../shared/math";
  import { formatPeq, parsePeq } from "../../shared/peqtext";
  import type { CurveData, Filter, FilterType as FType } from "../../shared/types";
  import { app } from "../core";
  import { tip } from "../player/ui/tip.svelte";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Scroll from "../player/ui/Scroll.svelte";
  import FreqGraph from "./FreqGraph.svelte";
  import NumInput from "./NumInput.svelte";
  import EqProfileBar from "./EqProfileBar.svelte";
  import FilterType from "./FilterType.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import RemoveBand from "./RemoveBand.svelte";
  import { variant } from "../dev/variants.svelte";
  import { removeFilter } from "./remove";
  import { change, clamp, filtersOf, fmt, loadCurve, MAX_FILTERS, MAX_FREQ, MAX_GAIN, MAX_Q, MIN_FREQ, MIN_Q, normOffset, NORM_DB, SR } from "./util";

  const s = $derived(app.settings);
  const bands = $derived(filtersOf("fixed"));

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
  const freqs = logFreqs(300, MIN_FREQ, MAX_FREQ);
  // The fixed filters are drawn at their stored gains; the volume groups as applied at the level now.
  const drawn = $derived([...s.fixedFilters, ...app.live.groups.flatMap((g) => g.filters)]);
  const eq = $derived(combinedResponseDb(drawn, freqs, SR));
  const offset = $derived(normOffset(iem));
  const iemY = $derived(iem ? interpolateCurve(iem.points, freqs).map((v) => v + offset) : freqs.map(() => NORM_DB));
  const eqY = $derived(iemY.map((v, i) => v + eq[i]!));
  const tgtY = $derived(iem && target ? interpolateCurve(target.points, freqs).map((v) => v + targetShift(iem!.points, target!.points) + offset) : null);
  const nm = $derived(gearName(app.settings.gear.kind));
  const lines = $derived([
    { key: "iem", name: nm, ys: iemY, color: "var(--warn)", dash: "" },
    { key: "eq", name: `${nm} (equalized)`, ys: eqY, color: "var(--toggled)", dash: "" },
    ...(tgtY ? [{ key: "target", name: "Target", ys: tgtY, color: "var(--text-off)", dash: "6 4" }] : []),
  ]);

  // ----- bands -----
  const edit = (i: number, fn: (f: Filter) => void) => change("fixed", (l) => { if (l[i]) fn(l[i]!); });
  const setGain = (i: number, v: number) => edit(i, (f) => (f.gainDb = clamp(Math.round(v * 10) / 10, -MAX_GAIN, MAX_GAIN)));
  const setFreq = (i: number, v: number) => edit(i, (f) => (f.freq = clamp(v, MIN_FREQ, MAX_FREQ)));
  const setQ = (i: number, v: number) => edit(i, (f) => (f.q = clamp(Math.round(v * 100) / 100, MIN_Q, MAX_Q)));
  const toggle = (i: number) => edit(i, (f) => { if (f.enabled === false) delete f.enabled; else f.enabled = false; });
  const setType = (i: number, v: string) => edit(i, (f) => { if (v === "pk") delete f.type; else f.type = v as FType; });
  const addBand = () => change("fixed", (l) => { if (l.length < MAX_FILTERS) l.push({ freq: 1000, q: 1, gainDb: 0 }); });
  const removeBand = (i: number) => removeFilter("fixed", i); // G1: undo toast or confirm

  // ----- undo / redo -----
  const snapshot = () => JSON.stringify({ groups: s.groups, fixedFilters: s.fixedFilters, preampDb: s.preampDb });
  let depth = $state({ undo: Math.max(0, history.length - 1), redo: undone.length });
  const sync = () => (depth = { undo: Math.max(0, history.length - 1), redo: undone.length });
  function record(now: string) {
    if (history.at(-1) === now) return;
    history.push(now);
    if (history.length > 50) history.shift();
    undone.length = 0;
    sync();
  }
  // another profile starts its own history
  $effect(() => {
    const id = s.profileId;
    untrack(() => {
      // forking the built-in profile keeps the history, so the first edit can be undone
      if (id !== historyOf) { if (!(historyOf === BUILTIN_ID && id === app.forked)) { history.length = 0; undone.length = 0; } historyOf = id; }
      record(snapshot());
      sync();
    });
  });
  // Recorded after a short pause, so one drag is one step.
  $effect(() => {
    const now = snapshot();
    const timer = setTimeout(() => record(now), 400);
    return () => clearTimeout(timer);
  });
  function apply(json: string) {
    const v = JSON.parse(json);
    s.groups = v.groups; s.fixedFilters = v.fixedFilters; s.preampDb = v.preampDb;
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

  // Worked out from the song, the boosts and the player volume; 0 while the player volume leaves enough room.
  const room = $derived(-(app.live.peakBoostDb + app.live.replayGainDb + app.live.playerVolumeDb));
  const preTip = "The cut applied now. It only starts when the boosts could clip, because the player volume is near full.";
  const preNote = $derived(!s.eqEnabled ? "equalizer is off" : !s.fixedEnabled ? "EQ bands are off" : app.live.clipCutDb === 0 ? `boosts +${fmt(app.live.peakBoostDb, 1)} dB, ${fmt(room, 1)} dB of room left` : `boosts +${fmt(app.live.peakBoostDb, 1)} dB`);

  // ----- reset (a blank EQ), files -----
  function reset() {
    nav.confirm = {
      title: "Reset bands", message: "Remove all EQ bands from this profile?", label: "Reset",
      run: () => change("fixed", (l) => l.splice(0, l.length)),
    };
  }
  function save() {
    const url = URL.createObjectURL(new Blob([formatPeq(bands, s.preampDb)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${s.profiles.find((p) => p.id === s.profileId)?.name ?? "Fixed"} EQ.txt`; a.click();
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
    if (!r.filters.length) { message = "No peaking or shelf filters found in that file."; return; }
    record(snapshot());
    change("fixed", (l) => l.splice(0, l.length, ...r.filters));
    if (r.preampDb !== null) s.preampDb = clamp(r.preampDb, -20, 20);
    message = `Imported ${r.filters.length} bands${r.skipped ? `; skipped ${r.skipped} that are not peaking or shelf filters` : ""}.`;
  }
  let eqFile: HTMLInputElement;
</script>

<section class="panel peq"><Scroll memo="eq:peq"><div class="set-col wide">
  <div class="set-card">
    <div class="set-block top">
      <EqProfileBar />
      <span class="grow"></span>
      <span class="pre">Preamp</span>
      <NumInput value={s.preampDb} min={-20} max={20} step={0.5} decimals={1} title="Preamp in dB, added to every song" onchange={(v) => (s.preampDb = v)} /><span class="muted">dB</span>
      <span class="pre" use:tip={preTip}>Pre Gain (auto)</span>
      <span class="ro">{fmt(app.live.clipCutDb, 1)}</span><span class="muted">dB</span>
      <span class="muted hint">{preNote}</span>
      <button class="btn" onclick={() => eqFile.click()}>Import</button>
      <button class="btn" onclick={save}>Export</button>
      <button class="btn" onclick={reset}>Reset</button>
      <button class="ic" aria-label="Undo" disabled={!depth.undo} onclick={undo}><Icon name="arrow-back-up" size={18} /></button>
      <button class="ic" aria-label="Redo" disabled={!depth.redo} onclick={redo}><Icon name="arrow-forward-up" size={18} /></button>
    </div>

    <div class="set-block"><FreqGraph {freqs} {lines} /></div>

    <div class="set-block editor" class:dim={!s.fixedEnabled || !s.eqEnabled}>
      <div class="labels"><span class="lo">On</span><span class="lf">Type</span><span class="lg">Gain (dB)</span><span class="ln">Freq (Hz)</span><span class="ln">Q</span>{#if variant("A6") === "A"}<span class="lr"></span>{/if}</div>
      <div class="bands">
        {#each bands as f, i (i)}
          <div class="band" class:off={f.enabled === false}>
            <span class="on"><Switch label={`Band ${i + 1} on`} checked={f.enabled !== false} onchange={() => toggle(i)} /></span>
            <FilterType {f} label={`Band ${i + 1}`} ontype={(kind) => setType(i, kind)} onremove={() => removeBand(i)} />
            <div class="gain">
              <input class="vert" type="range" min={-MAX_GAIN} max={MAX_GAIN} step="0.1" value={f.gainDb} style:--part={(f.gainDb + MAX_GAIN) / (2 * MAX_GAIN)} aria-label={`Band ${i + 1} gain`} oninput={(e) => setGain(i, +e.currentTarget.value)} />
              <div class="stepper bare">
                <button aria-label={`Lower band ${i + 1} gain`} onclick={() => setGain(i, f.gainDb - 0.1)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" stroke="currentColor" stroke-width="1.5" /></svg></button>
                <NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} width="100%" title={`Band ${i + 1} gain in dB`} onchange={(v) => setGain(i, v)} />
                <button aria-label={`Raise band ${i + 1} gain`} onclick={() => setGain(i, f.gainDb + 0.1)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8M5 1v8" stroke="currentColor" stroke-width="1.5" /></svg></button>
              </div>
            </div>
            <div class="box"><NumInput value={f.freq} min={MIN_FREQ} max={MAX_FREQ} step={10} decimals={0} width="100%" title={`Band ${i + 1} frequency in Hz`} onchange={(v) => setFreq(i, v)} /></div>
            <div class="box bare"><NumInput value={f.q} min={MIN_Q} max={MAX_Q} step={0.1} decimals={2} width="100%" title={`Band ${i + 1} Q`} onchange={(v) => setQ(i, v)} /></div>
            {#if variant("A6") === "A"}<RemoveBand label={`Band ${i + 1}`} onremove={() => removeBand(i)} />{/if}
          </div>
        {/each}
        <button class="add" disabled={bands.length >= MAX_FILTERS} onclick={addBand}><Icon name="circle-plus" size={16} />Add band</button>
      </div>
    </div>
  </div>
  {#if message}<p class="status sec-sub" role="status">{message}</p>{/if}
</div></Scroll></section>

<input bind:this={eqFile} hidden type="file" accept=".txt,text/plain" onchange={importEq} />

<style>
  /* the same column, card and graph height as the preview; the floating thin scrollbar, so nothing jumps between the tabs */
  .peq { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-block: 12px; }
  .grow { flex: 1; }
  .ro { min-width: 4em; padding: 6px 8px; border-radius: 6px; background: var(--bg2); color: var(--text2); text-align: right; }
  .hint { font-size: 12px; }
  .ic { display: inline-flex; align-items: center; justify-content: center; flex: none; padding: 4px; border-radius: 4px; color: var(--text2); }
  .ic:hover { background: var(--nav-hover); color: var(--text); }
  .ic:disabled { opacity: .6; pointer-events: none; }

  .editor { display: flex; gap: 16px; }
  .labels { flex: none; width: 70px; display: flex; flex-direction: column; gap: 10px; font-size: 13px; color: var(--text2); }
  .lf { display: flex; align-items: center; height: 32px; }
  .lg { display: flex; align-items: center; height: 172px; }
  .ln { display: flex; align-items: center; height: 32px; }
  .lr { height: 28px; }
  .lo { display: flex; align-items: center; height: 24px; }
  .on { display: flex; justify-content: center; }
  .bands { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 16px; overflow-x: auto; padding: 4px 4px 8px; margin: -4px -4px 0; } /* room for the focus ring */
  .band { flex: none; width: 88px; display: flex; flex-direction: column; gap: 10px; }
  .gain { display: flex; flex-direction: column; align-items: center; justify-content: space-between; height: 172px; }
  .box, .stepper { display: flex; align-items: center; height: 32px; border: 1px solid var(--control-border); border-radius: 8px; }
  .stepper { width: calc(100% + 8px); margin-inline: -4px; } /* 24 px -/+ targets; runs 4 px into the gap so -12.5 still fits */
  .bare { border-color: transparent; } /* Q and gain: no box around them */
  .stepper button { flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 100%; border-radius: 7px; color: var(--text2); }
  .stepper button:hover { background: var(--secondary-hover); color: var(--text); }
  .box :global(.input), .stepper :global(.input) { min-width: 0; padding-inline: 2px; text-align: center; background: none; border-color: transparent; }
  .editor.dim { opacity: .6; } /* still editable */
  /* off: the whole column is grey (still editable) */
  .band.off .vert { --primary: var(--text-off); }
  .band.off .vert::-webkit-slider-thumb { background: var(--text-off); }
  .band.off :is(.stepper, .box) { color: var(--text-off); border-color: color-mix(in srgb, var(--text-off) 45%, transparent); }
  .band.off .bare { border-color: transparent; }
  .band.off :is(.stepper, .box) :global(.input) { color: var(--text-off); }
  .band.off .stepper button { color: var(--text-off); }

  .vert { appearance: none; writing-mode: vertical-lr; direction: rtl; width: 24px; height: 136px; margin: 0; background: none; cursor: pointer; }
  .vert::-webkit-slider-runnable-track { width: 6px; border-radius: 3px; background: linear-gradient(to top, var(--primary) calc(var(--part) * 100%), var(--range-track) 0); }
  .vert::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-left: -6px; border: 2px solid var(--primary); border-radius: 6px; background: var(--text); }
  .vert:focus-visible { outline: none; }
  .vert:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); } /* the focus ring, on the thumb */
  .vert:disabled { opacity: .6; cursor: default; }

  .add { flex: none; align-self: stretch; width: 90px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 13px; color: var(--text2); border: 1px dashed var(--inner-border); border-radius: 8px; }
  .add:hover { background: var(--nav-hover); color: var(--text); }
  .add:disabled { opacity: .6; pointer-events: none; }
  .status { margin: -24px 0 0; padding-inline: 16px; } /* 8 under the card */
  @media (max-width: 700px) { .labels { display: none; } }
</style>
