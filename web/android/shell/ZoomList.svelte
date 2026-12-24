<script lang="ts" generics="T">
  // Every list of the phone: virtualised, in one of five densities (zoom.ts), pinched between them; on the right the letters
  // of a list sorted by name, or else the handle of a long one.
  import { flushSync, untrack, type Snippet } from "svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Scroll from "../../player/ui/Scroll.svelte";
  import SpatialBadge from "../../player/ui/SpatialBadge.svelte";
  import { letterIndex } from "../../../shared/library";
  import { reduced, sheet } from "../../motion";
  import FastScroll from "./FastScroll.svelte";
  import { heightOf, itemAt, keepInPlace, layout, mix, originOf, pinchStep, range, type Cell } from "./zoom";
  import { ui } from "./state.svelte";

  let { items, of, id, view, level: fallback = 2, name, label, memo, header, footer, empty }: {
    items: T[]; of: (item: T, i: number) => Cell; id: (item: T) => string | number; /** What the density is remembered by, and the scroll unless `memo` says. */ view: string;
    memo?: string; footer?: Snippet;
    level?: number; /** The name the list is sorted by: the letters. */ name?: (item: T) => string; label?: (i: number) => string; header?: Snippet; empty?: Snippet;
  } = $props();

  let scroll = $state<Scroll>();
  let box: HTMLDivElement;
  let width = $state(0), top = $state(0), h = $state(0), head = $state(0);
  const letters = $derived(name && items.length > 12 ? letterIndex(items.map(name)) : null);
  const usable = $derived(width - (letters ? 18 : 0));
  const level = $derived(ui.zoom[view] ?? fallback);
  const L = $derived(layout(level, usable));

  // ---------- zooming ----------
  /** On its way from `level` to `to`: p of the way, the other layout scrolled to `scroll`, the list still at `from`. */
  let move = $state.raw<{ to: number; p: number; from: number; scroll: number; a: number } | null>(null);
  const B = $derived(move ? layout(move.to, usable) : null);
  let goal: 0 | 1 | null = null; // where it is let go to; null: the fingers have it
  const anim = sheet((p) => {
    if (move) move = { ...move, p };
    if (p === goal) finish(p === 1);
  });
  const view_ = () => box.querySelector<HTMLElement>(".view")!;
  /** `x`, `y`: the point that stays put, in the list's box. */
  function begin(to: number, x: number, y: number) {
    const from = view_().scrollTop, a = itemAt(L, items.length, x, from + y - head);
    move = { to, p: 0, from, scroll: keepInPlace(L, layout(to, usable), a, from, items.length, head, h), a };
  }
  function finish(there: boolean) {
    goal = null;
    const m = move;
    if (!m) return;
    flushSync(() => { if (there) ui.zoom = { ...ui.zoom, [view]: m.to }; move = null; });
    if (there) { view_().scrollTop = m.scroll; top = view_().scrollTop; }
  }
  /** From the menu: the same move, without fingers. */
  export function zoomTo(to: number) {
    if (to === level || move) return;
    begin(to, width / 2, h / 3);
    anim.drag(0);
    goal = 1;
    anim.to(true);
  }
  // the menu asks by naming the level
  $effect(() => {
    const ask = ui.zoomAsk;
    if (ask === null || !width) return;
    if (ask.view !== view) return; // another list's (a page lies over the library's)
    untrack(() => { ui.zoomAsk = null; zoomTo(ask.to); });
  });

  // ---------- pinching ----------
  let pinch: { d: number; x: number; y: number } | null = null;
  let pinched = 0;
  const spread = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY);
  function touchstart(e: TouchEvent) {
    if (e.touches.length !== 2) return;
    if (goal !== null) finish(goal === 1);
    const r = box.getBoundingClientRect();
    pinch = { d: spread(e) || 1, x: (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - r.left, y: (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - r.top };
    // only while two fingers are down: a listener that may stop the scroll would otherwise slow every one
    box.addEventListener("touchmove", touchmove, { passive: false });
  }
  function touchmove(e: TouchEvent) {
    if (!pinch || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    pinched = performance.now();
    if (goal !== null) return;
    const step = pinchStep(spread(e) / pinch.d, level);
    if (step.to === level) { if (move) anim.drag(0); return; }
    if (!move || move.to !== step.to) { move = null; begin(step.to, pinch.x, pinch.y); }
    // reduced motion: nothing follows the fingers, the layout changes at once
    if (reduced()) { if (step.p >= 0.5) { finish(true); pinch.d = spread(e); } return; }
    anim.drag(step.p);
    // all the way: it is the layout now, and the same pinch can go on to the next
    if (step.p >= 1) { finish(true); pinch.d = spread(e); }
  }
  function touchend(e: TouchEvent) {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    pinched = performance.now();
    box.removeEventListener("touchmove", touchmove);
    if (!move) return;
    goal = move.p > 0.35 ? 1 : 0;
    anim.to(goal === 1);
  }
  /** A finger lifting off a pinch is no tap, nor a hold. */
  const calm = () => !pinch && performance.now() - pinched > 350;

  // ---------- what is drawn ----------
  const tall = $derived(Math.max(heightOf(L, items.length), B && move ? heightOf(B, items.length) + move.from - move.scroll : 0));
  const shown = $derived.by(() => {
    const view = (h || 900), t = (move ? move.from : top) - head;
    let [a, b] = range(L, items.length, t, t + view);
    if (move && B) {
      const [c, d] = range(B, items.length, move.scroll - head, move.scroll - head + view);
      a = Math.min(a, c); b = Math.max(b, d);
    }
    const out: number[] = [];
    for (let i = a; i < b; i++) out.push(i);
    return out;
  });
  function place(i: number) {
    const o = originOf(L, i), m = move, to = B;
    const c = L.cover, t = L.text;
    if (!m || !to) return { x: o.x, y: o.y, w: L.cellW, hgt: L.rowH, cx: c.x, cy: c.y, cs: 1, co: c.o, s: c.s, tx: t.x, ty: t.y, tw: t.w, to: t.o };
    const q = originOf(to, i), shift = m.from - m.scroll, p = m.p;
    return {
      x: mix(o.x, q.x, p), y: mix(o.y, q.y + shift, p), w: to.cellW, hgt: to.rowH,
      cx: mix(c.x, to.cover.x, p), cy: mix(c.y, to.cover.y, p), s: to.cover.s, cs: mix(c.s, to.cover.s, p) / (to.cover.s || 1), co: mix(c.o, to.cover.o, p),
      tx: mix(t.x, to.text.x, p), ty: mix(t.y, to.text.y, p),
      // names fade out and back in on the way: crossing each other they would be unreadable
      tw: p < 0.5 ? t.w : to.text.w, to: p < 0.5 ? t.o * (1 - 2 * p) : to.text.o * (2 * p - 1),
    };
  }
  const now = $derived(move && move.p > 0.5 ? move.to : level);

  // ---------- the letters ----------
  let strip = $state<HTMLDivElement>();
  let letter = $state("");
  function seek(e: PointerEvent) {
    if (!letters || !strip) return;
    const r = strip.getBoundingClientRect();
    const l = letters[Math.min(letters.length - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * letters.length)))]!;
    letter = l.letter;
    scroll?.scrollTo(Math.floor(l.at / L.cols) * L.rowH + head);
  }
  function grab(e: PointerEvent) {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    seek(e);
  }

  function tap(c: Cell, key: string | number) {
    if (!calm()) return;
    if (ui.selected && c.tracks) ui.toggleSelected(String(key), c.tracks);
    else c.pick();
  }
  function hold(e: MouseEvent, c: Cell) {
    e.preventDefault();
    if (calm()) c.menu?.(e);
  }
</script>
{#snippet list()}
  <Scroll bind:this={scroll} bind:top bind:height={h} memo={memo ?? "m:" + view}>
    {#if header}<div bind:offsetHeight={head}>{@render header()}</div>{/if}
    <div class="cells" class:moving={!!move} bind:clientWidth={width} style:height="{tall}px">
      {#if width}
        {#each shown as i (id(items[i]!))}
          {@const c = of(items[i]!, i)}
          {@const k = String(id(items[i]!))}
          {@const b = place(i)}
          {@const picked = ui.selected?.has(k)}
          <div class="cell press level{now}" class:row={now >= 2} class:tile={now < 2} class:current={c.current} class:picked role="button" tabindex="0" aria-pressed={ui.selected && c.tracks ? !!picked : undefined}
            aria-label={now === 0 ? c.title : undefined} style:width="{b.w}px" style:height="{b.hgt}px" style:translate="{b.x}px {b.y}px"
            onclick={() => tap(c, id(items[i]!))} onkeydown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) tap(c, id(items[i]!)); }} oncontextmenu={(e) => hold(e, c)}>
            {#if b.co > 0}
              <span class="cover" class:round={c.round} style:width="{b.s}px" style:height="{b.s}px" style:transform="translate({b.cx}px,{b.cy}px) scale({b.cs})" style:opacity={b.co}>
                {#if c.number !== undefined}<span class="symbol number">{c.number}</span>{:else if c.icon}<span class="symbol"><Icon name={c.icon} size={b.s > 80 ? 40 : 20} /></span>{:else}<Art id={c.art ?? null} size={b.s > 80 ? 256 : 48} radius={c.round ? b.s / 2 : b.s > 80 ? 10 : 6} />{/if}
                {#if c.current}<span class="playing"><Icon name="volume" size={20} /></span>{/if}
              </span>
            {/if}
            {#if b.to > 0}
              <span class="tx" style:width="{Math.max(0, b.tw)}px" style:transform="translate({b.tx}px,{b.ty}px)" style:opacity={b.to}>
                <span class="ellipsis t">{c.title}</span>
                {#if c.sub || c.spatial}<span class="s">{#if c.spatial}<SpatialBadge />{/if}<span class="ellipsis">{c.sub}</span></span>{/if}
              </span>
            {/if}
            {#if ui.selected && c.tracks}<span class="mark" class:on={picked}>{#if picked}<Icon name="check" size={14} />{/if}</span>
            {:else if (B ?? L).more && c.menu}<button class="more press" aria-label="More for {c.title}" onclick={(e) => { e.stopPropagation(); c.menu!(e); }}><Icon name="dots-vertical" size={20} /></button>{/if}
          </div>
        {/each}
      {/if}
    </div>
    {#if !items.length}{@render empty?.()}{/if}
    {@render footer?.()}
  </Scroll>
{/snippet}
<div class="zoom" role="presentation" bind:this={box} data-level={level} ontouchstart={touchstart} ontouchend={touchend} ontouchcancel={touchend}>
  {#if letters}{@render list()}
  {:else}<FastScroll count={items.length} label={label ?? (() => "")}>{@render list()}</FastScroll>{/if}
  {#if letters}
    <div class="letters noswipe" bind:this={strip} role="presentation" onpointerdown={grab} onpointermove={(e) => { if (letter) seek(e); }} onpointerup={() => (letter = "")} onpointercancel={() => (letter = "")}>
      {#each letters as l, i (l.letter)}<span class:thin={letters.length > 30 && i % 2 === 1}>{l.letter}</span>{/each}
    </div>
    {#if letter}<div class="bubble">{letter}</div>{/if}
  {/if}
</div>
<style>
  .zoom { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; touch-action: pan-y; }
  .zoom :global(.view) { overflow-anchor: none; }
  .cells { position: relative; }
  .cell { position: absolute; left: 0; top: 0; border-radius: 10px; -webkit-touch-callout: none; user-select: none; }
  .moving .cell { will-change: translate; }
  .cell:active { background: var(--row-hover); }
  .current { background: var(--row-current); }
  .tile.current { background: none; }
  .current .t { color: var(--toggled); }
  .picked { background: #4da3ff2e; }
  .cover { position: absolute; left: 0; top: 0; transform-origin: 0 0; display: flex; }
  .cover > :global(.art) { width: 100% !important; height: 100% !important; }
  .symbol { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; border-radius: 6px; background: var(--art-bg); color: var(--text2); }
  .round .symbol { border-radius: 50%; }
  .number { font-size: 16px; }
  .playing { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: 6px; background: #0000008a; color: var(--text); }
  .round .playing { border-radius: 50%; }
  .tx { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; min-width: 0; }
  .t { font-size: 15px; font-weight: 600; line-height: 20px; }
  .s { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; line-height: 18px; color: var(--text2); }
  .s > :global(.spatial) { margin: 0; }
  .level1 .t { font-size: 13px; line-height: 18px; }
  .level1 .s { font-size: 12px; line-height: 16px; }
  .level4 .t { font-size: 14px; }
  .more { position: absolute; right: 0; top: 0; bottom: 0; margin: auto; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 8px; color: var(--text2); }
  .level3 .more { width: 40px; height: 40px; }
  .mark { position: absolute; right: 10px; top: 10px; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; border: 2px solid #ffffff80; background: #0008; }
  .mark.on { background: #4da3ff; border-color: #4da3ff; color: #000; }
  .letters { position: absolute; top: 4px; right: 0; bottom: calc(var(--under, 0px) + 4px); width: 22px; display: flex; flex-direction: column; justify-content: center; align-items: center; touch-action: none; font-size: 11px; font-weight: 700; color: #4da3ff; }
  .letters span { flex: 0 1 18px; min-height: 0; display: flex; align-items: center; overflow: hidden; }
  .letters span.thin { visibility: hidden; flex-shrink: 4; }
  .bubble { position: absolute; top: 30%; right: 44px; min-width: 64px; height: 64px; display: flex; align-items: center; justify-content: center; border-radius: 16px; background: var(--primary); color: var(--primary-text); font-size: 28px; font-weight: 700; pointer-events: none; }
  .zoom > :global(.wrap) { flex: 1; }
  .zoom > :global(.wrap .bar) { display: none; }
</style>
