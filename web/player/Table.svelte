<script lang="ts" module>
  export interface Col<T> { id: string; label: string; width: number; /** Its width on a phone, where columns without one are left out. */ phone?: number; text: (r: T) => string; by: (r: T) => string | number }
</script>
<script lang="ts" generics="T">
  // table.rs: sortable, resizable columns over rows of 36 px.
  import { nav, touch } from "./nav.svelte";
  import Art from "./ui/Art.svelte";
  import Icon from "./ui/Icon.svelte";
  import VirtualList from "./ui/VirtualList.svelte";
  let { id, cols: all, rows, sort, art, current, onopen, ondbl, onmenu }: {
    id: string; cols: Col<T>[]; rows: T[]; sort: string; art?: (r: T) => number | null; current?: (r: T) => boolean;
    onopen?: (r: T) => void; ondbl?: (sorted: T[], i: number) => void; onmenu: (e: MouseEvent, r: T, sorted: T[], i: number) => void;
  } = $props();
  const s = $derived(nav.ui.sort[id] ?? { col: sort, desc: false });
  const cols = $derived(nav.phone ? all.filter((c) => c.phone) : all);
  const wOf = (c: Col<T>) => (nav.phone && c.phone) || (nav.ui.cols[id]?.[c.id] ?? c.width);
  const IMG = 43;
  const total = $derived((art ? IMG : 0) + cols.reduce((a, c) => a + wOf(c), 0));
  const coll = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  const sorted = $derived.by(() => {
    const c = all.find((x) => x.id === s.col);
    if (!c) return rows;
    const d = s.desc ? -1 : 1;
    return rows.map((r) => [c.by(r), r] as const)
      .sort(([a], [b]) => d * (typeof a === "number" && typeof b === "number" ? a - b : coll.compare(String(a), String(b))))
      .map(([, r]) => r);
  });
  let left = $state(0);
  let picked = $state.raw<T | null>(null);
  function resize(e: PointerEvent, c: Col<T>) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = wOf(c);
    el.onpointermove = (m) => { nav.ui.cols[id] = { ...nav.ui.cols[id], [c.id]: Math.max(50, w0 + m.clientX - x0) }; };
    el.onlostpointercapture = () => { el.onpointermove = null; };
  }
  function reset(c: Col<T>) { const m = { ...nav.ui.cols[id] }; delete m[c.id]; nav.ui.cols[id] = m; }
  const cell = (i: number, c: Col<T>) => (i === cols.length - 1 ? `flex:1 0 ${wOf(c)}px` : `flex:0 0 ${wOf(c)}px`);
</script>
<div class="table">
  <div class="head">
    <div class="strip" style="min-width:{total}px;transform:translateX({-left}px)">
      {#if art}<div class="img"></div>{/if}
      {#each cols as c, i (c.id)}
        <button class="hc" class:a={art && i === 0} style={cell(i, c)} onclick={() => (nav.ui.sort[id] = { col: c.id, desc: s.col === c.id && !s.desc })}>
          <span class="ellipsis">{c.label}</span>
          <span class="si" class:off={s.col !== c.id}><Icon size={14} name={s.col !== c.id ? "selector" : s.desc ? "chevron-down" : "chevron-up"} /></span>
        </button>
        {#if i < cols.length - 1 && !nav.phone}<div class="rs" role="presentation" onpointerdown={(e) => resize(e, c)} ondblclick={() => reset(c)}></div>{/if}
      {/each}
    </div>
  </div>
  <VirtualList items={sorted} rowHeight={36} memo={id} x width={total} bind:left>
    {#snippet row(r, i)}
      <div class="row" class:alt={i % 2 === 1} class:cur={current?.(r)} class:sel={picked === r} role="button" tabindex="0"
        onclick={() => { if (onopen) onopen(r); else if (touch()) ondbl?.(sorted, i); else picked = r; }} ondblclick={() => ondbl?.(sorted, i)}
        onkeydown={(e) => { if (e.key === "Enter") { if (onopen) onopen(r); else ondbl?.(sorted, i); } }}
        oncontextmenu={(e) => onmenu(e, r, sorted, i)}>
        {#if art}<div class="img"><Art id={art(r)} size={22} radius={3} /></div>{/if}
        {#each cols as c, j (c.id)}<div class="c ellipsis" class:a={art && j === 0} class:p={j === (cols[0]?.label === "#" ? 1 : 0)} style={cell(j, c)}>{c.text(r)}</div>{/each}
      </div>
    {/snippet}
  </VirtualList>
</div>
<style>
  .table { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .head { flex: none; height: 31px; overflow: hidden; border-bottom: 1px solid var(--border); }
  .strip { display: flex; height: 30px; }
  .img { flex: none; width: 43px; padding-left: 9px; display: flex; align-items: center; }
  .hc { display: flex; align-items: center; padding: 0 8px 0 12px; min-width: 0; font-size: 14px; line-height: 30px; font-weight: 600; }
  .hc.a, .c.a { padding-left: 8px; }
  .si { margin-left: auto; padding-left: 6px; }
  .si.off { color: var(--text-off); }
  .rs { flex: none; width: 6px; margin: 0 -3px; cursor: col-resize; z-index: 1; touch-action: none; background: linear-gradient(var(--border), var(--border)) center / 1px 100% no-repeat; }
  .row { display: flex; height: 36px; cursor: pointer; }
  .alt { background: var(--row-alt); }
  .cur { background: var(--row-current); }
  .row:hover { background: var(--row-hover); }
  .row:active { background: var(--row-active); }
  .row.sel { background: var(--row-sel); }
  .row.sel.alt { background: var(--row-sel-alt); }
  .c { padding: 0 12px; font-size: 14px; line-height: 36px; color: var(--text2); }
  .c.p { color: var(--text); }
</style>
