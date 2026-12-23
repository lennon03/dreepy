<script lang="ts">
  // The head you turn: drag it (or use the arrow keys) and the sound stays where it was in the room. Or the same the other way round: the
  // head stays and you drag the sound around it. Shown while head turning is on.
  import { FRONT, moveSound, poseName, soundFrom, soundName, type HeadPose, type SoundFrom } from "../../../shared/spatial/head-pose";
  import { headUi, turnTo } from "../../core";
  import { nav } from "../nav.svelte";
  import Seg from "../ui/Seg.svelte";

  const PER_PIXEL = 0.8, STEP = 10; // degrees
  let canvas = $state<HTMLCanvasElement>();
  let pad = $state.raw<{ show(p: HeadPose, sound: boolean): void; dispose(): void } | null>(null);
  let failed = $state(false), dragging = $state(false);
  let from: { x: number; y: number; id: number; way: number } | null = null;
  const sound = $derived(nav.ui.headView === "sound");
  // where the sound was last asked to be, and the pose that gave: kept, or a height the head cannot reach at one side would be lost there
  let asked: { pose: HeadPose; want: SoundFrom } | null = null;
  const wanted = () => (asked && asked.pose.yaw === headUi.pose.yaw && asked.pose.pitch === headUi.pose.pitch ? asked.want : soundFrom(headUi.pose));
  function shift(daz: number, del: number) {
    const next = moveSound(headUi.pose, wanted(), daz, del);
    turnTo(next.pose);
    asked = { pose: headUi.pose, want: next.want };
  }
  const name = $derived(sound ? soundName(soundFrom(headUi.pose)) : poseName(headUi.pose));

  $effect(() => {
    const el = canvas;
    if (!el) return;
    let gone = false, made: typeof pad = null;
    import("./headPad").then((m) => { if (gone) return; try { pad = made = m.mount(el); } catch { failed = true; } }, () => { failed = true; });
    return () => { gone = true; made?.dispose(); pad = null; };
  });
  $effect(() => { pad?.show({ yaw: headUi.pose.yaw, pitch: headUi.pose.pitch }, sound); });

  function down(e: PointerEvent) {
    if (e.button || from) return;
    // a sound behind goes the other way on the screen: it follows the finger from where it is taken
    from = { x: e.clientX, y: e.clientY, id: e.pointerId, way: sound && Math.abs(wanted().az) > 90 ? -1 : 1 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
  }
  function move(e: PointerEvent) {
    if (from?.id !== e.pointerId) return;
    const dx = (e.clientX - from.x) * PER_PIXEL, dy = (from.y - e.clientY) * PER_PIXEL;
    if (sound) shift(dx * from.way, dy);
    else turnTo({ yaw: headUi.pose.yaw + dx, pitch: headUi.pose.pitch + dy });
    from.x = e.clientX; from.y = e.clientY;
  }
  function up(e: PointerEvent) { if (from?.id === e.pointerId) { from = null; dragging = false; } }
  const keys: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
  function key(e: KeyboardEvent) {
    const by = !e.ctrlKey && !e.metaKey && !e.altKey && keys[e.key];
    if (!by && e.key !== "0" && e.key !== "Home") return;
    e.preventDefault(); e.stopPropagation();
    if (!by) turnTo(FRONT);
    else if (sound) shift(by[0], by[1]);
    else turnTo({ yaw: headUi.pose.yaw + by[0], pitch: headUi.pose.pitch + by[1] });
  }
</script>

<div class="pad">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="turn" class:dragging tabindex="0" role="application" aria-label={sound ? `${name}. Drag it or use the arrow keys to move it, 0 puts it in front` : `Your head, ${name}. Drag it or use the arrow keys to turn it, 0 faces front`}
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} ondblclick={() => turnTo(FRONT)} onkeydown={key}><canvas bind:this={canvas}></canvas></div>
  {#if failed}<p>The head cannot be drawn here. The arrow keys still work.</p>{/if}
  <div class="say">
    <div class="way"><Seg label="Turn" value={nav.ui.headView} options={[{ id: "head", label: "Head" }, { id: "sound", label: "Sound" }]} onpick={(v) => (nav.ui.headView = v)} /></div>
    <span role="status">{headUi.error || name}</span>
    {#if headUi.pose.yaw || headUi.pose.pitch}<button class="btn sm" onclick={() => turnTo(FRONT)}>Front</button>{/if}</div>
</div>

<style>
  /* a strip of its own under the room: over the picture it would lie on the speakers' names and the controls */
  .pad { flex: none; display: flex; align-items: center; justify-content: center; gap: 16px; padding: 6px 12px 8px; font-size: 12px; line-height: 16px; color: var(--text2); transition: opacity .4s; }
  .turn { width: 150px; height: 104px; cursor: grab; touch-action: none; border-radius: 8px; }
  .turn.dragging { cursor: grabbing; }
  canvas { display: block; width: 100%; height: 100%; }
  .say { display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 6px; width: 160px; min-height: 98px; }
  .way { align-self: stretch; }
  p { margin: 0; max-width: 200px; }
</style>
