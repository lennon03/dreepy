<script lang="ts">
  // The sidebar's Gain tab: one vertical bar per volume group. The fill is the gain the group applies right now (app.live),
  // the handle is the group's full gain (its largest filter). Drag a bar to change it: the group's filters are scaled together,
  // so their balance stays. Double click a bar to switch the group on or off.
  import { app } from "../core";
  import { groupColor, MAX_GAIN, sgn } from "../eq/util";
  import type { VolumeGroup } from "../../shared/types";

  const fullOf = (g: VolumeGroup) => g.filters.reduce((m, f) => (f.enabled !== false && Math.abs(f.gainDb) > Math.abs(m) ? f.gainDb : m), 0);
  const groups = $derived(app.settings.groups);
  const posOf = (db: number) => (db + MAX_GAIN) / (2 * MAX_GAIN); // 0 at the bottom (-max), 1 at the top (+max)

  function setFull(g: VolumeGroup, db: number) {
    const was = fullOf(g), to = Math.round(Math.max(-MAX_GAIN, Math.min(MAX_GAIN, db)) * 10) / 10;
    if (was === 0) { for (const f of g.filters) if (f.enabled !== false) f.gainDb = to; return; }
    const k = to / was;
    for (const f of g.filters) if (f.enabled !== false) f.gainDb = Math.max(-MAX_GAIN, Math.min(MAX_GAIN, Math.round(f.gainDb * k * 10) / 10));
  }
  function drag(e: PointerEvent, g: VolumeGroup) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const p = 1 - Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      setFull(g, p * 2 * MAX_GAIN - MAX_GAIN);
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    move(e);
  }
  function key(e: KeyboardEvent, g: VolumeGroup) {
    const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 0.5 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -0.5 : 0;
    if (d) { e.preventDefault(); setFull(g, fullOf(g) + d); }
  }
  const toggle = (g: VolumeGroup) => { if (g.enabled === false) delete g.enabled; else g.enabled = false; };
</script>
<div class="gb">
  {#if groups.length === 0}
    <p>No volume groups yet. Add one in the equalizer.</p>
  {:else}
    <div class="bars">
      {#each groups as g, i (g.id)}
        {@const full = fullOf(g)}
        {@const on = g.enabled !== false}
        {@const live = on ? (app.live.groups.find((r) => r.id === g.id)?.boostDb ?? 0) : 0}
        <div class="col" class:off={!on}>
          <div class="val">{sgn(full)}</div>
          <div class="bar" role="slider" tabindex="0" aria-label={`${g.name} gain`} aria-valuemin={-MAX_GAIN} aria-valuemax={MAX_GAIN} aria-valuenow={full}
            title={`${g.name}: full gain ${sgn(full)} dB, now ${sgn(live)} dB. Double click to turn it ${on ? "off" : "on"}.`}
            onpointerdown={(e) => drag(e, g)} ondblclick={() => toggle(g)} onkeydown={(e) => key(e, g)}>
            <i class="zero" style:bottom="{posOf(0) * 100}%"></i>
            <i class="fill" style:background={groupColor(i)} style:bottom="{Math.min(posOf(0), posOf(live)) * 100}%" style:height="{Math.abs(posOf(live) - posOf(0)) * 100}%"></i>
            <i class="handle" style:background={groupColor(i)} style:bottom="calc({posOf(full) * 100}% - 1.5px)"></i>
          </div>
          <div class="name">{g.name}</div>
        </div>
      {/each}
    </div>
  {/if}
</div>
<style>
  .gb { flex: 1; min-height: 60px; border-radius: 8px; background: var(--bg2); padding: 6px; display: flex; }
  p { margin: auto; font-size: 11px; color: var(--text2); text-align: center; }
  .bars { flex: 1; display: flex; gap: 4px; min-width: 0; }
  .col { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .col.off { opacity: .45; }
  .val, .name { flex: none; max-width: 100%; font-size: 10px; color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { position: relative; flex: 1; width: 100%; max-width: 28px; min-height: 30px; border-radius: 4px; background: var(--bg3, rgba(255, 255, 255, .1)); cursor: ns-resize; touch-action: none; overflow: hidden; }
  .bar:focus-visible { outline: 2px solid var(--primary); }
  i { position: absolute; left: 0; right: 0; }
  .fill { opacity: .45; }
  .zero { height: 1px; background: var(--border); }
  .handle { height: 3px; border-radius: 2px; }
</style>
