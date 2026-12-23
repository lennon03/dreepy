<script lang="ts">
  // What the web's track row marks: liked, spatial, held back by the clipping protection.
  import type { Track } from "../../../shared/types";
  import { lib } from "../../player/library.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import SpatialBadge from "../../player/ui/SpatialBadge.svelte";
  let { track: t }: { track: Track } = $props();
</script>
{#if lib.liked.has(t.id)}<span class="liked" role="img" aria-label="Liked"><Icon name="star-filled" size={12} /></span>{/if}
{#if t.spatial}<SpatialBadge />{/if}
{#if t.capped}<span class="capped">capped</span>{/if}
<style>
  .liked { flex: none; display: flex; color: var(--primary); }
  .capped { flex: none; padding: 0 4px; font-size: 11px; line-height: 14px; border: 1px solid var(--warn); border-radius: 4px; color: var(--warn); }
</style>
