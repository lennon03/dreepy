<script lang="ts">
  import { flatAt, fullAtDbOf } from "../../shared/math";
  import type { CurveKind, Filter, FilterType, VolumeGroup } from "../../shared/types";
  import { app } from "../core";
  import NumInput from "./NumInput.svelte";
  import ProfileBar from "./ProfileBar.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { clamp, groupColor, marksOf, MAX_FILTERS, MAX_GAIN, sgn } from "./util";

  let { onpeq }: { onpeq: () => void } = $props();
  const edit = (fn: () => void) => fn();
  const s = $derived(app.settings);
  // Full at: a marker below flat, or a number of dB below flat. A marker that is no longer below flat shows as Custom, which is what is used.
  const below = $derived(marksOf(s.markers).filter((m) => m.db < flatAt(s)));
  const fullPick = (g: VolumeGroup) => below.find((m) => m.id === g.fullAtMarker)?.id ?? "custom";
  function pickFull(g: VolumeGroup, v: string) {
    if (v === "custom") { g.fullAtDb = clamp(fullAtDbOf(g, s), 1, 80); delete g.fullAtMarker; } // starts from what was used
    else { g.fullAtMarker = v; g.fullAtDb = fullAtDbOf({ fullAtDb: g.fullAtDb, fullAtMarker: v }, s); } // the distance stays as the fallback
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

{#snippet band(f: Filter, gain: string, apply: (fn: () => void) => void, remove: () => void)}
  <div class="filter">
    <div class="head">
      <span>Filter</span>
      <label class="sw">On<input class="check" type="checkbox" checked={f.enabled !== false} onchange={(e) => { const on = e.currentTarget.checked; apply(() => { if (on) delete f.enabled; else f.enabled = false; }); }} /></label>
      <button class="btn minimal" aria-label="Remove filter" onclick={remove}><Icon name="trash" size={14} /></button>
    </div>
    <label>Type
      <select class="input" value={f.type ?? "pk"} onchange={(e) => { const v = e.currentTarget.value; apply(() => { if (v === "pk") delete f.type; else f.type = v as FilterType; }); }}>
        <option value="pk">Peaking</option><option value="lsq">Low shelf</option><option value="hsq">High shelf</option>
      </select>
    </label>
    <label>Freq (Hz)<NumInput value={f.freq} min={10} max={22000} step={1} decimals={0} width="120px" onchange={(v) => apply(() => (f.freq = v))} /></label>
    <label>Q<NumInput value={f.q} min={0.1} max={20} step={0.01} width="120px" onchange={(v) => apply(() => (f.q = v))} /></label>
    <label>{gain}<NumInput value={f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} step={0.1} decimals={1} width="120px" onchange={(v) => apply(() => (f.gainDb = v))} /></label>
  </div>
{/snippet}

<ProfileBar />

<div class="sec"><span class="sec-title">Volume groups</span><label class="sw">On<input class="check" type="checkbox" bind:checked={s.volumeEqEnabled} /></label></div>
<div class="groups">
{#each s.groups as g, gi (g.id)}
  <div class="grp">
    <div class="head">
      <i style:background={groupColor(gi)}></i>
      <input class="input name" value={g.name} maxlength="100" aria-label="Group name"
        oninput={(e) => { const v = e.currentTarget.value; if (v.trim()) edit(() => (g.name = v)); }} />
      <button class="btn minimal" aria-label="Remove group" onclick={() => removeGroup(gi)} disabled={s.groups.length <= 1}><Icon name="trash" size={14} /></button>
    </div>
    <label>Curve
      <select class="input" value={g.curve} onchange={(e) => { const v = e.currentTarget.value as CurveKind; edit(() => (g.curve = v)); }}>
        <option value="power">Power</option><option value="steady">Steady</option><option value="fast">Fast start</option>
      </select>
    </label>
    <label class:dim={g.curve !== "power"}>Power<NumInput value={g.power} min={0.2} max={4} step={0.01} width="120px" title="Used by the Power curve" onchange={(v) => edit(() => (g.power = v))} /></label>
    <label>Full at
      <select class="input" aria-label="Full at" value={fullPick(g)} onchange={(e) => edit(() => pickFull(g, e.currentTarget.value))}>
        {#each below as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
        <option value="custom">Custom</option>
      </select>
    </label>
    {#if fullPick(g) === "custom"}<label>dB below flat<NumInput value={g.fullAtDb} min={1} max={80} step={1} decimals={1} width="120px" onchange={(v) => edit(() => (g.fullAtDb = v))} /></label>{/if}
    {#each g.filters as f, fi}{@render band(f, "Max gain (dB)", edit, () => edit(() => g.filters.splice(fi, 1)))}{/each}
    <button class="btn" disabled={g.filters.length >= MAX_FILTERS} onclick={() => edit(() => g.filters.push(newFilter()))}><Icon name="plus" size={14} />Add filter</button>
  </div>
{/each}
</div>
<button class="btn" disabled={s.groups.length >= 20} onclick={addGroup}><Icon name="circle-plus" size={14} />Add group</button>

<div class="sec"><span class="sec-title">EQ</span><label class="sw">On<input class="check" type="checkbox" bind:checked={s.fixedEnabled} /></label></div>
<p class="sec-sub note">Your own bands, the same at every volume.</p>
<button class="link" onclick={onpeq}>
  <span><b>{s.fixedFilters.length} {s.fixedFilters.length === 1 ? "band" : "bands"}</b><small>{s.fixedFilters.map((f) => `${f.freq} Hz ${sgn(f.gainDb)} dB${f.enabled === false ? " (off)" : ""}`).join(", ") || "None yet"}</small></span>
  <span class="open">Edit in EQ<Icon name="chevron-right" size={16} /></span>
</button>

<style>
  .note { margin: 6px 0 10px; }
  .link { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 14px; text-align: left; font-size: 14px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .link:hover { background: var(--nav-hover); }
  .link span { display: flex; flex-direction: column; }
  .link .open { flex: none; flex-direction: row; align-items: center; gap: 4px; color: var(--text2); }
  .link:hover .open { color: var(--text); }
  .link small { font-size: 12px; color: var(--text2); }
  .sec { display: flex; align-items: center; margin: 18px 0 8px; }
  .sec + .note { margin-top: -8px; }
  .sw { flex-direction: row; align-items: center; gap: 8px; margin-left: auto; font-size: 15px; color: var(--text); }
  /* One card per group, side by side; the settings inside are stacked, label left and value right. */
  .groups { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px; margin-bottom: 8px; }
  .grp { flex: none; width: 296px; max-width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--row-alt); }
  .grp > .btn { align-self: flex-start; }
  .filter { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
  .head { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--text2); }
  label select { width: 150px; }
  .dim { opacity: .5; }
  i { flex: none; width: 10px; height: 10px; border-radius: 50%; }
  .name { flex: 1; min-width: 0; font-weight: 600; }
  .head .sw { font-size: 12px; font-weight: 400; color: var(--text2); }
</style>
