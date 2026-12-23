<script lang="ts">
  // Magic value finder: fits the groups so the bass and treble heard at X dB stay the same when you turn down (shared/magic.ts).
  import { MAGIC_MAX_DB, MAGIC_MIN_DB } from "../../shared/magic";
  import { flatAt } from "../../shared/math";
  import { app } from "../core";
  import NumRow from "./NumRow.svelte";
  import { canUndo, magic, refDb, runMagic, undoMagic } from "./magic.svelte";
  import { fmt, fmtLevel } from "./util";

  const s = $derived(app.settings);
  const flat = $derived(flatAt(s));
  const x = $derived(refDb());
  let error = $state("");
  const last = $derived(magic.last);
  const undoable = $derived(canUndo());
  const profileName = $derived(s.profiles.find((p) => p.id === last?.profileId)?.name ?? "");
  const group = (id: string) => s.groups.find((g) => g.id === id);
  function find() { error = runMagic() ?? ""; }
</script>

<div class="set-card">
  <NumRow title="Reference (dB)" sub="Keeps the bass and treble you hear at this level as you turn down (ISO 226)" value={x} min={MAGIC_MIN_DB} max={MAGIC_MAX_DB} step={1} onchange={(v) => (s.magicRefDb = v)} />
  <div class="lab set-row">
    <div class="t">Fit all groups<small>{error || (x < flat - 0.5 ? `The boost starts below ${fmtLevel(x)}` : "Sets max gain, Power and Full below")}</small></div>
    <button class="btn primary" onclick={find}>Fit</button>
  </div>
  {#if last}
    <div class="lab set-row res">
      <div class="t">{undoable ? `Saved in ${profileName}` : "Last fit"}
        {#each last.result.groups as m (m.id)}
          <div class="g"><b>{group(m.id)?.name ?? m.name}</b>
            <span>{m.gainDb > 0 ? "+" : ""}{fmt(m.gainDb, 1)} dB, Power {fmt(m.power)}{m.outOffset ? `, Start ${fmt(m.outOffset)}` : ""}, full below {fmtLevel(m.fullAtLevelDb)}</span>
            <span class="muted">Was {last.was[m.id]}</span>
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
