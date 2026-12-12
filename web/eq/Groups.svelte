<script lang="ts">
  import { flatAt, fullAtDbOf } from "../../shared/math";
  import type { CurveKind, Filter, FilterType, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import EqProfileBar from "./EqProfileBar.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { nav } from "../player/nav.svelte";
  import { groupColor, KIND_ICON, KINDS, marksOf, MAX_FILTERS, MAX_GAIN } from "./util";

  const edit = (fn: () => void) => fn();
  const s = $derived(app.settings);
  // Full at: a marker below flat, or a number of dB below flat. A marker that is no longer below flat shows as Custom, which is what is used.
  const below = $derived(marksOf(s.markers).filter((m) => m.db < flatAt(s)));
  const fullPick = (g: VolumeGroup) => below.find((m) => m.id === g.fullAtMarker)?.id ?? "custom";
  const fullLevel = (g: VolumeGroup) => flatAt(s) - fullAtDbOf(g, s); // the level that is used
  function pickFull(g: VolumeGroup, v: string) {
    if (v === "custom") { const at = fullLevel(g); delete g.fullAtMarker; g.fullAtLevelDb = at; } // starts from what was used
    else { g.fullAtMarker = v; delete g.fullAtLevelDb; g.fullAtDb = fullAtDbOf({ fullAtDb: g.fullAtDb, fullAtMarker: v }, s); } // the distance stays as the fallback
  }
  const newFilter = (): Filter => ({ freq: 1000, q: 1, gainDb: 3 });
  function addGroup() {
    edit(() => {
      app.settings.groups.push({
        id: "g" + Date.now().toString(36), name: `Group ${app.settings.groups.length + 1}`,
        curve: "steady", power: 1, fullAtDb: 18, filters: [newFilter()],
      } satisfies VolumeGroup);
    });
  }
  function removeGroup(i: number) {
    const id = app.settings.groups[i].id;
    edit(() => app.settings.groups.splice(i, 1));
    if (app.settings.setByEar) {
      delete app.settings.setByEar.quiet.boosts[id];
      delete app.settings.setByEar.loud.boosts[id];
    }
  }
</script>

{#snippet band(f: Filter, apply: (fn: () => void) => void, remove: () => void)}
  {@const cur = KINDS.find(([k]) => k === (f.type ?? "pk")) ?? KINDS[0]}
  <div class="band" class:off={f.enabled === false}>
    <div class="type">
      <button class="kind" aria-haspopup="menu" aria-label={`Filter type: ${cur[1]}`} title={cur[1]}
        onclick={(e) => nav.openMenuAt(e, KINDS.map(([kind, name]) => ({ label: name, curve: KIND_ICON[kind], checked: kind === cur[0], run: () => apply(() => { if (kind === "pk") delete f.type; else f.type = kind as FilterType; }) })))}>
      <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d={KIND_ICON[cur[0]]} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
      <Icon name="chevron-down" size={12} />
      </button>
      <button class="x" aria-label="Remove filter" title="Remove filter" onclick={remove}><Icon name="x" size={12} /></button>
    </div>
    <NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} width="100%" title="Frequency in Hz" onchange={(v) => apply(() => (f.freq = v))} />
    <NumInput value={f.q} min={0.1} max={20} step={0.01} width="100%" title="Q" onchange={(v) => apply(() => (f.q = v))} />
    <NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} width="100%" title="Max gain in dB" onchange={(v) => apply(() => (f.gainDb = v))} />
    <span class="cell"><input class="check" type="checkbox" aria-label="Filter on" checked={f.enabled !== false} onchange={(e) => { const on = e.currentTarget.checked; apply(() => { if (on) delete f.enabled; else f.enabled = false; }); }} /></span>
  </div>
{/snippet}

<EqProfileBar />

<div class="groups">
{#each s.groups as g, gi (g.id)}
  <div class="grp" style:--group={groupColor(gi)}>
    <div class="head title">
      <i></i>
      <input class="input name" value={g.name} maxlength="100" aria-label="Group name"
        oninput={(e) => { const v = e.currentTarget.value; if (v.trim()) edit(() => (g.name = v)); }} />
      <button class="btn minimal" aria-label="Remove group" onclick={() => removeGroup(gi)} disabled={s.groups.length <= 1}><Icon name="trash" size={14} /></button>
    </div>
    <div class="set">
      <label>Curve
        <select class="input" value={g.curve} onchange={(e) => { const v = e.currentTarget.value as CurveKind; edit(() => (g.curve = v)); }}>
          <option value="power">Power</option><option value="steady">Steady</option><option value="fast">Fast start</option>
        </select>
      </label>
      <label class:dim={g.curve !== "power"}>Power<NumInput value={g.power} min={0.2} max={4} step={0.01} width="100%" title="Used by the Power curve" onchange={(v) => edit(() => (g.power = v))} /></label>
      <label>Full at
        <select class="input" aria-label="Full at" style:color={below.find((m) => m.id === fullPick(g))?.color} value={fullPick(g)} onchange={(e) => edit(() => pickFull(g, e.currentTarget.value))}>
          {#each below as m (m.id)}<option value={m.id} style:color={m.color}>{m.name}</option>{/each}
          <option value="custom" style:color="var(--text)">Custom</option>
        </select>
      </label>
      {#if fullPick(g) === "custom"}<label>Level<NumInput value={fullLevel(g)} min={flatAt(s) - 80} max={flatAt(s) - 1} step={1} decimals={1} width="100%" title={`Below flat, ${+flatAt(s).toFixed(1)} dB`} onchange={(v) => edit(() => (g.fullAtLevelDb = v))} /></label>{/if}
    </div>
    <div class="filters">
      <div class="labels"><span>Type</span><span>Freq (Hz)</span><span>Q</span><span>Max gain</span><span>On</span></div>
      <div class="bands">
        {#each g.filters as f, fi}{@render band(f, edit, () => edit(() => g.filters.splice(fi, 1)))}{/each}
        <button class="add" disabled={g.filters.length >= MAX_FILTERS} onclick={() => edit(() => g.filters.push(newFilter()))}><Icon name="plus" size={14} />Add filter</button>
      </div>
    </div>
  </div>
{/each}
</div>
<button class="btn" disabled={s.groups.length >= 20} onclick={addGroup}><Icon name="circle-plus" size={14} />Add group</button>

<style>
  /* One card per group, side by side; the settings inside are stacked, label left and value right. */
  .groups { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px; margin: 12px 0 8px; }
  .grp { flex: none; min-width: 340px; max-width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--group) 55%, var(--border)); border-radius: 6px; background: var(--row-alt); }
  /* the group's colour in the volume change preview */
  .title { margin: -10px -12px 0; padding: 8px 12px; border-top: 4px solid var(--group); border-radius: 5px 5px 0 0; background: color-mix(in srgb, var(--group) 18%, transparent); }
  .title .name { color: var(--group); }
  /* curve, power and full at side by side, each with its name above */
  .set { display: flex; gap: 6px; }
  .set label { flex: 1 1 0; min-width: 0; flex-direction: column; align-items: stretch; gap: 4px; }
  .set label:nth-child(2), .set label:nth-child(4) { flex: 0 0 56px; }
  .set :global(.input) { width: 100%; min-width: 0; height: 32px; }
  /* one narrow column per filter, so a group stays short */
  .filters { display: flex; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
  .labels, .band { display: flex; flex-direction: column; gap: 6px; }
  .labels { flex: none; width: 62px; font-size: 12px; color: var(--text2); }
  .labels span, .cell { display: flex; align-items: center; height: 32px; }
  .cell { justify-content: center; }
  .band { flex: none; width: 88px; }
  .band > :global(*) { height: 32px; }
  /* no fill, so they are as dark as the card; only the type and the frequency have a border */
  .band :global(.input) { min-width: 0; text-align: center; padding-inline: 4px; background: none; border-radius: 8px; }
  .band > :global(.input:nth-child(2)), .type { border: 1px solid var(--elev-border); border-radius: 8px; }
  .type { display: flex; align-items: center; gap: 2px; padding: 0 2px; }
  .kind, .x { display: flex; align-items: center; justify-content: center; height: 26px; border-radius: 6px; }
  /* the left margin matches the remove button and the gap, so the type sits in the middle of the box */
  .kind { flex: 1; min-width: 0; margin-left: 22px; }
  .x { flex: none; padding: 0 4px; color: var(--text2); }
  .kind:hover, .x:hover { background: var(--nav-hover); color: var(--text); }
  .band.off > :global(.input), .band.off .type { opacity: .45; }
  .bands { flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; }
  .add { flex: none; width: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 12px; text-align: center; color: var(--text2); border: 1px dashed var(--inner-border); border-radius: 8px; }
  .add:hover { background: var(--nav-hover); color: var(--text); }
  .add:disabled { opacity: .5; pointer-events: none; }
  .head { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--text2); }
  .dim { opacity: .5; }
  .kind { gap: 4px; }
  i { flex: none; width: 14px; height: 14px; border-radius: 50%; background: var(--group); }
  .name { flex: 1; min-width: 0; font-weight: 600; }
</style>
