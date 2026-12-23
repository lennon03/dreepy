<script lang="ts">
  // The top bar of a page of the shell's own.
  import Icon from "../../player/ui/Icon.svelte";
  import { ui } from "./state.svelte";
  let { title }: { title: string } = $props();
</script>
<header><button class="circ glass press" aria-label="Back" onclick={() => ui.back()}><Icon name="arrow-left" size={20} /></button><h1 class="ellipsis">{title}</h1></header>
<style>
  header { flex: none; display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 16px; }
  h1 { font-size: 20px; font-weight: 600; }
</style>
