<script lang="ts">
  // The head you turn: drag it (or use the arrow keys) and the sound stays where it was in the room. Shown while head turning is on.
  import { FRONT, poseName } from "../../../shared/spatial/head-pose";
  import { headUi, turnTo } from "../../core";

  const PER_PIXEL = 0.8, STEP = 10; // degrees
  let canvas = $state<HTMLCanvasElement>();
  let pad = $state.raw<{ show(p: typeof FRONT): void; dispose(): void } | null>(null);
  let failed = $state(false), dragging = $state(false);
  let from: { x: number; y: number; id: number } | null = null;

  $effect(() => {
    const el = canvas;
    if (!el) return;
    let gone = false, made: typeof pad = null;
    import("./headPad").then((m) => { if (gone) return; try { pad = made = m.mount(el); } catch { failed = true; } }, () => { failed = true; });
    return () => { gone = true; made?.dispose(); pad = null; };
  });
  $effect(() => { pad?.show({ yaw: headUi.pose.yaw, pitch: headUi.pose.pitch }); });

  function down(e: PointerEvent) {
    if (e.button || from) return;
    from = { x: e.clientX, y: e.clientY, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
  }
  function move(e: PointerEvent) {
    if (from?.id !== e.pointerId) return;
    turnTo({ yaw: headUi.pose.yaw + (e.clientX - from.x) * PER_PIXEL, pitch: headUi.pose.pitch - (e.clientY - from.y) * PER_PIXEL });
    from.x = e.clientX; from.y = e.clientY;
  }
  function up(e: PointerEvent) { if (from?.id === e.pointerId) { from = null; dragging = false; } }
  const keys: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
  function key(e: KeyboardEvent) {
    const by = !e.ctrlKey && !e.metaKey && !e.altKey && keys[e.key];
    if (!by && e.key !== "0" && e.key !== "Home") return;
    e.preventDefault(); e.stopPropagation();
    turnTo(by ? { yaw: headUi.pose.yaw + by[0], pitch: headUi.pose.pitch + by[1] } : FRONT);
  }
</script>

<div class="pad">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="turn" class:dragging tabindex="0" role="application" aria-label="Your head, {poseName(headUi.pose)}. Drag it or use the arrow keys to turn it, 0 faces front"
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} ondblclick={() => turnTo(FRONT)} onkeydown={key}><canvas bind:this={canvas}></canvas></div>
  {#if failed}<p>The head cannot be drawn here. The arrow keys still turn it.</p>{/if}
  <div class="say"><span role="status">{headUi.error || poseName(headUi.pose)}</span>
    {#if headUi.pose.yaw || headUi.pose.pitch}<button class="btn sm" onclick={() => turnTo(FRONT)}>Front</button>{/if}</div>
</div>

<style>
  /* a strip of its own under the room: over the picture it would lie on the speakers' names and the controls */
  .pad { flex: none; display: flex; align-items: center; justify-content: center; gap: 16px; padding: 6px 12px 8px; font-size: 12px; line-height: 16px; color: var(--text2); transition: opacity .4s; }
  .turn { width: 150px; height: 104px; cursor: grab; touch-action: none; border-radius: 8px; }
  .turn.dragging { cursor: grabbing; }
  canvas { display: block; width: 100%; height: 100%; }
  .say { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 6px; width: 130px; min-height: 52px; }
  p { margin: 0; max-width: 200px; }
</style>
