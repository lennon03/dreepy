<script lang="ts">
  // A small mark on Atmos (E-AC-3 JOC) songs; its tooltip says which render plays them.
  import { RENDER_NAMES } from "../../../shared/spatial/config";
  import { spatialUi } from "../../core";
  import { isWeb } from "../../core/platform";
  import { tip } from "./tip.svelte";
  const text = $derived(isWeb ? `Spatial audio (E-AC-3 JOC). Plays as: ${RENDER_NAMES[spatialUi.render].toLowerCase()}.` : "Spatial audio (E-AC-3 JOC)");
</script>
<span class="spatial" use:tip={text}>Spatial</span>
<style>
  .spatial { flex: none; margin-left: 10px; padding: 0 6px; font-size: 11px; line-height: 16px; border: 1px solid var(--line); border-radius: 4px; color: var(--text2); }
</style>
