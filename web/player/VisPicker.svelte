<script lang="ts">
  // Settings, Advanced: every look of the sidebar's visualiser as a small live preview; a click chooses one. The previews follow the song
  // that plays, else they move quietly on made-up sound. One loop draws them all, at most 30 times a second, only those on screen.
  import { app, getAnalyser, player } from "../core";
  import { loud } from "../eq/loud.svelte";
  import { offText } from "../eq/util";
  import { reduced, reveal } from "../motion";
  import { curvesOf } from "./boost";
  import BoostGraph from "./BoostGraph.svelte";
  import { nav, SIDEBAR_VIS, type SidebarVis } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import { ease, fit, newShown, paint, type Look } from "./visualiser";

  let section = $state<HTMLElement>();
  // Sent here by the menu of the sidebar's visualiser. A frame later: the page puts its own scroll position back first.
  $effect(() => {
    const el = section;
    if (!el || !(nav.toVis || location.hash === "#visualiser")) return;
    requestAnimationFrame(() => { el.scrollIntoView({ block: "start" }); nav.toVis = false; });
  });

  // The boost has no sound to follow: it shows the boost now while a song plays and there is one, else an example that swells.
  const real = $derived(offText() || loud.direct ? [] : curvesOf((id) => loud.r.groups.find((g) => g.id === id)?.filters ?? []));
  const flat = $derived(!real.some((c) => c.db.some((d) => Math.abs(d) > 0.5)));
  const full = $derived(curvesOf((id) => app.settings.groups.find((g) => g.id === id)?.filters.filter((f) => f.enabled !== false) ?? []));
  let swell = $state(0.55);
  const boost = $derived(player.playing && !flat ? real : full.map((c) => ({ color: c.color, db: c.db.map((d) => d * swell) })));

  const freq = new Uint8Array(512), wave = new Uint8Array(1024), shown = newShown();
  function madeUp(t: number) {
    for (let i = 0; i < 256; i++) freq[i] = 255 * Math.max(0, (0.66 - i / 420) * (0.6 + 0.25 * Math.sin(t * 1.7 + i * 0.11) + 0.15 * Math.sin(t * 2.9 - i * 0.047)));
    for (let i = 0; i < 1024; i++) wave[i] = 128 + 36 * Math.sin(i * 0.03 + t * 2.4) * Math.sin(i * 0.008 + t * 1.1);
  }

  type Drawn = { look: Look | "gain"; g: CanvasRenderingContext2D | null; w: number; h: number; seen: boolean };
  const drawn = new Map<Element, Drawn>();
  let raf = 0, last = 0;
  const draw = (d: Drawn) => { if (d.g) paint(d.g, d.look as Look, d.w, d.h, shown); };
  function frame(t: number) {
    raf = 0;
    const seen = [...drawn.values()].filter((d) => d.seen), playing = player.playing, calm = reduced();
    if (!seen.length) return;
    if (t - last >= 1000 / 30 - 2) {
      const an = playing && !loud.direct ? getAnalyser() : null; // bit-perfect: the browser has no sound
      if (an) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wave); }
      else madeUp(calm ? 1 : t / 1000);
      // still and not playing: at once to the picture that stays
      ease(shown, !last || (calm && !playing) ? 10 : Math.min(0.1, (t - last) / 1000), freq, wave, { calm, live: !!an, turning: true });
      if (seen.some((d) => d.look === "gain") && !calm) swell = 0.55 + 0.25 * Math.sin(t / 1400);
      last = t;
      seen.forEach(draw);
    }
    if (playing || !calm) run();
  }
  const run = () => { raf ||= requestAnimationFrame(frame); };
  $effect(() => { player.playing; run(); });
  $effect(() => () => { cancelAnimationFrame(raf); raf = 0; });

  /** A preview: drawn while on screen. */
  function preview(node: HTMLElement, look: Look | "gain") {
    const c = node.querySelector("canvas");
    const d: Drawn = { look, g: c?.getContext("2d") ?? null, w: 0, h: 0, seen: false };
    drawn.set(node, d);
    const ro = new ResizeObserver(() => { if (c && d.g) { [d.w, d.h] = fit(c, d.g); draw(d); } });
    ro.observe(node);
    const io = new IntersectionObserver(([e]) => { d.seen = !!e?.isIntersecting; if (d.seen) { if (last) draw(d); run(); } });
    io.observe(node);
    return { destroy: () => { ro.disconnect(); io.disconnect(); drawn.delete(node); } };
  }

  function pick(id: SidebarVis) { nav.ui.sidebarVis = id; }
  function key(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || e.altKey) return;
    e.preventDefault();
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=radio]")];
    const i = (all.indexOf(e.target as HTMLElement) + step + all.length) % all.length;
    all[i]!.focus();
    pick(SIDEBAR_VIS[i]![0]);
  }
</script>
<section id="visualiser" bind:this={section} use:reveal class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title" id="visualiser-title">Sidebar visualiser</h3></div>
  <div class="set-card box">
    <div class="looks" role="radiogroup" aria-labelledby="visualiser-title" tabindex="-1" onkeydown={key}>
      {#each SIDEBAR_VIS as [id, label] (id)}
        {@const on = nav.ui.sidebarVis === id}
        <button type="button" role="radio" aria-checked={on} tabindex={on ? 0 : -1} data-look={id} onclick={() => pick(id)}>
          <span class="view" use:preview={id}>{#if id === "gain"}<BoostGraph curves={boost} />{:else}<canvas aria-hidden="true"></canvas>{/if}</span>
          <span class="name">{label}{#if on}<Icon name="check" size={16} />{/if}</span>
        </button>
      {/each}
    </div>
  </div>
</section>
<style>
  section { scroll-margin-top: 16px; }
  .box { padding: 12px; container-type: inline-size; }
  .looks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  @container (min-width: 460px) { .looks { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  button { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px 8px 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg1); }
  button:hover { background: var(--row-hover); }
  button[aria-checked="true"] { border-color: var(--toggled); box-shadow: 0 0 0 1px var(--toggled); }
  .view { display: block; width: 100%; height: 88px; }
  canvas { display: block; width: 100%; height: 100%; }
  .name { display: flex; align-items: center; justify-content: center; gap: 4px; height: 18px; font-size: 13px; font-weight: 500; }
  .name > :global(.icon) { color: var(--toggled); }
</style>
