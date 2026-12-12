<script lang="ts" generics="T">
  import type { Snippet } from "svelte";
  let { items, rowHeight, overscan = 6, row }: { items: T[]; rowHeight: number; overscan?: number; row: Snippet<[T, number]> } = $props();
  let el: HTMLDivElement;
  let top = $state(0);
  let h = $state(600);
  const start = $derived(Math.max(0, Math.floor(top / rowHeight) - overscan));
  const end = $derived(Math.min(items.length, Math.ceil((top + h) / rowHeight) + overscan));
  const slice = $derived(items.slice(start, end));
  export function scrollToIndex(i: number) {
    if (!el) return;
    const y = i * rowHeight;
    if (y < el.scrollTop || y + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, y - el.clientHeight / 2);
  }
</script>
<div class="vl" bind:this={el} bind:clientHeight={h} onscroll={() => (top = el.scrollTop)}>
  <div style="height:{items.length * rowHeight}px;position:relative">
    <div style="position:absolute;top:{start * rowHeight}px;left:0;right:0">
      {#each slice as item, i (start + i)}{@render row(item, start + i)}{/each}
    </div>
  </div>
</div>
<style>.vl { overflow-y: auto; height: 100%; min-height: 0; }</style>
