<script lang="ts">
  // Magic value finder: fits the groups so the bass and treble heard at X dB stay the same when you turn down (shared/magic.ts).
  import { BUILTIN_ID } from "../../shared/defaults";
  import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "../../shared/magic";
  import { flatAt } from "../../shared/math";
  import { app } from "../core";
  import NumRow from "./NumRow.svelte";
  import { canUndo, groupWords, magic, refDb, runMagic, undoMagic } from "./magic.svelte";
  import { chartRange, fmt, fmtGap, fmtLevel } from "./util";

  const s = $derived(app.settings);
  const flat = $derived(flatAt(s));
  const range = $derived(chartRange());
  const x = $derived(refDb());
  let error = $state("");
  const last = $derived(magic.last);
  const undoable = $derived(canUndo());
  const profileName = $derived(s.profiles.find((p) => p.id === last?.profileId)?.name ?? "");
  // the boost starts at flat, so the match is best when flat is the reference
  const note = $derived(Math.abs(flat - x) < 0.5 ? "" : flat < x
    ? ` Flat is at ${fmt(flat, 1)} dB, below X: the curve already boosts a little at flat.`
    : ` Flat is at ${fmt(flat, 1)} dB, above X: there is no boost from X up to flat.`);
  const group = (id: string) => s.groups.find((g) => g.id === id);
  function find() { error = runMagic() ?? ""; }
</script>

<div class="set-card">
  <NumRow title="X (dB)" sub="The level at your ear whose bass and treble are kept as you turn down." value={x} min={MAGIC_MIN_DB} max={MAGIC_MAX_DB} step={1} onchange={(v) => (s.magicRefDb = v)} />
  <div class="lab set-row">
    <div class="t">Find magic values<small>{error || `Sets each group's max gain, Power and Full at from the ISO 226 equal-loudness contours, from ${fmt(range[0], 1)} dB up to flat (${fmt(flat, 1)} dB).${note}${s.profileId === BUILTIN_ID ? " The built-in profile stays as it is: the values go in a new profile." : ""}`}</small></div>
    <button class="btn" onclick={find}>Find magic values</button>
  </div>
  {#if last}
    <div class="lab set-row res">
      <div class="t">{undoable ? `Put in ${profileName}` : "Last result"}<small>X {fmt(last.result.refDb, 0)} dB, {fmt(last.result.lowDb, 1)} to {fmt(last.result.flatDb, 1)} dB. Off from the contours by {fmt(last.result.rmsDb, 1)} dB on average (the groups' filters stay where they are).</small>
        {#each last.result.groups as m (m.id)}
          <div class="g"><b>{group(m.id)?.name ?? m.name}</b>
            <span>{m.gainDb > 0 ? "+" : ""}{fmt(m.gainDb, 1)} dB, Power {fmt(m.power)}{m.outOffset ? `, Start ${fmt(m.outOffset)}` : ""}, full at {fmtLevel(m.fullAtLevelDb)} ({fmtGap(m.fullAtDb)} below flat){m.missDb > 0.3 ? `, closest fit, up to ${fmt(m.missDb, 1)} dB off` : ""}</span>
            <span class="muted">Was {last.was[m.id]}{undoable || !group(m.id) ? "" : `. Now ${groupWords(group(m.id)!)}`}</span>
          </div>
        {/each}
      </div>
      <button class="btn" disabled={!undoable} title={undoable ? "Put the groups back as they were" : "The profile changed since"} onclick={undoMagic}>Undo</button>
    </div>
  {/if}
</div>

<style>
  .res { align-items: flex-start; }
  .g { display: flex; flex-direction: column; margin-top: 8px; font-weight: 400; font-variant-numeric: tabular-nums; }
  .g b { font-weight: 600; }
  .g .muted { font-size: var(--fs-hint); line-height: var(--lh-hint); }
</style>
