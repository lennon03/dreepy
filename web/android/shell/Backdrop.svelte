<script lang="ts">
  // Soft colour fields from the cover, behind the player. The colours are read once per song from a few pixels of it and drawn
  // as gradients: no filter, nothing to redraw. Their brightness is capped, so white text reads on any cover.
  import Art from "../../player/ui/Art.svelte";
  import { fade, reduced } from "../../motion";
  let { id }: { id: number | null } = $props();
  const PLAIN = ["#3a4150", "#2c3038", "#16181d"];
  let colors = $state.raw(PLAIN);
  $effect(() => { if (id === null) colors = PLAIN; });
  // the new colours fade in over the old ones, which stay till then
  const hold = (_: Element) => ({ duration: reduced() ? 0 : 160 });

  function read(e: Event) {
    const g = Object.assign(document.createElement("canvas"), { width: 3, height: 3 }).getContext("2d");
    if (!g) return;
    g.drawImage(e.target as HTMLImageElement, 0, 0, 3, 3);
    const d = g.getImageData(0, 0, 3, 3).data;
    // a cell's colour, its hue strengthened, no brighter than `most`
    const at = (cell: number, most: number) => {
      const c = [d[cell * 4]!, d[cell * 4 + 1]!, d[cell * 4 + 2]!];
      const grey = 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
      const k = Math.min(1, most / (grey || 1));
      return `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, (grey + (v - grey) * 1.3) * k)))).join(" ")})`;
    };
    colors = [at(0, 112), at(5, 96), at(7, 38)];
  }
</script>
<div class="backdrop" aria-hidden="true">
  {#key colors.join()}
    <div class="fields" in:fade out:hold style:--a={colors[0]} style:--b={colors[1]} style:--c={colors[2]}></div>
  {/key}
  {#key id}<div class="probe" onloadcapture={read}><Art {id} size={96} radius={0} /></div>{/key}
</div>
<style>
  .backdrop { position: absolute; inset: 0; overflow: hidden; pointer-events: none; transform: translateZ(0); }
  .fields { position: absolute; inset: 0; background: radial-gradient(120% 60% at 15% 0%, var(--a), transparent 75%), radial-gradient(90% 55% at 100% 45%, var(--b), transparent 75%), var(--c); }
  .probe { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; }
</style>
