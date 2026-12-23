<script lang="ts">
  // In the place of something that cannot work without the music player, where the player is not there (shared/mode.ts hasPlayer).
  import { openPlayer } from "../core/places.svelte";

  let { at }: { at: "ear" | "spatial" | "advanced" | "lab" | "visualiser" } = $props();
</script>

<div class="set-card">
  <div class="lab set-row"><div class="t">Needs the music player</div>
    <button class="btn primary" onclick={() => openPlayer(at)}>Music player</button></div>
</div>
