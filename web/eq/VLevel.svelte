<script lang="ts">
  // A tall vertical slider (loud is up) with mouse wheel and arrow keys. Works in the caller's own units.
  // Markers: a short coloured tick on the track and their name beside it, which jumps to that level.
  // The track takes the colour of the marker last passed, and its name is the one at full strength.
  interface Mark { db: number; name: string; text: string; color: string }
  let { value, min, max, step, label, text, marks = [], oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    marks?: Mark[]; oninput: (v: number) => void;
  } = $props();
  const THUMB = 24, GAP = 16;
  let H = $state(200);
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
  const part = $derived(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0);
  // the thumb centre travels from THUMB / 2 above the bottom to THUMB / 2 below the top
  const yOf = (db: number) => H - THUMB / 2 - ((db - min) / (max - min)) * Math.max(1, H - THUMB);
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); set(value + (e.deltaY < 0 ? step : -step)); };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };

  // marks come quietest first
  const shown = $derived(marks.filter((m) => max > min && m.db >= min && m.db <= max));
  const zone = $derived(shown.findLast((m) => value >= m.db - 0.05));
  // names at least GAP apart, in order, inside the slider
  const names = $derived.by(() => {
    const a = shown.map((m) => ({ m, y: yOf(m.db), at: yOf(m.db) })).reverse(); // loudest (top) first
    const lo = GAP / 2, hi = H - GAP / 2;
    for (let i = 0; i < a.length; i++) a[i]!.y = Math.max(a[i]!.y, i ? a[i - 1]!.y + GAP : lo);
    for (let i = a.length - 1; i >= 0; i--) a[i]!.y = Math.min(a[i]!.y, i < a.length - 1 ? a[i + 1]!.y - GAP : hi);
    return a;
  });
  const thumbY = $derived(yOf(value));
</script>

<div class="v" use:wheel style:--c={zone?.color ?? "var(--primary)"} bind:clientHeight={H}>
  <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text} style:--part={part}
    oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
    onkeydown={(e) => {
      const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
      if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
    }} />
  {#each names as n (n.m.db + n.m.name)}
    {@const here = n.m === zone}
    <i class:under={Math.abs(n.at - thumbY) < 8} style:top="{n.at}px" style:background={n.m.color}></i>
    <button class:on={here} style:top="{n.y}px" style:color={n.m.color} title={`${n.m.name}, ${n.m.text}`} onclick={() => set(n.m.db)}>{n.m.name}</button>
  {/each}
</div>

<style>
  .v { position: relative; flex: 1; min-height: 0; min-width: 0; }
  input { appearance: none; position: absolute; left: 0; top: 0; writing-mode: vertical-lr; direction: rtl; width: 20px; height: 100%; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { width: 6px; border-radius: 3px; background: linear-gradient(to top, var(--c) calc(12px + var(--part) * (100% - 24px)), var(--track) 0); }
  input::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-left: -6px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 35%, transparent); }
  input::-moz-range-track { width: 6px; border-radius: 3px; background: var(--track); }
  input::-moz-range-progress { width: 6px; border-radius: 3px; background: var(--c); }
  input::-moz-range-thumb { width: 14px; height: 24px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  i { position: absolute; left: 2px; width: 16px; height: 3px; margin-top: -1.5px; border-radius: 1.5px; pointer-events: none; }
  i.under { opacity: 0; } /* the thumb is on it */
  button { position: absolute; left: 26px; right: 0; height: 16px; margin-top: -8px; padding: 0; font-size: 11px; line-height: 16px; opacity: .7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button.on { opacity: 1; font-weight: 600; }
  button:hover { opacity: 1; }
</style>
