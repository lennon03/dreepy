<script lang="ts" generics="T">
  // Rows of one height; only those on screen are in the page. Optional header and footer scroll along.
  import type { Snippet } from "svelte";
  import Scroll from "./Scroll.svelte";
  let { items, rowHeight, row, header, footer, memo, x = false, width, left = $bindable(0), overscan = 8, fade = false }: {
    items: T[]; rowHeight: number; row: Snippet<[T, number]>; header?: Snippet; footer?: Snippet;
    memo?: string; x?: boolean; width?: number; left?: number; overscan?: number; fade?: boolean;
  } = $props();
  let scroll: Scroll;
  let top = $state(0);
  let h = $state(0);
  let head = $state(0);
  const start = $derived(Math.max(0, Math.floor((top - head) / rowHeight) - overscan));
  const end = $derived(Math.min(items.length, Math.max(0, Math.ceil((top - head + (h || 900)) / rowHeight) + overscan)));
  const slice = $derived(items.slice(start, end));
  export function reveal(i: number) {
    if (i < 0 || !h) return;
    const y = head + i * rowHeight;
    if (y < top || y + rowHeight > top + h) scroll.scrollTo(Math.max(0, y - h / 2));
  }
</script>
<Scroll bind:this={scroll} bind:top bind:left bind:height={h} {memo} {x} {fade}>
  <div style:min-width={width ? `${width}px` : null}>
    {#if header}<div bind:offsetHeight={head}>{@render header()}</div>{/if}
    <div style="height:{items.length * rowHeight}px;position:relative">
      <div style="position:absolute;top:{start * rowHeight}px;left:0;right:0">
        {#each slice as item, i (start + i)}{@render row(item, start + i)}{/each}
      </div>
    </div>
    {#if footer}{@render footer()}{/if}
  </div>
</Scroll>
