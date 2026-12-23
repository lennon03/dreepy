<script lang="ts">
  // The bottom of the sidebar: the boost at this volume, or the chosen visualiser. A click goes to the setting that chooses it.
  import { app } from "../core";
  import { loud } from "../eq/loud.svelte";
  import { formatDb, groupColor, offText } from "../eq/util";
  import { curvesOf } from "./boost";
  import BoostGraph from "./BoostGraph.svelte";
  import { nav } from "./nav.svelte";
  import Visualizer from "./Visualizer.svelte";

  const look = $derived(nav.ui.sidebarVis);
  const off = $derived((loud.direct ? "Bit-perfect" : "") || offText() || (loud.muted ? "Muted" : loud.r.silent ? "Silent" : ""));
  const curves = $derived(look === "gain" ? curvesOf((id) => loud.r.groups.find((g) => g.id === id)?.filters ?? []) : []);
  const groups = $derived(app.settings.groups.flatMap((g, i) => {
    if (g.enabled === false) return [];
    const db = off ? 0 : (loud.r.groups.find((x) => x.id === g.id)?.boostDb ?? 0);
    return [{ id: g.id, name: g.name, color: groupColor(i), text: formatDb(db) }];
  }));

  // Columns as wide as the longest name asks (at most so wide), two at least; four groups in three columns would leave one alone, so two then.
  let width = $state(0);
  const cols = $derived.by(() => {
    const n = groups.length, cell = Math.min(84, 13 + 7 * Math.max(0, ...groups.map((g) => g.name.length)));
    const most = Math.max(1, Math.min(n, Math.max(2, Math.floor((width + 6) / (Math.max(64, cell) + 6)))));
    return most > 2 && n % most === 1 ? most - 1 : most;
  });

  // One click goes to choosing the visualiser. The second click of a double click lands on the page that opened: it does nothing.
  function click() {
    const second = (e: MouseEvent) => { if (e.detail > 1) { e.preventDefault(); e.stopPropagation(); } };
    addEventListener("click", second, true);
    setTimeout(() => removeEventListener("click", second, true), 500);
    nav.openVisualiser();
  }
</script>
<button class="vis" class:boost={look === "gain"} onclick={click}
  aria-label={look === "gain" ? `Change visualiser. Volume boost: ${off || groups.map((g) => `${g.name} ${g.text}`).join(", ")}` : "Change visualiser"}>
  {#if look === "gain"}
    <span class="pic"><BoostGraph {curves} {off} /></span>
    <span class="key" bind:clientWidth={width} style:grid-template-columns="repeat({cols}, minmax(0, 1fr))">
      {#each groups as g (g.id)}
        <span><span class="name"><i style:background={g.color}></i><span class="ellipsis">{g.name}</span></span><em>{g.text}</em></span>
      {/each}
    </span>
  {:else if loud.direct}<span class="direct">Bit-perfect: nothing to show</span>
  {:else}<Visualizer mode={look} />{/if}
</button>
<style>
  .vis { flex: none; display: block; width: 100%; margin-top: 6px; border-radius: 6px; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; text-align: left; }
  .vis.boost { padding: 6px 6px 8px; }
  .vis:hover { background: var(--row-alt); }
  .pic { display: block; height: clamp(68px, 14vh, 108px); }
  .key { display: grid; gap: 4px 6px; margin-top: 4px; font-size: 12px; line-height: 16px; color: var(--text2); font-variant-numeric: tabular-nums; }
  .key > span { min-width: 0; }
  .name { display: flex; align-items: center; gap: 6px; }
  .direct { display: block; padding: 24px 6px; text-align: center; font-size: 12px; line-height: 16px; color: var(--text2); }
  i { flex: none; width: 7px; height: 7px; border-radius: 50%; }
  em { display: block; margin-left: 13px; font-style: normal; color: var(--text); white-space: nowrap; }
</style>
