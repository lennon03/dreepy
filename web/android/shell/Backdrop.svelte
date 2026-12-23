<script lang="ts">
  // The cover's colours behind Now Playing, fading into the page: a blurred, dimmed copy, so text stays readable on any cover.
  import Art from "../../player/ui/Art.svelte";
  import { fade } from "../../motion";
  let { id }: { id: number | null } = $props();
</script>
<div class="backdrop" aria-hidden="true">
  {#key id}
    <div class="one" transition:fade><Art {id} size={96} radius={0} /></div>
  {/key}
  <div class="shade"></div>
</div>
<style>
  .backdrop { position: absolute; inset: 0; overflow: hidden; }
  /* one static layer: blurred once, then only moved with the sheet */
  .one { position: absolute; inset: -48px; filter: blur(44px) saturate(1.3) brightness(.75); }
  .one :global(.art) { width: 100% !important; height: 100% !important; background: none; }
  .shade { position: absolute; inset: 0; background: linear-gradient(#12121373, #121213b8 45%, #121213cc 65%, var(--bg1) 96%); }
</style>
