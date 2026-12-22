<script lang="ts">
  // The preview's level slider, as wide as the plot over it (`left`, `right`): quiet is on the left, loud on the right, like the volume change preview.
  // Markers: a tick on the track and their name below, which jumps to that level. At most two rows of names (graphScale.ts); a marker whose name does not fit
  // keeps its tick, which does the same: a click or tap on it, or Tab to it and press Enter. Mouse wheel (once focused) and arrow keys work.
  import { fitNames, nameCut, passedMark } from "./graphScale";

  interface Mark { db: number; name: string; text: string }
  let { value, min, max, limit = max, step, label, text, marks = [], left = 0, right = 0, oninput }: {
    value: number; min: number; max: number; step: number; label: string; text: string;
    limit?: number; // the highest it goes, when the axis runs on past it
    marks?: Mark[]; left?: number; right?: number; oninput: (v: number) => void;
  } = $props();
  const ROW = 24; // a name is a 24 px tall target
  let W = $state(600); // the whole width, margins and all
  const clamped = (v: number) => Math.min(max, limit, Math.max(min, v));
  const set = (v: number) => oninput(clamped(v));
  const part = (db: number) => (max > min ? (db - min) / (max - min) : 0); // from the left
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
  const zone = $derived(passedMark(shown.map((m) => m.db), value));
  const px = (db: number) => left + part(db) * (W - left - right);
  const names = $derived(fitNames(shown.map((m) => ({ name: m.name, at: px(m.db) })), zone, Math.max(0, left - 8), W, nameCut(W)));
  const byMark = $derived(shown.map((m, i) => ({ m, n: names.find((n) => n.i === i) })));
  const rows = $derived(Math.max(1, ...names.map((n) => n.row + 1)));
  // the tick under the pointer: a press on the track that does not drag jumps to it exactly
  let downX = 0, reach = 7;
  const tickAt = (e: MouseEvent) => {
    const at = e.clientX - (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect().left + left;
    return shown.map((m) => ({ m, off: Math.abs(px(m.db) - at) })).filter((c) => c.off <= reach).sort((a, b) => a.off - b.off)[0]?.m;
  };
</script>

<div class="s" use:wheel bind:clientWidth={W}>
  <div class="track" style:margin="0 {right}px 0 {left}px">
    {#each shown as m (m.db + m.name)}<i style:left="{part(m.db) * 100}%"></i>{/each}
    <input type="range" {min} {max} step="any" {value} aria-label={label} aria-valuetext={text}
      oninput={(e) => { const v = min + Math.round((+e.currentTarget.value - min) / step) * step; if (v > limit) e.currentTarget.value = String(limit); set(v); }}
      onpointerdown={(e) => { downX = e.clientX; reach = e.pointerType === "mouse" ? 7 : 12; }}
      onpointermove={(e) => { if (e.pointerType === "mouse") { const m = tickAt(e); e.currentTarget.title = m ? `${m.name} ${m.text}` : ""; } }}
      onpointerup={(e) => { const m = Math.abs(e.clientX - downX) < 4 ? tickAt(e) : undefined; if (m) set(m.db); }}
      onkeydown={(e) => {
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
        if (d !== undefined) { e.preventDefault(); e.stopPropagation(); set(value + d); }
      }} />
  </div>
  <div class="names" style:height="{rows * ROW}px">
    {#each byMark as { m, n }, i (m.db + m.name)}
      {#if n}
        <button class="name" class:on={i === zone} style:left="{n.x}px" style:top="{n.row * ROW}px" title="{m.name} {m.text}" aria-label="{m.name} {m.text}" onclick={() => set(m.db)}>{n.text}</button>
      {:else}
        <!-- no room for the name: the tick on the track is this button. The mouse goes to the slider, which jumps to the tick. -->
        <button class="tick" style:left="{px(m.db)}px" aria-label="{m.name} {m.text}" onclick={() => set(m.db)}><span>{m.name}</span></button>
      {/if}
    {/each}
  </div>
</div>

<style>
  .track { position: relative; height: 24px; }
  input { appearance: none; position: absolute; left: -9px; top: 0; width: calc(100% + 18px); height: 24px; margin: 0; background: none; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: var(--range-track); }
  input::-webkit-slider-thumb { appearance: none; width: 18px; height: 24px; margin-top: -9px; border: 2px solid var(--primary); border-radius: 6px; background: var(--text); }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); } /* the app's focus ring, on the thumb */
  input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg1), 0 0 0 4px var(--toggled); }
  input::-moz-range-track { height: 6px; border-radius: 3px; background: var(--range-track); }
  input::-moz-range-thumb { width: 14px; height: 20px; border: 2px solid var(--primary); border-radius: 6px; background: var(--text); }
  i { position: absolute; top: 5px; width: 2px; height: 14px; margin-left: -1px; border-radius: 1px; background: var(--text-off); pointer-events: none; }
  .names { position: relative; margin-top: 2px; }
  button { position: absolute; transform: translateX(-50%); padding: 0; font-size: 12px; white-space: nowrap; color: var(--text2); }
  .name { width: max-content; line-height: 24px; }
  .name.on { color: var(--text); font-weight: 500; }
  .name:hover { text-decoration: underline; }
  .tick { top: -26px; width: 12px; height: 24px; border-radius: 3px; pointer-events: none; }
  .tick span { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); padding: 2px 6px; border-radius: 4px; background: var(--elev); color: var(--text); opacity: 0; }
  .tick:focus-visible { outline: 2px solid var(--toggled); }
  .tick:focus-visible span { opacity: 1; }
</style>
