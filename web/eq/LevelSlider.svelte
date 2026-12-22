<script lang="ts">
  // A large slider with a thumb, -/+ buttons and mouse wheel (once focused). Works in the caller's own units; low is on the left, high on the right.
  let { value, min, max, step, label, text, marks = [], limit = max, oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    marks?: { value: number; name: string; color: string }[]; // ticks on the track, in the slider's own units
    limit?: number; // the highest it goes now: the track past it is dimmed

    oninput: (v: number) => void;
  } = $props();
  const set = (v: number) => oninput(Math.min(max, limit, Math.max(min, v)));
  const part = $derived(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0);
  const lim = $derived(max > min ? Math.min(1, Math.max(0, (limit - min) / (max - min))) : 1);
  const ROW = 18;
  let W = $state(600);
  // names centred under their tick and kept inside, on a lower line when they would run into each other
  const shown = $derived.by(() => {
    const ends: number[] = [];
    return marks.filter((m) => max > min && m.value >= min && m.value <= max).sort((a, b) => a.value - b.value).map((m) => {
      const f = (m.value - min) / (max - min), at = 12 + f * (W - 24), half = Math.min(m.name.length, 20) * 3.4;
      const x = Math.min(W - half, Math.max(half, at));
      let row = ends.findIndex((end) => end + 8 <= x - half);
      if (row < 0) row = ends.length;
      ends[row] = x + half;
      return { ...m, at, x, row };
    });
  });
  const rows = $derived(Math.max(0, ...shown.map((m) => m.row + 1)));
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

<div class="ls" class:marked={marks.length > 0} use:wheel>
  <button class="btn step" aria-label={`Lower ${label}`} onclick={() => set(value - step)}>&minus;</button>
  <div class="track" bind:clientWidth={W} style:margin-bottom={rows ? `${rows * ROW + 6}px` : null}>
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part} style:--lim={lim}
      oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
      onkeydown={(e) => {
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
    {#each shown as m (m.name + m.value)}
      <i style:left="{m.at}px" style:background={m.color}></i>
      <button class="mk" style:left="{m.x}px" style:top="{32 + m.row * ROW}px" style:color={m.color} disabled={m.value > limit + 0.5} title={m.name} aria-label={`Go to ${m.name}`} onclick={() => set(m.value)}>{m.name}</button>
    {/each}
  </div>
  <button class="btn step" aria-label={`Raise ${label}`} onclick={() => set(value + step)}>+</button>
  <output>{text}</output>
</div>

<style>
  .ls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; }
  /* marker ticks under the thumb's travel (12 px in from each end), their names below */
  i { position: absolute; top: 25px; width: 2px; height: 7px; margin-left: -1px; pointer-events: none; }
  .mk { position: absolute; transform: translateX(-50%); max-width: 20ch; height: 18px; padding: 0; overflow: hidden; text-overflow: ellipsis; font-size: 12px; line-height: 18px; white-space: nowrap; }
  .mk:hover { text-decoration: underline; }
  .mk:disabled { opacity: .5; text-decoration: none; }
  .step { width: 34px; height: 34px; font-size: 16px; }
  .track { position: relative; flex: 1; min-width: 0; }
  input { appearance: none; display: block; width: 100%; height: 34px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(to right, var(--primary) calc(12px + var(--part) * (100% - 24px)), var(--range-track) 0, var(--range-track) calc(12px + var(--lim) * (100% - 24px)), var(--bg3) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); } /* the app's focus ring, on the thumb */
  input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input::-moz-range-track { height: 10px; border-radius: 5px; background: var(--range-track); }
  input::-moz-range-progress { height: 10px; border-radius: 5px; background: var(--primary); }
  input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  /* a fixed width: the track must not change length while the number changes */
  output { flex: none; width: 96px; line-height: 34px; text-align: right; white-space: nowrap; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
  /* narrow: the track gets a line of its own, the buttons and the number go under it */
  .marked { align-items: flex-start; }
  @media (max-width: 700px) {
    .marked .track { order: -1; flex: 1 0 100%; }
    .marked output { width: auto; flex: 1; }
  }
</style>
