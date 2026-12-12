<script lang="ts">
  // The Set by ear results, newest first. Send puts one in the groups of the active profile.
  import { app } from "../core";
  import { nav } from "../player/nav.svelte";
  import EarCard from "./EarCard.svelte";
  import { loadResult } from "./earSession.svelte";

  const list = $derived(app.settings.earResults);
  const ask = (id: string) => (nav.confirm = { title: "Delete result", message: "Delete this Set by ear result?", label: "Delete", run: () => { const i = app.settings.earResults.findIndex((x) => x.id === id); if (i >= 0) app.settings.earResults.splice(i, 1); } });
</script>

<div class="hist">
  <h3 class="sec-title">Set by ear results</h3>
  {#if list.length}
    <div class="list">{#each list as r (r.id)}<EarCard {r} ondelete={() => ask(r.id)} onedit={() => { loadResult($state.snapshot(r) as typeof r); nav.eq.tab = "ear"; }} />{/each}</div>
  {:else}
    <p class="muted">No results yet. Set by ear tunes the boost at two volumes by ear and saves what it finds here.</p>
    <button class="btn" onclick={() => (nav.eq.tab = "ear")}>Open Set by ear</button>
  {/if}
</div>

<style>
  .hist { margin-top: 24px; }
  h3 { margin: 0 0 12px; }
  p { margin: 0 0 10px; font-size: 14px; }
  .list { display: flex; flex-direction: column; gap: 8px; }
</style>
