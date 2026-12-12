<script lang="ts">
  // A large slider with a thumb, -/+ buttons and mouse wheel. Works in the caller's own units.
  // Optional markers: a coloured tick on the track and a button under it, moved to a lower row when they would overlap.
  interface Mark { db: number; name: string; text: string; color: string }
  let { value, min, max, step, label, text, marks = [], oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    marks?: Mark[]; oninput: (v: number) => void;
  } = $props();
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
  const part = $derived(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0);
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); set(value + (e.deltaY < 0 ? step : -step)); };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };

  const ROW = 44, GAP = 4;
  let width = $state(0);
  let widths = $state<number[]>([]);
  // marks come quietest first; each takes the highest row with room
  const placed = $derived.by(() => {
    const ends: number[] = [];
    return marks.flatMap((m, i) => {
      if (!(max > min) || m.db < min || m.db > max) return [];
      const w = widths[i] ?? 0;
      const x = 12 + ((m.db - min) / (max - min)) * Math.max(0, width - 24); // centre of the 24px thumb
      const left = Math.max(0, Math.min(x - w / 2, width - w));
      let row = ends.findIndex((end) => end + GAP <= left);
      if (row < 0) row = ends.length;
      ends[row] = left + w;
      return [{ ...m, i, x, left, row }];
    });
  });
  const rows = $derived(placed.reduce((n, m) => Math.max(n, m.row + 1), 0));
</script>

<div class="ls" use:wheel>
  <button class="btn step" aria-label={`Lower ${label}`} onclick={() => set(value - step)}>&minus;</button>
  <div class="track" bind:clientWidth={width}>
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part}
      oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
      onkeydown={(e) => {
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
    {#if rows}
      <div class="marks" style:height="{rows * ROW}px">
        {#each placed as m}
          <i style:left="{m.x}px" style:height="{10 + m.row * ROW}px" style:background={m.color}></i>
          <button bind:offsetWidth={widths[m.i]} class:on={Math.abs(value - m.db) < 0.05} style:left="{m.left}px" style:top="{m.row * ROW}px" style:--c={m.color} onclick={() => set(m.db)}>
            {m.name}<small>{m.text}</small>
          </button>
        {/each}
      </div>
    {/if}
  </div>
  <button class="btn step" aria-label={`Raise ${label}`} onclick={() => set(value + step)}>+</button>
  <output>{text}</output>
</div>

<style>
  .ls { display: flex; align-items: flex-start; gap: 10px; width: 100%; }
  .step { width: 34px; height: 34px; font-size: 18px; }
  .track { flex: 1; min-width: 0; }
  input { appearance: none; display: block; width: 100%; height: 34px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(to right, var(--primary) calc(var(--part) * 100%), var(--track) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  input::-moz-range-track { height: 10px; border-radius: 5px; background: var(--track); }
  input::-moz-range-progress { height: 10px; border-radius: 5px; background: var(--primary); }
  input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--primary); background: var(--text); }
  .marks { position: relative; margin-top: 4px; }
  i { position: absolute; top: -10px; width: 2px; margin-left: -1px; pointer-events: none; }
  .marks button { position: absolute; display: flex; flex-direction: column; align-items: center; padding: 2px 8px; white-space: nowrap; font-size: 13px; line-height: 17px; font-weight: 600;
    border: 1px solid var(--c); border-radius: 6px; background: var(--bg2); color: var(--c); }
  .marks button.on { background: var(--c); color: #101014; }
  small { font-size: 11px; font-weight: 400; }
  /* a fixed width: the track must not change length while the number changes */
  output { flex: none; width: 96px; line-height: 34px; text-align: right; white-space: nowrap; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
</style>
