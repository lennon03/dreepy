<script lang="ts">
  // The 6 px gap between two panels; drag it to resize, double click to reset.
  import { nav, SIZES } from "../nav.svelte";
  let { panel, side }: { panel: keyof typeof SIZES; side: "left" | "right" } = $props();
  function down(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = nav.ui.size[panel], [, lo, hi] = SIZES[panel];
    el.onpointermove = (m) => { nav.ui.size[panel] = Math.min(hi, Math.max(lo, w0 + (side === "left" ? m.clientX - x0 : x0 - m.clientX))); };
    el.onlostpointercapture = () => { el.onpointermove = null; };
  }
</script>
<div class="h" role="presentation" onpointerdown={down} ondblclick={() => (nav.ui.size[panel] = SIZES[panel][0])}></div>
<style>.h { flex: none; width: 6px; cursor: col-resize; touch-action: none; }</style>
