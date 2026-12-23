<script lang="ts">
  // Magic finder, on the Sound page: what you listen on, the system volume, and the volume that sounds right. Then the groups are
  // fitted so the bass and treble heard there stay the same when you turn down (shared/magic.ts).
  import { maxFromSpecs, setEstimated, setUnknown } from "../../shared/gear";
  import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "../../shared/magic";
  import { untrack } from "svelte";
  import { curveShape, flatAt, fullAtDbOf, gearName } from "../../shared/math";
  import type { VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import { mobile } from "../core/mobile";
  import { modeState, usesSystemVolume } from "../core/mode.svelte";
  import { setFollow } from "../core/places.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  import { loud } from "./loud.svelte";
  import { canUndo, easeIn, magic, refDb, runMagic, undoMagic } from "./magic.svelte";
  import Need from "./Need.svelte";
  import { clamp, fmtLevel, foldCap, formatDb, groupColor, largestGain } from "./util";

  const s = $derived(app.settings);
  const g = $derived(s.gear);
  const ready = $derived(usesSystemVolume() && app.windowsVolume.available);

  // ----- 1: what you listen on -----
  // Numbers somebody gave: exact gear, or set aside only while the system volume is not read.
  const known = $derived(!g.estimated || !!g.exactLater);
  let how = $state<"v" | "mw" | "max">(app.settings.gear.maxFrom === "db" ? "max" : "v");
  type Field = "sens" | "mw" | "ohm" | "vrms" | "max";
  let draft = $state<Partial<Record<Field, number>>>({});
  $effect(() => { s.profileId; draft = {}; });
  const value = (f: Field): number | undefined => draft[f] ?? (!known ? undefined : f === "sens" ? g.sensitivityDb : f === "vrms" ? g.ampVrms : f === "max" ? g.startingGainDb : undefined);
  const RANGE: Record<Field, [number, number]> = { sens: [60, 160], mw: [50, 150], ohm: [1, 2000], vrms: [0.05, 50], max: [60, 180] };
  /** dB/mW into an impedance, as dB/Vrms. */
  const perVolt = (mw: number, ohm: number) => Math.round((mw + 10 * Math.log10(1000 / ohm)) * 10) / 10;
  const converted = $derived(how === "mw" && value("mw") && value("ohm") ? perVolt(value("mw")!, value("ohm")!) : null);

  /** What the fields say: the loudest level, and the specs it comes from. */
  const typed = $derived.by(() => {
    if (how === "max") { const max = value("max"); return max ? { max, specs: null } : null; }
    const sens = how === "mw" ? converted : value("sens"), vrms = value("vrms");
    return sens && vrms ? { max: maxFromSpecs(sens, vrms), specs: { sens, vrms } } : null;
  });
  /**
   * Puts them in the profile's headphones, only while the system volume is read (else they wait in the fields). Leaving the estimate
   * goes as on the Volume page: the markers move with that switch alone, then they stay the levels at your ear the specs give.
   */
  function apply() {
    const t = typed;
    if (!t || !usesSystemVolume()) return;
    const from = t.specs ? "specs" : "db";
    if (!g.estimated && !g.unknown && g.startingGainDb === t.max && (g.maxFrom ?? "specs") === from && (!t.specs || (g.sensitivityDb === t.specs.sens && g.ampVrms === t.specs.vrms))) return;
    easeIn(() => {
      foldCap();
      if (g.unknown) setUnknown(app.settings, false);
      if (g.estimated) { delete g.exactLater; setEstimated(app.settings, false); }
      g.startingGainDb = t.max;
      g.maxFrom = from;
      if (t.specs) { g.sensitivityDb = t.specs.sens; g.ampVrms = t.specs.vrms; }
    });
  }
  $effect(() => { if (ready) untrack(() => { if (Object.keys(draft).length) apply(); }); });
  // only when a field is left or Enter pressed: half-typed numbers never reach the sound
  function type(f: Field, e: Event & { currentTarget: HTMLInputElement }) {
    const n = Number(e.currentTarget.value.trim().replace(",", "."));
    if (!e.currentTarget.value.trim() || !Number.isFinite(n)) { e.currentTarget.value = String(value(f) ?? ""); return; }
    draft[f] = clamp(n, ...RANGE[f]);
    e.currentTarget.value = String(draft[f]);
    apply();
  }

  // ----- 2 and 3: the level now, and the one that sounds right -----
  const level = $derived(loud.muted || loud.r.silent ? null : Math.round(loud.r.levelDb));
  const x = $derived(refDb());
  const setRef = (db: number) => (s.magicRefDb = clamp(Math.round(db), MAGIC_MIN_DB, MAGIC_MAX_DB));

  // ----- the result -----
  let error = $state("");
  const last = $derived(magic.last);
  const undoable = $derived(canUndo());
  const profileName = $derived(s.profiles.find((p) => p.id === last?.profileId)?.name ?? "");
  const find = () => (error = runMagic() ?? "");

  /** A group's boost in dB at a level. */
  function boostAt(v: VolumeGroup, db: number, amount: number) {
    const below = flatAt(s) - db, full = fullAtDbOf(v, s);
    return largestGain(v) * amount * curveShape(v.curve, v.power ?? 1, below <= 0 ? 0 : full > 0 ? Math.min(1, below / full) : 1, v.params);
  }
  const results = $derived.by(() => {
    if (!last) return [];
    const { lowDb, flatDb } = last.result, levels = Array.from({ length: 25 }, (_, i) => lowDb + ((flatDb - lowDb) * i) / 24);
    return last.result.groups.map((m) => {
      const ci = s.groups.findIndex((v) => v.id === m.id), now = s.groups[ci], old = last.before.find((v) => v.id === m.id);
      const was = old ? levels.map((l) => boostAt(old, l, last.amount ?? 1)) : [];
      const is = now ? levels.map((l) => boostAt(now, l, 1)) : [];
      return { id: m.id, name: now?.name ?? m.name, ci, was, is };
    });
  });
  const span = $derived(Math.max(1, ...results.flatMap((r) => [...r.was, ...r.is]).map(Math.abs)));
  const below = $derived(results.some((r) => [...r.was, ...r.is].some((v) => v < 0)));
  const path = (ys: number[]) => "M" + ys.map((v, i) => `${((i / (ys.length - 1)) * 100).toFixed(1)} ${(below ? 20 - (v / span) * 19 : 39 - (v / span) * 38).toFixed(1)}`).join("L");
</script>

{#snippet field(f: Field, label: string, unit: string, hint: string)}
  <label>{label}<span class="in"><input class="input" type="text" inputmode="decimal" value={value(f) ?? ""} placeholder={hint} onchange={(e) => type(f, e)} />{unit}</span></label>
{/snippet}

<div class="set-card finder" role="group" aria-label="Magic finder">
  <div class="top"><b>Magic finder</b><span>Fits the bass and treble to your gear.</span></div>
  {#if loud.direct}
    <p class="step phone" role="status">Not while bit-perfect plays.</p>
  {:else if mobile && !ready}
    <p class="step phone">Needs a computer.</p>
  {:else}
    <div class="step">
      <i class:done={!!typed || !g.estimated}>1</i>
      <div class="body">
        <div class="hd"><b>Your {g.kind === "iem" ? "IEM" : gearName(g.kind).toLowerCase()} and amp</b>
          <div class="seg"><Seg label="Numbers you have" value={how} options={[{ id: "v", label: "dB/Vrms" }, { id: "mw", label: "dB/mW" }, { id: "max", label: "Max dB" }]} onpick={(v) => (how = v as typeof how)} /></div></div>
        <div class="fields">
          {#if how === "max"}
            {@render field("max", "Loudest it plays", "dB", "e.g. 118")}
          {:else}
            {#if how === "v"}{@render field("sens", "Sensitivity", "dB/Vrms", "e.g. 121")}
            {:else}{@render field("mw", "Sensitivity", "dB/mW", "e.g. 106")}{@render field("ohm", "Impedance", "Ω", "e.g. 32")}{/if}
            {@render field("vrms", "Amp output", "Vrms", "e.g. 1")}
          {/if}
        </div>
        <p class="sub" role="status">{typed ? `Loudest: ${typed.max} dB` : !g.estimated ? `Loudest: ${g.startingGainDb} dB` : "From the spec sheets."}{converted ? ` · ${converted} dB/Vrms` : ""}</p>
      </div>
    </div>

    <div class="step">
      <i class:done={ready}>2</i>
      <div class="body">
        <div class="hd"><b>System volume</b>
          {#if ready}<span class="now" role="status">{Math.round(app.windowsVolume.scalar * 100)}% · {level === null ? "silent" : `about ${level} dB at your ear`}</span>
          {:else if modeState.systemUp && !modeState.follow}<button class="btn" onclick={() => setFollow(true)}>Follow system volume</button>{/if}</div>
        {#if !ready}
          {#if !modeState.systemUp}<div class="need"><Need need="helper" row /></div>
          {:else if modeState.follow}<p class="sub">It cannot be read here.</p>
          {:else}<p class="sub">It is not followed now.</p>{/if}
        {/if}
      </div>
    </div>

    <div class="step">
      <i class:done={s.magicRefDb !== undefined}>3</i>
      <div class="body">
        <div class="hd"><b>The volume that sounds right to you</b>
          <span class="in"><input class="input" type="text" inputmode="decimal" aria-label="Volume that sounds right, dB" value={x}
            onchange={(e) => { const n = Number(e.currentTarget.value.replace(",", ".")); if (e.currentTarget.value.trim() && Number.isFinite(n)) setRef(n); e.currentTarget.value = String(refDb()); }} />dB</span></div>
        <div class="hd"><p class="sub">Play music, set it, then take it.</p>
          <button class="btn" disabled={!ready || level === null} onclick={() => setRef(level!)}>Use the volume now</button></div>
      </div>
    </div>

    <div class="go">
      <button class="btn primary lg" disabled={!ready || g.estimated} onclick={find}>Find my values</button>
      {#if error}<p class="sub err" role="alert">{error}</p>
      {:else if g.estimated && !typed}<p class="sub">Needs step 1.</p>
      {:else if !ready}<p class="sub">Needs step 2.</p>{/if}
    </div>
  {/if}

  {#if last}
    <div class="res">
      <div class="hd"><b>{undoable ? `Saved in ${profileName}` : "Last result"}</b>
        <button class="btn" disabled={!undoable || loud.direct} title={loud.direct ? "Not while bit-perfect plays" : undoable ? "Put it back as it was" : "The profile changed since"} onclick={undoMagic}><Icon name="arrow-back-up" size={14} />Undo</button></div>
      {#each results as r (r.id)}
        <div class="g">
          <div class="words"><span class="nm"><i style:background={groupColor(r.ci)}></i><b class="ellipsis">{r.name}</b></span>
            <span>Up to {formatDb(r.is[0] ?? 0)} as you turn down{Math.abs(r.is.at(-1) ?? 0) >= 0.05 ? `, ${formatDb(r.is.at(-1)!)} already at ${fmtLevel(last.result.flatDb)}` : ""}</span>
            <span class="sub">Before: up to {formatDb(r.was[0] ?? 0)}</span></div>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="{r.name}: before and now, quiet to loud">
            <path class="was" d={path(r.was)} /><path d={path(r.is)} style:stroke={groupColor(r.ci)} /></svg>
        </div>
      {/each}
      <p class="sub">Curves: quiet to loud, grey is before.{!loud.direct && (!s.eqEnabled || !s.volumeEqEnabled) ? " Volume boost is off, so you do not hear it yet." : ""}</p>
    </div>
  {/if}
  {#if (!mobile || ready) && !loud.direct}<p class="note">An estimate, it may be inaccurate. Your ears decide.</p>{/if}
</div>

<style>
  .finder { overflow: hidden; }
  .top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; padding: 14px 16px 12px; }
  .top b { font-size: 16px; line-height: 24px; }
  .top span, .sub, .note { color: var(--text2); font-size: 13px; line-height: 18px; }
  .step, .res { border-top: 1px solid var(--line); }
  .step { display: flex; gap: 12px; padding: 12px 16px; }
  .step.phone { color: var(--text2); }
  .step > i { flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; margin-top: 3px; border: 1px solid var(--control-border-hover); border-radius: 50%; font-size: 12px; font-style: normal; color: var(--text2); }
  .step > i.done { background: var(--bg3); border-color: var(--bg3); color: var(--text); }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
  .hd { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; min-height: 30px; }
  .hd b { font-weight: 500; }
  .hd p { margin: 0; }
  .seg { width: 230px; max-width: 100%; }
  .fields { display: flex; flex-wrap: wrap; gap: 8px 16px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; line-height: 18px; color: var(--text2); }
  .in { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text2); white-space: nowrap; }
  .in input { width: 76px; min-height: 32px; text-align: right; }
  .now { font-variant-numeric: tabular-nums; }
  .need { border: 1px solid var(--line); border-radius: 9px; }
  .go { display: flex; flex-direction: column; gap: 6px; padding: 4px 16px 12px 50px; }
  .go .btn { justify-content: center; width: 100%; }
  .err { color: var(--error); }
  .res { display: flex; flex-direction: column; gap: 12px; padding: 12px 16px; }
  .g { display: flex; align-items: center; gap: 16px; font-variant-numeric: tabular-nums; }
  .words { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .nm { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .nm i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
  svg { flex: none; width: 110px; height: 40px; overflow: visible; }
  path { fill: none; stroke-width: 1.75; vector-effect: non-scaling-stroke; }
  .was { stroke: var(--text-off); stroke-dasharray: 3 3; }
  .note { padding: 10px 16px; border-top: 1px solid var(--line); }
  @media (max-width: 480px) { .go { padding-left: 16px; } svg { width: 80px; } }
</style>
