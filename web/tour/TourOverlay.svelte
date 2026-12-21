<script lang="ts">
  // The tour's overlay: the page dims, the step's element stays lit, and a card with Back / Next / Skip sits next to it.
  import Icon from "../player/ui/Icon.svelte";
  import { tour } from "./tour.svelte";

  const step = $derived(tour.step);
  let box = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  let cw = $state(0), ch = $state(0);
  let vw = $state(innerWidth), vh = $state(innerHeight);

  // where the element is, read again on each step and while the window changes
  function measure() {
    const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
    const r = el?.getBoundingClientRect();
    box = r && r.width > 0 && r.height > 0 ? { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 } : null;
  }
  $effect(() => { step; vw; vh; requestAnimationFrame(measure); });

  const GAP = 12;
  const pos = $derived.by(() => {
    if (!box) return { left: (vw - cw) / 2, top: (vh - ch) / 2 };
    const below = box.y + box.h / 2 < vh / 2;
    const top = below ? box.y + box.h + GAP : box.y - ch - GAP;
    const left = box.x + box.w / 2 - cw / 2;
    return { left: Math.max(12, Math.min(left, vw - cw - 12)), top: Math.max(12, Math.min(top, vh - ch - 12)) };
  });

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") tour.close();
    else if (e.key === "ArrowRight") tour.next();
    else if (e.key === "ArrowLeft") tour.back();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  $effect(() => { addEventListener("keydown", key, true); return () => removeEventListener("keydown", key, true); });
  const focus = (n: HTMLElement) => { n.focus(); };
</script>
<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} />
<div class="block" role="presentation"></div>
{#if box}<div class="lit" style:left="{box.x}px" style:top="{box.y}px" style:width="{box.w}px" style:height="{box.h}px"></div>
{:else}<div class="dim"></div>{/if}
<div class="elev card" class:warn={step.warn} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text"
  bind:offsetWidth={cw} bind:offsetHeight={ch} style:left="{pos.left}px" style:top="{pos.top}px">
  <div class="hd">{#if step.warn}<Icon name="alert-triangle" size={20} />{/if}<div class="sec-title" id="tour-title">{step.title}</div></div>
  <p id="tour-text">{step.text}</p>
  <div class="ft">
    <span class="n">{tour.at + 1} / {tour.steps.length}</span>
    {#if tour.at < tour.steps.length - 1}<button class="btn minimal" onclick={() => tour.close()}>Skip</button>{/if}
    {#if tour.at > 0}<button class="btn" onclick={() => tour.back()}>Back</button>{/if}
    {#key tour.at}<button class="btn primary" use:focus onclick={() => tour.next()}>{step.warn ? "I have set it" : tour.at < tour.steps.length - 1 ? "Next" : "Done"}</button>{/key}
  </div>
</div>
<style>
  .block { position: fixed; inset: 0; z-index: 90; }
  .dim { position: fixed; inset: 0; z-index: 90; background: #0000009e; pointer-events: none; }
  .lit { position: fixed; z-index: 90; border-radius: 8px; box-shadow: 0 0 0 9999px #0000009e; outline: 2px solid var(--primary); pointer-events: none; transition: all .15s; }
  .card { position: fixed; z-index: 91; width: min(360px, calc(100vw - 24px)); padding: 12px 16px 16px; border-radius: 8px; box-shadow: var(--shadow-md); color: var(--text); }
  .card.warn { width: min(480px, calc(100vw - 24px)); padding: 20px 24px 24px; border-color: var(--error); }
  .hd { display: flex; align-items: center; gap: 8px; }
  .warn .hd { color: var(--error); }
  .warn .sec-title { font-size: 20px; line-height: 28px; }
  p { margin: 6px 0 16px; font-size: 14px; line-height: 20px; }
  .warn p { font-size: 15px; line-height: 22px; }
  .ft { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
  .n { margin-right: auto; font-size: 12px; color: var(--text2); font-variant-numeric: tabular-nums; }
</style>
