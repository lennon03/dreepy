<script lang="ts">
  // Plain track and fill, no thumb, as in Hummingbird. Works in the caller's own units.
  // log: the track is spread by ratio (min above 0), for very wide ranges; the arrows still move by `step`.
  let { value, min = 0, max = 1, step = 0.01, label, text, disabled = false, vertical = false, log = false, oninput, onrelease }: {
    value: number; min?: number; max?: number; step?: number; label: string; text?: string;
    disabled?: boolean; vertical?: boolean; log?: boolean; oninput: (v: number) => void; onrelease?: () => void;
  } = $props();
  let el: HTMLDivElement;
  const partOf = (v: number) => (log ? Math.log(Math.max(v, min) / min) / Math.log(max / min) : (v - min) / (max - min));
  const valueAt = (f: number) => (log ? min * (max / min) ** f : min + f * (max - min));
  const part = $derived(max > min ? Math.min(1, Math.max(0, partOf(value))) : 0);
  const set = (v: number) => oninput(Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step)));
  function at(e: PointerEvent) {
    const r = el.getBoundingClientRect();
    const f = vertical ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
    set(valueAt(Math.min(1, Math.max(0, f))));
  }
  function down(e: PointerEvent) {
    if (disabled || e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    at(e);
  }
  function key(e: KeyboardEvent) {
    if (disabled) return;
    const big = (s: number) => (log ? value * ((max / min) ** (s / 10) - 1) : (s * (max - min)) / 10);
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big(1), PageDown: big(-1) }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    set(value + d);
    onrelease?.();
  }
</script>
<div bind:this={el} class="slider" class:vertical class:disabled role="slider" tabindex={disabled ? -1 : 0} aria-label={label}
  aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text} aria-disabled={disabled}
  onpointerdown={down} onpointermove={(e) => { if (el.hasPointerCapture(e.pointerId)) at(e); }} onlostpointercapture={() => onrelease?.()} onkeydown={key}>
  <div class="track"><div class="fill" style={vertical ? `height:${part * 100}%` : `width:${part * 100}%`}></div></div>
</div>
<style>
  .slider { width: 100%; padding: 4px 0; margin: -4px 0; cursor: pointer; touch-action: none; }
  .track { height: 6px; border-radius: 3px; background: var(--track); overflow: hidden; }
  .fill { height: 100%; background: var(--primary); }
  .vertical { width: 14px; height: 100%; padding: 0 4px; margin: 0; }
  .vertical .track { width: 6px; height: 100%; display: flex; align-items: flex-end; }
  .vertical .fill { width: 100%; }
  .disabled { cursor: default; }
</style>
