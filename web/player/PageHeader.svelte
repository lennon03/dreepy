<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import { nav } from "./nav.svelte";
  let { title, back = false, children }: { title: string; back?: boolean; children?: Snippet } = $props();
</script>
<div class="ph">
  {#if back || nav.stack.length}<button class="icon-btn" onclick={() => nav.back()} aria-label="Back" disabled={!nav.stack.length}><Icon name="back" /></button>{/if}
  <h1 class="ellipsis">{title}</h1>
  <div class="grow"></div>
  {@render children?.()}
</div>
<style>
  .ph { display: flex; align-items: center; gap: 8px; padding: 12px 16px; height: 56px; border-bottom: 1px solid var(--border); flex: none; }
  h1 { font-size: 20px; font-weight: 700; }
  .grow { flex: 1; }
</style>
