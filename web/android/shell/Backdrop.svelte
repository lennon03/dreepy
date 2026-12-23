<script lang="ts">
  // The cover's colours behind the player and the library, fading into the page: a blurred, dimmed copy, so text stays readable
  // on any cover. `faint`: the library's, behind lists.
  import Art from "../../player/ui/Art.svelte";
  import { fade, reduced } from "../../motion";
  let { id, faint = false }: { id: number | null; faint?: boolean } = $props();
  // the new cover fades in over the old one, which stays till then: no dip, and the same cover again is not seen to change
  const hold = (_: Element) => ({ duration: reduced() ? 0 : 260 });
</script>
<div class="backdrop" class:faint aria-hidden="true">
  {#key id}
    <div class="one" in:fade out:hold><Art {id} size={96} radius={0} /></div>
  {/key}
  <div class="shade"></div>
</div>
<style>
  /* a layer of its own: scrolling over it paints nothing again */
  .backdrop { position: absolute; inset: 0; overflow: hidden; pointer-events: none; transform: translateZ(0); }
  /* one static layer: blurred once, then only moved with the sheet */
  .one { position: absolute; inset: -48px; filter: blur(44px) saturate(1.3) brightness(.75); }
  .one :global(.art) { width: 100% !important; height: 100% !important; background: none; }
  .shade { position: absolute; inset: 0; background: linear-gradient(#12121373, #121213b8 45%, #121213cc 65%, var(--bg1) 96%); }
  .faint .shade { background: linear-gradient(#121213c7, #121213d6 50%, #121213f0); }
</style>
