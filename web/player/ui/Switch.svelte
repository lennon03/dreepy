<script lang="ts">
  // The one on / off control of the settings (UI V2 G2). It sits at the right end of its row; the row's text is the label.
  // A (recommended): T3's switch, a 30 x 18 track with a 14 px round thumb, --primary when on, in a 24 px tall target.
  // B: the app's check box in the same place. Space and Enter press it (a native button / check box).
  import { variant } from "../../dev/variants.svelte";
  import { thumbTo } from "../../motion";

  let { checked, label, onchange, disabled = false, title }: {
    checked: boolean; label: string; onchange: (on: boolean) => void; disabled?: boolean; title?: string;
  } = $props();
  // Motion: the thumb slides on a spring when the switch changes.
  let thumb = $state<HTMLElement>();
  $effect(() => { if (thumb) thumbTo(thumb, checked); });
</script>

{#if variant("G2") === "B"}
  <label class="hit"><input class="check" type="checkbox" aria-label={label} {title} {checked} {disabled} onchange={(e) => onchange(e.currentTarget.checked)}
    onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.click(); } }} /></label>
{:else}
  <button class="sw" class:on={checked} role="switch" aria-checked={checked} aria-label={label} {title} {disabled} onclick={() => onchange(!checked)}><span class="track"><span class="thumb" bind:this={thumb}></span></span></button>
{/if}

<style>
  .hit, .sw { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 24px; }
  .hit { width: 24px; cursor: pointer; } /* a 24 px target round the 20 px box */
  .sw { width: 30px; padding: 0; border-radius: 9px; cursor: pointer; }
  .track { display: flex; align-items: center; width: 30px; height: 18px; padding: 2px; border-radius: 9px; background: var(--range-track); transition: background-color .2s; }
  .thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--text2); box-shadow: 0 1px 2px #0006; transition: background-color .15s; }
  .sw:hover .track { background: var(--control-border-hover); }
  .on .track { background: var(--primary); }
  .on:hover .track { background: var(--primary-hover); }
  .on .thumb { background: var(--text); }
  /* the A5 ring round the track, not the taller target */
  .sw:focus-visible { outline: none; }
  .sw:focus-visible .track { outline: 2px solid var(--toggled); outline-offset: 2px; }
  .sw:disabled { cursor: default; opacity: .6; }
</style>
