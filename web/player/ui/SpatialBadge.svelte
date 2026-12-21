<script lang="ts">
  // A small mark on Atmos (E-AC-3 JOC) songs; its tooltip says which render plays them. In the player bar it is a button that opens the
  // Spatial audio view.
  import { RENDER_NAMES } from "../../../shared/spatial/config";
  import { spatialUi } from "../../core";
  import { tip } from "./tip.svelte";
  let { on = false, onclick }: { on?: boolean; onclick?: () => void } = $props();
  const text = $derived(`Spatial audio (E-AC-3 JOC). Plays as: ${RENDER_NAMES[spatialUi.render].toLowerCase()}.`);
</script>
{#if onclick}<button class="spatial" class:on aria-pressed={on} {onclick} use:tip={text}>Spatial</button>
{:else}<span class="spatial" use:tip={text}>Spatial</span>{/if}
<style>
  .spatial { flex: none; margin-left: 10px; padding: 0 6px; font-size: 11px; line-height: 16px; border: 1px solid var(--line); border-radius: 4px; color: var(--text2); }
  button { border-color: var(--control-border); }
  button:hover { border-color: var(--control-border-hover); background: var(--nav-hover); color: var(--text); }
  .on { border-color: var(--toggled); color: var(--text); }
</style>
