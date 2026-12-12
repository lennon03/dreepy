<script lang="ts">
  // A large slider with a thumb, -/+ buttons and mouse wheel. Works in the caller's own units.
  // Optional markers: a coloured tick on the track each, and one row of equal buttons below that jump to them.
  // The track takes the colour of the marker last passed, and that button lights up.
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

  // marks come quietest first
  const shown = $derived(marks.filter((m) => max > min && m.db >= min && m.db <= max));
  const zone = $derived(shown.findLast((m) => value >= m.db - 0.05));
</script>

<div class="ls" use:wheel style:--c={zone?.color ?? "var(--primary)"}>
  <button class="btn step" aria-label={`Lower ${label}`} onclick={() => set(value - step)}>&minus;</button>
  <div class="track">
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part}
      oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
      onkeydown={(e) => {
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
    {#each shown as m}{@const at = (m.db - min) / (max - min)}<i class:under={Math.abs(at - part) < 0.015} style:--at={at} style:background={m.color}></i>{/each}
  </div>
  <button class="btn step" aria-label={`Raise ${label}`} onclick={() => set(value + step)}>+</button>
  <output>{text}</output>
  {#if shown.length}
    <div class="marks" role="group" aria-label="Jump to a marker">
      {#each shown as m}
        <button class:on={m === zone} style:--c={m.color} onclick={() => set(m.db)}><span>{m.name}</span><small>{m.text}</small></button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; }
  .step { width: 34px; height: 34px; font-size: 18px; }
  .track { position: relative; flex: 1; min-width: 0; }
  input { appearance: none; display: block; width: 100%; height: 34px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(to right, var(--c) calc(12px + var(--part) * (100% - 24px)), var(--track) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--c); background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 35%, transparent); }
  input::-moz-range-track { height: 10px; border-radius: 5px; background: var(--track); }
  input::-moz-range-progress { height: 10px; border-radius: 5px; background: var(--c); }
  input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--c); background: var(--text); }
  i.under { opacity: 0; } /* the thumb is on it */
  i { position: absolute; top: 50%; left: calc(12px + var(--at) * (100% - 24px)); width: 4px; height: 18px; margin: -9px 0 0 -2px; border-radius: 2px; box-shadow: 0 0 0 2px var(--bg1); pointer-events: none; }
  .marks { flex: 1 0 100%; display: flex; gap: 2px; padding: 3px; border: 1px solid var(--elev-border); border-radius: 8px; background: var(--bg2); }
  .marks button { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 8px; padding: 5px 8px; font-size: 13px; line-height: 18px; border-radius: 6px; color: var(--text2); }
  .marks button:hover { background: var(--nav-hover); color: var(--text); }
  .marks button.on { background: color-mix(in srgb, var(--c) 28%, transparent); color: var(--text); }
  .marks span { font-weight: 600; }
  .marks span::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 50%; background: var(--c); }
  small { font-size: 12px; opacity: .75; font-variant-numeric: tabular-nums; }
  /* a fixed width: the track must not change length while the number changes */
  output { flex: none; width: 96px; line-height: 34px; text-align: right; white-space: nowrap; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
</style>
