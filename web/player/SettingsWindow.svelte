<script lang="ts">
  // settings.rs: a 720x700 window over the player. Nothing behind it is blocked, so the bottom bar stays usable.
  import LibrarySettings from "./LibrarySettings.svelte";
  import { nav } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import Scroll from "./ui/Scroll.svelte";

  const BAR = 72; // bottom bar and gaps, never covered
  let vw = $state(innerWidth), vh = $state(innerHeight);
  const w = $derived(Math.min(720, vw - 12));
  const h = $derived(Math.min(700, vh - BAR - 6));
  let moved = $state<{ x: number; y: number } | null>(null);
  const x = $derived(Math.max(6, Math.min(moved?.x ?? (vw - w) / 2, vw - w - 6)));
  const y = $derived(Math.max(6, Math.min(moved?.y ?? (vh - h) / 2, vh - BAR - h)));
  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const dx = e.clientX - x, dy = e.clientY - y;
    el.onpointermove = (m) => (moved = { x: m.clientX - dx, y: m.clientY - dy });
    el.onlostpointercapture = () => { el.onpointermove = null; };
  }
  const close = () => (nav.settings = null);
</script>
<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} onkeydown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); }} />
<div class="win" role="dialog" aria-label="Library settings" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px">
  <div class="title" onpointerdown={down} role="presentation"><span>Library</span><button aria-label="Close" onclick={close}><Icon name="x" size={14} /></button></div>
  <section class="panel">
    <Scroll memo="settings:library"><div class="pad"><LibrarySettings /></div></Scroll>
  </section>
</div>
<style>
  .win { position: fixed; z-index: 40; display: flex; flex-direction: column; padding: 6px; background: var(--frame); border-radius: 8px; box-shadow: 0 0 0 1px #64748b33, 0 10px 30px #000000b0; }
  .title { flex: none; display: flex; align-items: center; justify-content: space-between; height: 30px; touch-action: none; }
  .title span { padding-left: 10px; font-size: 14px; font-weight: 600; }
  .title button { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 4px; }
  .title button:hover { background: #a41717; }
  .title button:active { background: #650000; }
  section { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 6px; }
  .pad { padding: 16px; }
</style>
