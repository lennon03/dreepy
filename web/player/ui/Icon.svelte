<script lang="ts">
  import { icons, type IconName } from "./icons";
  let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>
<span class="icon" style:width="{size}px" style:height="{size}px" aria-hidden="true">{@html icons[name]}</span>
<style>
  .icon { display: block; flex: none; }
  .icon :global(svg) { display: block; width: 100%; height: 100%; }
</style>
