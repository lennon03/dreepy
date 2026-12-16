<script lang="ts">
  // The preview's level slider, lying under the graphs and as wide as their plot: loud is on the left, like the volume change preview.
  // Markers: a coloured tick on the track and their name below, which jumps to that level. Mouse wheel (once focused) and arrow keys work.
  // The thumb takes the colour of the marker last passed, and its name is the one at full strength.
  interface Mark { db: number; name: string; text: string; color: string }
  let { value, min, max, step, label, text, marks = [], oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    marks?: Mark[]; oninput: (v: number) => void;
  } = $props();
  const ROW = 24; // a name is a 24 px tall target
  const NAME_MAX = 24; // a longer name is cut with an ellipsis, never the level after it
  let W = $state(600);
  const set = (v: number) => oninput(Math.min(max, Math.max(min, v)));
  const part = (db: number) => (max > min ? (max - db) / (max - min) : 0); // from the left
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

  // marks come quietest first
  const shown = $derived(marks.filter((m) => max > min && m.db >= min && m.db <= max));
  const zone = $derived(shown.findLast((m) => value >= m.db - 0.05));
  // names centred under their level and kept inside, on a lower line when they would run into each other
  const names = $derived.by(() => {
    const ends: number[] = [];
    return shown.toReversed().map((m) => { // left to right
      const half = ((Math.min(m.name.length, NAME_MAX) + 1 + m.text.length) * 6.6) / 2;
      const x = Math.min(W - half, Math.max(half, part(m.db) * W));
      let row = ends.findIndex((end) => end + 8 <= x - half);
      if (row < 0) row = ends.length;
      ends[row] = x + half;
      return { m, x, row };
    });
  });
  const rows = $derived(Math.max(1, ...names.map((n) => n.row + 1)));
</script>

<div class="s" use:wheel style:--c={zone?.color ?? "var(--primary)"}>
  <div class="track" bind:clientWidth={W}>
    {#each shown as m (m.db + m.name)}<i style:left="{part(m.db) * 100}%" style:background={m.color}></i>{/each}
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text}
      oninput={(e) => set(min + Math.round((+e.currentTarget.value - min) / step) * step)}
      onkeydown={(e) => {
        const d = { ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
  </div>
  <div class="names" style:height="{rows * ROW}px">
    {#each names as n (n.m.db + n.m.name)}
      <button class:on={n.m === zone} style:left="{n.x}px" style:top="{n.row * ROW}px" style:color={n.m.color} onclick={() => set(n.m.db)}><span class="nm" title={n.m.name.length > NAME_MAX ? n.m.name : null}>{n.m.name}</span> <small>{n.m.text}</small></button>
    {/each}
  </div>
</div>

<style>
  /* the same side margins as the plots, so a level sits right under its place in the graph */
  .s { padding: 0 24px 0 52px; }
  .track { position: relative; height: 24px; }
  input { appearance: none; position: absolute; left: -9px; top: 0; direction: rtl; width: calc(100% + 18px); height: 24px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: var(--range-track); }
  input::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-top: -9px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); } /* the app's focus ring, on the thumb */
  input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input::-moz-range-track { height: 6px; border-radius: 3px; background: var(--range-track); }
  input::-moz-range-thumb { width: 14px; height: 20px; border: 2px solid var(--c); border-radius: 6px; background: var(--text); }
  i { position: absolute; top: 4px; width: 3px; height: 16px; margin-left: -1.5px; border-radius: 1.5px; pointer-events: none; }
  .names { position: relative; margin-top: 2px; }
  button { position: absolute; transform: translateX(-50%); width: max-content; padding: 0; font-size: 12px; line-height: 24px; white-space: nowrap; }
  .nm { display: inline-block; max-width: 24ch; overflow: hidden; text-overflow: ellipsis; vertical-align: top; }
  button small { font-size: 12px; color: var(--text2); }
  button.on { font-weight: 600; }
  button:hover { text-decoration: underline; }
</style>
