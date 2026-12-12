<script lang="ts">
  // A large slider with a thumb, -/+ buttons and mouse wheel. Works in the caller's own units.
  let { value, min, max, step, label, text, oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string; oninput: (v: number) => void;
  } = $props();
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
  const part = $derived(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0);
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); set(value + (e.deltaY < 0 ? step : -step)); };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };
</script>

<div class="ls" use:wheel>
  <button class="btn step" aria-label={`Lower ${label}`} onclick={() => set(value - step)}>&minus;</button>
  <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part}
    oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
    onkeydown={(e) => {
      const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
      if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
    }} />
  <button class="btn step" aria-label={`Raise ${label}`} onclick={() => set(value + step)}>+</button>
  <output>{text}</output>
</div>

<style>
  .ls { display: flex; align-items: center; gap: 10px; width: 100%; }
  .step { width: 34px; height: 34px; font-size: 18px; }
  input { appearance: none; flex: 1; min-width: 0; height: 34px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(to right, var(--primary) calc(var(--part) * 100%), var(--track) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  input::-moz-range-track { height: 10px; border-radius: 5px; background: var(--track); }
  input::-moz-range-progress { height: 10px; border-radius: 5px; background: var(--primary); }
  input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  output { min-width: 76px; text-align: right; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
</style>
