<script lang="ts">
  // STALE: replaced by Peq.svelte and hidden by default (SHOW_STALE_GRAPH in EqSettings). Kept for later use.
  // equalizer/graph.rs and band_editor.rs. Handles show a filter's own gain (full boost for volume groups);
  // the blue curve is what is applied at the level now, from shared/math.ts.
  import { combinedResponseDb, logFreqs } from "../../shared/math";
  import type { Filter } from "../../shared/types";
  import { app, player } from "../core";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Knob from "./Knob.svelte";
  import { removeFilter } from "./remove";
  import { atLevel, change, clamp, filtersOf, FIXED, formatDb, formatHz, formatQ, groupColor, MAX_FILTERS, MAX_FREQ, MAX_GAIN, MAX_Q, MIN_FREQ, MIN_Q, path, SR, type SetId } from "./util";
  let { target }: { target: SetId } = $props();

  const WINDOW = 30, HIT = 16, CURVE_HIT = 8, ED_W = 260;
  const GRID = [30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000];
  const LABELS = [50, 100, 500, 1000, 5000, 10000];
  const DBS = [30, 24, 18, 12, 6, 0, -6, -12, -18, -24, -30];
  const freqs = logFreqs(480, MIN_FREQ, MAX_FREQ);

  let el: HTMLDivElement;
  let w = $state(0), h = $state(0), edH = $state(143);
  const x = (f: number) => (Math.log(clamp(f, MIN_FREQ, MAX_FREQ) / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ)) * w;
  const y = (db: number) => ((WINDOW - db) / (2 * WINDOW)) * h;
  const fAt = (px: number) => MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, clamp(px / w, 0, 1));
  const gAt = (py: number) => WINDOW - (py / h) * 2 * WINDOW;

  interface Dot { set: SetId; i: number; f: Filter; color: string; on: boolean; name: string }
  const s = $derived(app.settings);
  const dots: Dot[] = $derived([
    ...s.fixedFilters.map((f, i) => ({ set: "fixed", i, f, color: FIXED, on: s.eqEnabled && s.fixedEnabled && f.enabled !== false, name: `Band ${i + 1}` })),
    ...s.groups.flatMap((g, gi) => g.filters.map((f, i) => ({ set: g.id, i, f, color: groupColor(gi), on: s.eqEnabled && s.volumeEqEnabled && f.enabled !== false, name: `${g.name} ${i + 1}` }))),
  ]);

  // curves
  const applied = $derived(atLevel(app.live.levelDb, { settings: { ...s, eqEnabled: true }, override: player.boostOverride }));
  const total = $derived(combinedResponseDb([...applied.fixed, ...applied.groups.flatMap((g) => g.filters)], freqs, SR));
  const full = $derived(s.volumeEqEnabled ? combinedResponseDb([...(s.fixedEnabled ? s.fixedFilters : []), ...s.groups.flatMap((g) => g.filters)], freqs, SR) : null);
  const xs = $derived(freqs.map(x));
  const line = $derived(path(xs, total.map(y)));
  const curveY = (px: number) => { const p = clamp((px / w) * (freqs.length - 1), 0, freqs.length - 1), i = Math.floor(p), b = Math.min(i + 1, freqs.length - 1); return total[i] + (total[b] - total[i]) * (p - i); };

  // selection and pointer
  let sel = $state<{ set: SetId; i: number } | null>(null);
  let anchor = $state({ x: 0, y: 0 });
  let hover = $state<{ kind: "dot"; set: SetId; i: number } | { kind: "curve"; x: number } | null>(null);
  let dragging = $state(false);
  let flash = $state<{ set: SetId; i: number } | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const is = (d: Dot, o: { set: SetId; i: number } | null) => !!o && o.set === d.set && o.i === d.i;
  const cur = $derived(dots.find((d) => is(d, sel)) ?? null);
  const pill = $derived(dragging && cur ? { d: cur, t: `${formatHz(cur.f.freq)} · ${formatDb(cur.f.gainDb)}` } : (() => { const d = flash && dots.find((z) => is(z, flash)); return d ? { d, t: `Q ${formatQ(d.f.q)}` } : null; })());
  const own = $derived(cur ? path(xs, combinedResponseDb([cur.f], freqs, SR).map(y)) : "");
  const edX = $derived(clamp(anchor.x - ED_W / 2, 8, Math.max(8, w - ED_W - 8)));
  const edY = $derived(clamp(anchor.y + 10, 8, Math.max(8, h - edH - 8)));

  function select(set: SetId, i: number) {
    sel = { set, i };
    const f = filtersOf(set)[i];
    if (f) anchor = { x: x(f.freq), y: y(f.gainDb) };
  }
  function edit(o: { set: SetId; i: number }, fn: (f: Filter) => void) { change(o.set, (l) => { if (l[o.i]) fn(l[o.i]); }); }
  function remove(o: { set: SetId; i: number }) { sel = null; hover = null; removeFilter(o.set, o.i); } // G1: the confirm dialog first
  function dotAt(px: number, py: number): Dot | null {
    let best: Dot | null = null, bd = HIT;
    for (const d of dots) { const r = Math.hypot(x(d.f.freq) - px, y(d.f.gainDb) - py); if (r < bd || (r === bd && is(d, sel))) { bd = r; best = d; } }
    return best;
  }
  const local = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const inEditor = (e: Event) => !!(e.target as HTMLElement).closest(".ed");

  function move(e: PointerEvent) {
    if (dragging || inEditor(e)) { if (!dragging) hover = null; return; }
    const [px, py] = local(e);
    const d = dotAt(px, py);
    hover = d ? { kind: "dot", set: d.set, i: d.i } : !sel && Math.abs(y(curveY(px)) - py) <= CURVE_HIT ? { kind: "curve", x: px } : null;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || inEditor(e)) return;
    el.focus({ preventScroll: true });
    const [px, py] = local(e);
    const d = dotAt(px, py);
    let was = false;
    if (d) { was = is(d, sel); select(d.set, d.i); }
    else {
      if (sel) { sel = null; return; }
      const set = target === "fixed" || s.groups.some((g) => g.id === target) ? target : "fixed";
      if (filtersOf(set).length >= MAX_FILTERS) { app.error = `A set holds at most ${MAX_FILTERS} filters.`; return; }
      const cy = y(curveY(px));
      const gain = Math.abs(cy - py) <= CURVE_HIT ? curveY(px) : gAt(py);
      change(set, (l) => l.push({ freq: fAt(px), q: 1, gainDb: clamp(gain, -MAX_GAIN, MAX_GAIN) }));
      select(set, filtersOf(set).length - 1);
    }
    const me = { ...sel! };
    const f0 = filtersOf(me.set)[me.i];
    let vx = x(f0.freq), vy = y(f0.gainDb), lx = e.clientX, ly = e.clientY;
    const sx = lx, sy = ly;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => {
      if (!dragging && Math.hypot(m.clientX - sx, m.clientY - sy) < 3) return;
      dragging = true;
      hover = null;
      const k = m.shiftKey ? 0.1 : 1;
      vx = clamp(vx + (m.clientX - lx) * k, 0, w);
      vy = clamp(vy + (m.clientY - ly) * k, y(MAX_GAIN), y(-MAX_GAIN));
      lx = m.clientX; ly = m.clientY;
      edit(me, (f) => { f.freq = fAt(vx); f.gainDb = gAt(vy); });
    };
    el.onlostpointercapture = () => {
      el.onpointermove = el.onlostpointercapture = null;
      if (dragging) { dragging = false; if (sel) select(sel.set, sel.i); }
      else if (was) sel = null;
    };
  }
  function menu(e: MouseEvent) {
    e.preventDefault();
    if (inEditor(e) || dragging) return;
    const d = dotAt(...local(e));
    if (d) remove(d);
  }
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => {
      if (inEditor(e)) return;
      const o = dotAt(...local(e)) ?? sel;
      if (!o) return;
      e.preventDefault();
      edit(o, (b) => (b.q = clamp(b.q * Math.pow(1.08, e.deltaY < 0 ? 1 : -1), MIN_Q, MAX_Q)));
      flash = { set: o.set, i: o.i };
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => (flash = null), 600);
    };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => { n.removeEventListener("wheel", f); clearTimeout(flashTimer); } };
  };
  function key(e: KeyboardEvent) {
    if (!sel) return;
    const k = e.shiftKey ? 0.1 : 1;
    const o = sel;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") edit(o, (f) => (f.freq = clamp(f.freq * Math.pow(2, ((e.key === "ArrowRight" ? 1 : -1) * k) / 12), MIN_FREQ, MAX_FREQ)));
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") edit(o, (f) => (f.gainDb = clamp(f.gainDb + (e.key === "ArrowUp" ? k : -k), -MAX_GAIN, MAX_GAIN)));
    else if (e.key === "Delete" || e.key === "Backspace") remove(o);
    else return;
    e.preventDefault();
    if (sel) select(o.set, o.i);
  }
  function escape(e: KeyboardEvent) {
    if (e.key !== "Escape" || !sel || nav.searchOpen || nav.addTo || (e.target as HTMLElement).tagName === "INPUT") return;
    e.preventDefault();
    sel = null;
  }
  const num = (t: string) => { const m = /^\s*([+-]?\d*[.,]?\d+)\s*([a-z]*)\s*$/i.exec(t); return m ? { n: Number(m[1].replace(",", ".")), u: m[2].toLowerCase() } : null; };
  const parseHz = (t: string) => { const r = num(t); return r && r.n > 0 && ["", "hz", "k", "khz"].includes(r.u) ? r.n * (r.u.startsWith("k") ? 1000 : 1) : null; };
  const parseDb = (t: string) => { const r = num(t); return r && ["", "db"].includes(r.u) ? r.n : null; };
  const parseQ = (t: string) => { const r = num(t); return r && r.n > 0 && r.u === "" ? r.n : null; };
</script>
<svelte:window onkeydowncapture={escape} onpointerdowncapture={(e) => { if (sel && !el.contains(e.target as Node)) sel = null; }} />
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="graph" class:hit={hover} bind:this={el} bind:clientWidth={w} bind:clientHeight={h} use:wheel tabindex="0" role="application"
  aria-label="Equalizer graph. Arrow keys move the selected filter, Delete removes it."
  onpointermove={move} onpointerleave={() => { if (!dragging) hover = null; }} onpointerdown={down} oncontextmenu={menu} onkeydown={key}>
  {#if w && h}
    <svg width={w} height={h} aria-hidden="true">
      {#each GRID as f}<rect class="g" x={Math.round(x(f))} y="0" width="1" height={h} />{/each}
      {#each DBS.slice(1, -1) as d}<rect class="g" x="0" y={Math.round(y(d))} width={w} height="1" />{/each}
      <g opacity={s.eqEnabled ? 1 : 0.4}>
        <path class="fill" d="{line}L{w} {y(0)}L0 {y(0)}Z" />
        {#if full}<path class="full" d={path(xs, full.map(y))} />{/if}
        {#if cur}<path class="own" d={own} />{/if}
        <path class="curve" d={line} />
      </g>
      {#if dragging && cur}<rect class="cross" x={x(cur.f.freq)} y="0" width="1" height={h} /><rect class="cross" x="0" y={y(cur.f.gainDb)} width={w} height="1" />{/if}
      {#each DBS as d}<text x="6" y={clamp(y(d) - 9, 8, h - 10) + 4}>{d > 0 ? "+" : ""}{d}</text>{/each}
      {#each LABELS as f}<text x={x(f)} y={h - 6} text-anchor="middle">{formatHz(f)}</text>{/each}
      {#if hover?.kind === "curve"}<circle cx={hover.x} cy={y(curveY(hover.x))} r="8" fill={target === "fixed" ? "var(--primary)" : groupColor(s.groups.findIndex((g) => g.id === target))} opacity=".6" />{/if}
      {#each dots as d (d.set + d.i)}
        {@const c = d.on ? d.color : "var(--eq-off)"}
        {#if hover?.kind === "dot" && is(d, hover)}<circle cx={x(d.f.freq)} cy={y(d.f.gainDb)} r="11" fill="none" stroke={c} />{/if}
        <circle class="dot" cx={x(d.f.freq)} cy={y(d.f.gainDb)} r="8" fill={is(d, sel) ? (d.set === "fixed" && d.on ? "var(--primary)" : c) : "transparent"} stroke={is(d, sel) && d.set === "fixed" && d.on ? "var(--primary)" : c} stroke-width="1.5" />
      {/each}
    </svg>
    {#if pill}<div class="elev pill" style:left="{clamp(x(pill.d.f.freq), 60, w - 60)}px" style:top="{Math.max(4, y(pill.d.f.gainDb) - 40)}px">{pill.t}</div>{/if}
    {#if cur && sel}
      {@const o = sel}
      <div class="elev ed" style:left="{edX}px" style:top="{edY}px" bind:offsetHeight={edH} role="group" aria-label={cur.name}>
        <div class="knobs">
          <Knob label="Freq" value={cur.f.freq} min={MIN_FREQ} max={MAX_FREQ} log def={1000} format={formatHz} parse={parseHz} onchange={(v) => edit(o, (f) => (f.freq = v))} />
          <Knob label={o.set === "fixed" ? "Gain" : "Max gain"} value={cur.f.gainDb} min={-MAX_GAIN} max={MAX_GAIN} center def={0} format={formatDb} parse={parseDb} onchange={(v) => edit(o, (f) => (f.gainDb = v))} />
          <Knob label="Q" value={cur.f.q} min={MIN_Q} max={MAX_Q} log def={1} format={formatQ} parse={parseQ} onchange={(v) => edit(o, (f) => (f.q = v))} />
        </div>
        <div class="foot"><button class="btn sm danger" aria-label="Delete filter" onclick={() => remove(o)}><Icon name="trash" size={12} /></button><span class="ellipsis">{cur.name}</span></div>
      </div>
    {/if}
  {/if}
</div>
<style>
  .graph { position: relative; flex: 1; min-height: 160px; overflow: hidden; background: var(--bg2); touch-action: none; cursor: crosshair; }
  .graph:focus-visible { outline-offset: -2px; } /* inside: the graph fills its card */
  .hit { cursor: pointer; }
  svg { position: absolute; inset: 0; display: block; }
  .g { fill: var(--eq-grid); }
  .fill { fill: var(--eq-fill); }
  .curve { fill: none; stroke: var(--eq-curve); stroke-width: 2; stroke-linejoin: round; }
  .own { fill: none; stroke: var(--eq-band); stroke-width: 1.5; }
  .full { fill: none; stroke: var(--eq-band); stroke-width: 1; stroke-dasharray: 2 4; opacity: .7; }
  .cross { fill: var(--eq-off); opacity: .6; }
  text { fill: var(--text2); font-size: 12px; }
  .pill { position: absolute; transform: translateX(-50%); height: 20px; padding: 0 6px; font-size: 12px; line-height: 18px; border-radius: 4px; white-space: nowrap; pointer-events: none; }
  .ed { position: absolute; width: 260px; padding: 10px; display: flex; flex-direction: column; gap: 10px; cursor: default; }
  .knobs { display: flex; justify-content: space-between; }
  .foot { display: flex; align-items: flex-end; gap: 6px; margin: 0 3px 3px; }
  .foot span { margin-left: auto; font-size: 14px; line-height: 18px; color: var(--text2); }
</style>
