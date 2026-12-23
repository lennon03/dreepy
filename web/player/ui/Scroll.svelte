<script lang="ts">
  // Scroll area with Hummingbird's floating scrollbar, which takes no room in the layout.
  import { untrack, type Snippet } from "svelte";
  import { scrollMemo } from "../nav.svelte";
  // `later`: the empty frame paints first and the content mounts right after, so the click that opened the page shows at once.
  let { children, memo, later = false, x = false, fade = false, top = $bindable(0), left = $bindable(0), height = $bindable(0) }: {
    children: Snippet; memo?: string; later?: boolean; x?: boolean; /** Content fades into --theatre-bg where it goes on past an edge (edge_fade.rs). */ fade?: boolean; top?: number; left?: number; height?: number;
  } = $props();
  let ready = $state(untrack(() => !later));
  $effect(() => {
    if (ready) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const f = requestAnimationFrame(() => (t = setTimeout(() => (ready = true))));
    return () => { cancelAnimationFrame(f); clearTimeout(t); };
  });

  let el: HTMLDivElement;
  let total = $state(0);
  let busy = $state(false);
  let drag = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const track = $derived(Math.max(0, height - 8));
  const thumb = $derived(total > height ? Math.max(20, (height / total) * track) : 0);
  const pos = $derived(total > height ? (top / (total - height)) * (track - thumb) : 0);

  function wake() { busy = true; clearTimeout(timer); timer = setTimeout(() => (busy = false), 1000); }
  function onscroll() { if (!el) return; top = el.scrollTop; left = el.scrollLeft; if (memo) scrollMemo.set(memo, top); wake(); }
  export function scrollTo(y: number) { el?.scrollTo({ top: y }); }

  $effect(() => {
    const read = () => { height = el.clientHeight; total = el.scrollHeight; };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    ro.observe(el.firstElementChild!);
    read();
    return () => { ro.disconnect(); clearTimeout(timer); };
  });
  $effect(() => {
    if (!ready) return;
    const y = memo ? (scrollMemo.get(memo) ?? 0) : 0;
    untrack(() => { el.scrollTop = y; });
  });
  function down(e: PointerEvent) {
    e.preventDefault();
    const bar = e.currentTarget as HTMLElement;
    bar.setPointerCapture(e.pointerId);
    const y = e.clientY - bar.getBoundingClientRect().top;
    const grab = y >= pos && y <= pos + thumb ? y - pos : thumb / 2;
    const to = (cy: number) => { el.scrollTop = ((cy - bar.getBoundingClientRect().top - grab) / (track - thumb)) * (total - height); };
    to(e.clientY);
    drag = true;
    bar.onpointermove = (m) => to(m.clientY);
    bar.onlostpointercapture = () => { bar.onpointermove = null; drag = false; };
  }
</script>
<div class="wrap" onpointermove={wake} role="presentation">
  <div class="view" class:x bind:this={el} {onscroll}><div class="in">{#if ready}{@render children()}{/if}</div></div>
  {#if fade}
    <div class="fade up" style:opacity={Math.min(1, top / 64)}></div>
    <div class="fade down" style:opacity={Math.min(1, Math.max(0, total - height - top) / 64)}></div>
  {/if}
  {#if thumb}
    <div class="bar" class:show={busy || drag} class:drag onpointerdown={down} role="presentation">
      <div class="thumb" style:height="{thumb}px" style:transform="translateY({pos}px)"></div>
    </div>
  {/if}
</div>
<style>
  .wrap { position: relative; flex: 1; min-height: 0; min-width: 0; }
  .view { position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none; scroll-padding-block: 8px; } /* focus scrolls leave room for the focus ring */
  .view.x { overflow-x: auto; }
  .view::-webkit-scrollbar { display: none; }
  .in { min-height: 100%; position: relative; }
  .fade { position: absolute; left: 0; right: 0; height: 64px; pointer-events: none; }
  .fade.up { top: 0; background: linear-gradient(var(--theatre-bg), transparent); }
  .fade.down { bottom: 0; background: linear-gradient(transparent, var(--theatre-bg)); }
  .bar { position: absolute; top: 4px; bottom: 4px; right: 4px; width: 10px; border-radius: 5px; opacity: 0; transition: opacity .2s; }
  .bar.show { opacity: 1; }
  .bar:hover, .bar.drag { background: #2b2a2e; opacity: 1; }
  .thumb { width: 4px; margin-left: auto; border-radius: 2px; background: #686871; }
  .bar:hover .thumb, .bar.drag .thumb { width: 10px; border-radius: 5px; }
</style>
