<script lang="ts">
  // A tall vertical slider (loud is up) with mouse wheel and arrow keys. Works in the caller's own units.
  // Markers: a number on the left, a short coloured tick on the track, and their name on the right, which jumps to that level.
  // The thumb takes the colour of the marker last passed, and its name is the one at full strength.
  interface Mark { db: number; name: string; text: string; short: string; color: string }
  let { value, min, max, step, label, text, marks = [], oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    marks?: Mark[]; oninput: (v: number) => void;
  } = $props();
  const THUMB = 24, LINE = 13, MAXH = LINE * 2;
  let H = $state(200);
  let heights = $state<Record<string, number>>({}); // real height of each name, by key
  const key = (m: Mark) => m.db + m.name;
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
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
  // names centred on their level, never overlapping (by their real heights), in order, inside the slider
  const names = $derived.by(() => {
    const a = shown.map((m) => ({ m, h: Math.min(MAXH, heights[key(m)] ?? LINE), y: yOf(m.db), at: yOf(m.db) })).reverse(); // loudest (top) first
    for (let i = 0; i < a.length; i++) a[i]!.y = Math.max(a[i]!.y, i ? a[i - 1]!.y + (a[i - 1]!.h + a[i]!.h) / 2 : a[i]!.h / 2);
    for (let i = a.length - 1; i >= 0; i--) a[i]!.y = Math.min(a[i]!.y, i < a.length - 1 ? a[i + 1]!.y - (a[i + 1]!.h + a[i]!.h) / 2 : H - a[i]!.h / 2);
    return a;
  });
  const thumbY = $derived(yOf(value));
  // reports the rendered height of a name, so wrapped names get the room they need
  const measure = (n: HTMLElement, k: string) => {
    const ro = new ResizeObserver(() => { const h = n.offsetHeight; if (heights[k] !== h) heights[k] = h; });
    ro.observe(n);
    return { destroy: () => ro.disconnect() };
  };
</script>

<div class="v" use:wheel style:--c={zone?.color ?? "var(--primary)"} bind:clientHeight={H}>
  <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text}
    oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
    onkeydown={(e) => {
      const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
      if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
    }} />
  {#each names as n (key(n.m))}
    {@const here = n.m === zone}
    <i class:under={Math.abs(n.at - thumbY) < 8} style:top="{n.at}px" style:background={n.m.color}></i>
    <span class="num" style:top="{n.y}px">{n.m.short}</span>
    <button class:on={here} style:top="{n.y}px" style:color={n.m.color} title={`${n.m.name}, ${n.m.text}`} use:measure={key(n.m)} onclick={() => set(n.m.db)}>{n.m.name}</button>
  {/each}
</div>

<style>
  .v { position: relative; flex: 1; min-height: 0; min-width: 0; }
  input { appearance: none; position: absolute; left: 28px; top: 0; writing-mode: vertical-lr; direction: rtl; width: 20px; height: 100%; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { width: 6px; border-radius: 3px; background: var(--track); }
  input::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-left: -6px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 35%, transparent); }
  input::-moz-range-track { width: 6px; border-radius: 3px; background: var(--track); }
  input::-moz-range-thumb { width: 14px; height: 24px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  i { position: absolute; left: 30px; width: 16px; height: 3px; margin-top: -1.5px; border-radius: 1.5px; pointer-events: none; }
  i.under { opacity: 0; } /* the thumb is on it */
  .num { position: absolute; left: 0; width: 24px; transform: translateY(-50%); text-align: right; font-size: 11px; line-height: 13px; font-variant-numeric: tabular-nums; color: var(--text2); opacity: .8; pointer-events: none; }
  button { position: absolute; left: 54px; right: 0; transform: translateY(-50%); padding: 0; text-align: left; font-size: 11px; line-height: 13px; opacity: .7; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  button.on { opacity: 1; font-weight: 600; }
  button:hover { opacity: 1; }
</style>
