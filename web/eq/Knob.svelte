<script lang="ts">
  // knob.rs: drag up or down, wheel, right click for the default, double click to type.
  let { label, value, min, max, log = false, center = false, def, format, parse, onchange }: {
    label: string; value: number; min: number; max: number; log?: boolean; center?: boolean; def: number;
    format: (v: number) => string; parse: (s: string) => number | null; onchange: (v: number) => void;
  } = $props();
  const CY = 38, R = 17.5, CX = 28;
  const norm = (v: number) => Math.min(1, Math.max(0, log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)));
  const back = (n: number) => { const c = Math.min(1, Math.max(0, n)); return log ? min * Math.pow(max / min, c) : min + c * (max - min); };
  const pt = (n: number, r: number) => { const a = ((-135 + 270 * n) * Math.PI) / 180; return [CX + r * Math.sin(a), CY - r * Math.cos(a)]; };
  function arc(a: number, b: number) {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    if (hi - lo < 0.001) return "";
    const p = pt(lo, R), q = pt(hi, R);
    return `M${p[0]} ${p[1]}A${R} ${R} 0 ${(hi - lo) * 270 > 180 ? 1 : 0} 1 ${q[0]} ${q[1]}`;
  }
  const n = $derived(norm(value));
  const t0 = $derived(pt(n, 13.5)), t1 = $derived(pt(n, 20.5));
  let editing = $state<string | null>(null);
  let bad = $state(false);

  function down(e: PointerEvent) {
    if (e.button !== 0 || editing !== null) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let y = e.clientY, v = n;
    el.onpointermove = (m) => {
      v = Math.min(1, Math.max(0, v + ((y - m.clientY) / 200) * (m.shiftKey ? 0.1 : 1)));
      y = m.clientY;
      onchange(back(v));
    };
    el.onlostpointercapture = () => { el.onpointermove = null; };
  }
  const wheel = (el: HTMLElement) => {
    const f = (e: WheelEvent) => { e.preventDefault(); e.stopPropagation(); onchange(back(n + (e.deltaY < 0 ? 0.01 : -0.01) * (e.shiftKey ? 0.1 : 1))); };
    el.addEventListener("wheel", f, { passive: false });
    return { destroy: () => el.removeEventListener("wheel", f) };
  };
  function key(e: KeyboardEvent) {
    if (editing !== null) return;
    const d = { ArrowUp: 0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowLeft: -0.01 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); onchange(back(n + d * (e.shiftKey ? 0.1 : 1))); }
    else if (e.key === "Enter") { e.preventDefault(); editing = format(value); }
  }
  function commit() {
    if (editing === null) return;
    const v = parse(editing);
    if (v === null) { bad = true; setTimeout(() => (bad = false), 600); return; }
    editing = null;
    onchange(Math.min(max, Math.max(min, v)));
  }
  const focus = (i: HTMLInputElement) => { i.focus(); i.select(); };
</script>
<div class="knob" role="slider" tabindex="0" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)}
  use:wheel onpointerdown={down} onkeydown={key} ondblclick={() => (editing = format(value))} oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); onchange(def); }}>
  <svg width="56" height="88" aria-hidden="true">
    <text x="28" y="12" class="lb">{label}</text>
    <path d={arc(0, 1)} stroke="var(--range-track)" />
    <path d={arc(center ? 0.5 : 0, n)} stroke="var(--primary)" />
    <line x1={t0[0]} y1={t0[1]} x2={t1[0]} y2={t1[1]} />
    {#if editing === null}<text x="28" y="76" class="val">{format(value)}</text>{/if}
  </svg>
  {#if editing !== null}
    <input class="input" class:bad bind:value={editing} aria-label={label} use:focus onblur={() => (editing = null)} onpointerdown={(e) => e.stopPropagation()}
      onkeydown={(e) => { e.stopPropagation(); if (e.key === "Enter") commit(); else if (e.key === "Escape") { e.preventDefault(); editing = null; } }} />
  {/if}
</div>
<style>
  .knob { position: relative; width: 56px; height: 88px; cursor: ns-resize; touch-action: none; border-radius: 4px; }
  svg { display: block; overflow: visible; }
  path { fill: none; stroke-width: 2.5; }
  line { stroke: var(--text); stroke-width: 2; }
  text { font-size: 12px; text-anchor: middle; }
  .lb { fill: var(--text2); } .val { fill: var(--text); }
  .input { position: absolute; left: -2px; right: -2px; bottom: 4px; width: 60px; padding: 4px 2px; font-size: 12px; text-align: center; }
  .input.bad { border-color: var(--error); }
</style>
