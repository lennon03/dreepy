<script lang="ts">
  // A large slider with a thumb, -/+ buttons and mouse wheel (once focused). Works in the caller's own units.
  let { value, min, max, step, label, text, flip = false, marks = [], oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string; flip?: boolean; // flip: the high end is on the left
    marks?: { value: number; name: string; color: string }[]; // ticks on the track, in the slider's own units

    oninput: (v: number) => void;
  } = $props();
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
  const part = $derived(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0);
  const shown = $derived(marks.filter((m) => max > min && m.value >= min && m.value <= max).map((m) => ({ ...m, f: (m.value - min) / (max - min) })));
  const wheel = (n: HTMLElement) => {
    // only once the slider has focus (clicked or reached with Tab): a wheel that merely passes over it while
    // the page scrolls must scroll the page, not change the volume
    const f = (e: WheelEvent) => {
      if (!n.contains(document.activeElement)) return;
      e.preventDefault(); set(value + (e.deltaY < 0 ? step : -step));
    };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };
</script>

<div class="ls" class:flip use:wheel>
  <button class="btn step" aria-label={`Lower ${label}`} onclick={() => set(value - step)}>&minus;</button>
  <div class="track">
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part}
      oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
      onkeydown={(e) => {
        const d = { ArrowRight: flip ? -step : step, ArrowUp: step, ArrowLeft: flip ? step : -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
    {#each shown as m (m.name)}
      <button class="mk" style:--f={flip ? 1 - m.f : m.f} style:--c={m.color} title={m.name} aria-label={`Go to ${m.name}`} onclick={() => set(m.value)}><i></i><span>{m.name}</span></button>
    {/each}
  </div>
  <button class="btn step" aria-label={`Raise ${label}`} onclick={() => set(value + step)}>+</button>
  <output>{text}</output>
</div>

<style>
  .ls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; }
  .flip input { direction: rtl; }
  .flip input::-webkit-slider-runnable-track { background: linear-gradient(to left, var(--primary) calc(12px + var(--part) * (100% - 24px)), var(--range-track) 0); }
  .flip .track { order: 1; } .flip .step:first-child { order: 2; } .flip output { order: 3; } /* + on the left, − on the right */
  /* marker ticks: under the thumb's travel (12 px in from each end) */
  .mk { position: absolute; top: 26px; left: calc(12px + var(--f) * (100% - 24px)); transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; min-width: 24px; min-height: 24px; padding: 0; font-size: 12px; color: var(--c); white-space: nowrap; }
  .mk i { width: 2px; height: 8px; background: var(--c); }
  .ls:has(.mk) .track { margin-bottom: 26px; }
  .step { width: 34px; height: 34px; font-size: 16px; }
  .track { position: relative; flex: 1; min-width: 0; }
  input { appearance: none; display: block; width: 100%; height: 34px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(to right, var(--primary) calc(12px + var(--part) * (100% - 24px)), var(--range-track) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); } /* the app's focus ring, on the thumb */
  input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input::-moz-range-track { height: 10px; border-radius: 5px; background: var(--range-track); }
  input::-moz-range-progress { height: 10px; border-radius: 5px; background: var(--primary); }
  input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  /* a fixed width: the track must not change length while the number changes */
  output { flex: none; width: 96px; line-height: 34px; text-align: right; white-space: nowrap; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
