<script lang="ts">
  // A handle at the right edge of a long list: drag it to run through the list, a bubble says where (Auxio's letter).
  // It takes the list's scrolling element from its scroll events, so it works with every list (VirtualList, AlbumGrid).
  import type { Snippet } from "svelte";
  let { count, label, children }: { count: number; label: (i: number) => string; children: Snippet } = $props();
  const THUMB = 48;
  let box: HTMLDivElement, thumb: HTMLDivElement, bubble: HTMLDivElement;
  let list: HTMLElement | null = null, max = 0, run = 0;
  let long = $state(false), show = $state(false), drag = $state(false), text = $state("");
  let hide: ReturnType<typeof setTimeout> | undefined;

  const at = (f: number) => `translateY(${f * run}px)`;
  function onscroll(e: Event) {
    list = e.target as HTMLElement;
    if (drag) return;
    max = list.scrollHeight - list.clientHeight;
    run = list.clientHeight - THUMB - 8 - (parseFloat(getComputedStyle(box).getPropertyValue("--under")) || 0); // not under the floating bars
    long = list.scrollHeight > list.clientHeight * 4;
    if (!long) return;
    thumb.style.transform = at(list.scrollTop / max);
    show = true;
    clearTimeout(hide);
    hide = setTimeout(() => (show = false), 1200);
  }
  $effect(() => {
    box.addEventListener("scroll", onscroll, true); // scroll does not bubble: caught on the way down
    return () => { box.removeEventListener("scroll", onscroll, true); clearTimeout(hide); };
  });
  let top = 0, grab = 0;
  function down(e: PointerEvent) {
    if (!list) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    top = box.getBoundingClientRect().top + 4;
    grab = e.clientY - thumb.getBoundingClientRect().top;
    drag = true;
    clearTimeout(hide);
    move(e);
  }
  function move(e: PointerEvent) {
    if (!drag || !list) return;
    const f = Math.min(1, Math.max(0, (e.clientY - top - grab) / run));
    list.scrollTop = f * max;
    thumb.style.transform = at(f);
    bubble.style.transform = `translateY(${Math.max(0, f * run - 8)}px)`;
    text = label(Math.round(f * (count - 1)));
  }
  function up() {
    if (!drag) return;
    drag = false;
    hide = setTimeout(() => (show = false), 1200);
  }
</script>
<div class="fast" bind:this={box}>
  {@render children()}
  <div class="thumb noswipe" class:show={long && (show || drag)} class:drag bind:this={thumb} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="presentation"><span></span></div>
  <div class="bubble" class:show={drag && !!text} bind:this={bubble}>{text}</div>
</div>
<style>
  .fast { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .fast :global(.bar) { display: none; } /* this handle stands in for the thin scrollbar */
  .thumb { position: absolute; top: 4px; right: 0; width: 28px; height: 48px; display: flex; justify-content: flex-end; align-items: center; padding-right: 4px; touch-action: none; opacity: 0; pointer-events: none; transition: opacity .2s; }
  .thumb span { width: 5px; height: 100%; border-radius: 3px; background: #686871; }
  .thumb.drag span { background: var(--primary); }
  .thumb.show { opacity: 1; pointer-events: auto; }
  .bubble { position: absolute; top: 4px; right: 36px; min-width: 64px; height: 64px; display: flex; align-items: center; justify-content: center; padding: 0 10px; border-radius: 16px; background: var(--primary); color: var(--primary-text); font-size: 26px; font-weight: 700; white-space: nowrap; opacity: 0; scale: .6; transform-origin: right; transition: opacity .15s, scale .15s; pointer-events: none; }
  .bubble.show { opacity: 1; scale: 1; }
  @media (prefers-reduced-motion: reduce) { .thumb, .bubble { transition: none; } }
</style>
