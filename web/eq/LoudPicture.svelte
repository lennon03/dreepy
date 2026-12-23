<script lang="ts">
  // How loud each part of the sound is, against loud: the line sinks as the volume goes down, and the boost holds bass and treble up.
  // It is the volume: drag it, use the arrows, or the wheel. It redraws only when something changes.
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { askedDb } from "../../shared/loud";
  import { combinedResponseDb } from "../../shared/math";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { app } from "../core";
  import { loud } from "./loud.svelte";

  /** `height` in px. `grip`: the round handle, and the wheel only once focused (the picture scrolls with its page). */
  let { height, grip = false }: { height: number; grip?: boolean } = $props();

  const TOP = 16; // px kept over the loud line
  const N = 90, HZ = Array.from({ length: N + 1 }, (_, i) => 20 * 1000 ** (i / N)), MID = Math.round((N * 112) / 180); // about 1.5 kHz

  const flat = $derived(loud.direct || loud.muted || loud.r.silent);
  const top = $derived((TOP / height) * 100);
  const y = (db: number) => 100 - dbToPos(db, PLAYER_MIN_DB, 0) * (100 - top);
  const base = $derived(flat ? 100 : y(loud.heard));
  const boost = $derived(flat ? HZ.map(() => 0) : combinedResponseDb(loud.r.groups.flatMap((g) => g.filters), HZ, 48000));
  const points = $derived(boost.map((b, i) => `${((i / N) * 100).toFixed(2)} ${(flat ? 100 : y(loud.heard + b)).toFixed(2)}`));
  const line = (p: string[]) => "M" + p.join("L");
  const area = (p: string[]) => `${line(p)}L${p.at(-1)!.split(" ")[0]} ${base}L${p[0]!.split(" ")[0]} ${base}Z`;
  /** Where the volume asks for more than the song or the limit can give. */
  const asked = $derived(flat ? null : askedDb(app.settings, loud.r));

  /** The boost on one side: of the group that does most there. */
  function tone(treble: boolean): string {
    let most = 0;
    for (const g of flat ? [] : loud.r.groups) {
      const main = g.filters.reduce<(typeof g.filters)[number] | null>((m, f) => (!m || Math.abs(f.gainDb) > Math.abs(m.gainDb) ? f : m), null);
      if (main && main.freq >= 1000 === treble && Math.abs(g.boostDb) > Math.abs(most)) most = g.boostDb;
    }
    return Math.abs(most) < 0.05 ? "0 dB" : `${most > 0 ? "+" : "−"}${Math.abs(most).toFixed(1)} dB`;
  }

  let from: { y: number; pos: number } | null = null;
  const pos = () => dbToPos(loud.volume ?? PLAYER_MIN_DB, PLAYER_MIN_DB, 0);
  function down(e: PointerEvent) {
    if (e.button !== 0 || loud.volume === null) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    from = { y: e.clientY, pos: pos() };
  }
  function move(e: PointerEvent) {
    if (from) loud.setVolume(posToDb(from.pos + (from.y - e.clientY) / (height - TOP), PLAYER_MIN_DB, 0));
  }
  function key(e: KeyboardEvent) {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (step === undefined || loud.volume === null) return;
    e.preventDefault();
    e.stopPropagation();
    loud.setVolume(loud.volume + step);
  }
  const wheel = (n: HTMLElement) => {
    const f = (e: WheelEvent) => {
      if ((grip && document.activeElement !== n) || loud.volume === null) return;
      e.preventDefault();
      loud.setVolume(loud.volume + (e.deltaY < 0 ? 1 : -1));
    };
    n.addEventListener("wheel", f, { passive: false });
    return { destroy: () => n.removeEventListener("wheel", f) };
  };
</script>

<div class="pic" class:off={loud.volume === null} style:height="{height}px" role="slider" tabindex="0" aria-label="Volume" aria-orientation="vertical"
  aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(pos() * 100)} aria-valuetext={loud.spoken} aria-disabled={loud.volume === null}
  use:wheel onpointerdown={down} onpointermove={move} onlostpointercapture={() => (from = null)} onkeydown={key}>
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <path class="body" d="M0 {base}H100V100H0Z" />
    <path class="bass" d={area(points.slice(0, MID + 1))} />
    <path class="treble" d={area(points.slice(MID))} />
    <path class="zero" d="M0 {base}H100" />
    <path class="loud" d="M0 {top}H100" />
    <path class="line" d={line(points)} />
  </svg>
  <span class="tag">Loud</span>
  {#if grip}
    {#if asked !== null && asked > loud.heard + 1}<i class="ask" style:top="{y(asked)}%"></i>{/if}
    <i class="grip" style:top="{base}%"></i>
  {/if}
</div>
<div class="tones" class:two={!grip}>
  <span><i class="bass"></i>Bass <em>{tone(false)}</em></span>
  <span><i class="treble"></i>Treble <em>{tone(true)}</em></span>
</div>

<style>
  .pic { position: relative; width: 100%; cursor: ns-resize; touch-action: none; user-select: none; border-radius: 6px; }
  .pic.off { cursor: default; opacity: .5; }
  svg { display: block; width: 100%; height: 100%; overflow: visible; }
  path { vector-effect: non-scaling-stroke; }
  .body { fill: #ffffff0b; }
  .bass { fill: #d9a066; opacity: .75; }
  .treble { fill: #7fb8c4; opacity: .75; }
  .zero { stroke: #ffffff30; stroke-width: 1; }
  .loud { stroke: #55565e; stroke-width: 1; stroke-dasharray: 3 4; }
  .line { fill: none; stroke: var(--text); stroke-width: 2; stroke-linejoin: round; }
  .tag { position: absolute; right: 0; top: 0; font-size: 11px; line-height: 14px; color: var(--text2); }
  .grip, .ask { position: absolute; left: 50%; border-radius: 50%; pointer-events: none; }
  .grip { width: 16px; height: 16px; margin: -8px 0 0 -8px; background: var(--text); box-shadow: 0 0 0 4px var(--row-alt); }
  .ask { width: 14px; height: 14px; margin: -7px 0 0 -7px; border: 1.5px solid var(--text-off); }
  .tones { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; margin-top: 8px; font-size: 13px; line-height: 18px; color: var(--text2); font-variant-numeric: tabular-nums; }
  .tones em { font-style: normal; color: var(--text); }
  .tones i { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; }
  .tones i.bass, .tones i.treble { opacity: 1; }
  .tones i.bass { background: #d9a066; }
  .tones i.treble { background: #7fb8c4; }
  .two { font-size: 12px; }
  .two em { display: block; margin-left: 14px; }
</style>
