<script lang="ts">
  // Now Playing, a sheet over the whole screen, after Apple Music: cover, song, seek, transport, volume, and at the foot lyrics,
  // sound output and queue, which take the cover's place in the same page. The mini player's cover grows into the big one, and the
  // sheet follows the finger both ways: the parent swipes it open from the mini player (begin, follow, release).
  import { tick, untrack } from "svelte";
  import { app, player } from "../../core";
  import { loud } from "../../eq/loud.svelte";
  import { goArtist, toggleLike, trackMenu } from "../../player/actions";
  import { theatre } from "../../player/theatre/state.svelte";
  import { volume } from "../../player/volume";
  import { lib } from "../../player/library.svelte";
  import LyricsPanel from "../../player/LyricsPanel.svelte";
  import { nav } from "../../player/nav.svelte";
  import { hearAll, heard } from "../../player/spatial/isolate.svelte";
  import SpatialView from "../../player/spatial/SpatialView.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Slider from "../../player/ui/Slider.svelte";
  import SpatialBadge from "../../player/ui/SpatialBadge.svelte";
  import { fade, flip, rise, sheet, swipeY } from "../../motion";
  import { khz } from "../usb/format";
  import { bitPerfect } from "../usb/pure";
  import { usb } from "../usb/usb.svelte";
  import Backdrop from "./Backdrop.svelte";
  import Queue from "./Queue.svelte";
  import SeekBar from "./SeekBar.svelte";
  import { ui } from "./state.svelte";

  /** The mini player, where the cover grows from. */
  let { mini }: { mini: () => HTMLElement | undefined } = $props();

  const t = $derived(player.current!);
  const liked = $derived(lib.liked.has(t.id));
  const mode = $derived(ui.queue ? "queue" : ui.lyrics ? "lyrics" : "art");
  let seeking = $state(false);

  // the file's kind, and what the DAC was opened with while the song goes there
  const dac = $derived(usb.active ? usb.status : null);
  const kind = $derived([
    t.format.toUpperCase() + (dac?.rate && dac.sourceBits ? ` ${dac.sourceBits}/${khz(dac.rate).replace(" kHz", "")}` : ""),
    ...(player.pure ? [bitPerfect(dac, usb.contextRate) ? "Pure · bit-perfect" : "Pure"] : []),
  ].join(" · "));
  /** Under the output button: the DAC the song goes to, else the loudness gain. */
  const out = $derived(dac?.device ?? (usb.on ? "Normal output" : loud.spoken));

  const more = (e: MouseEvent) => nav.openMenu(e, [...trackMenu(t), "sep",
    { label: "Visualiser", icon: "cube", run: () => nav.toggleSpatial() },
    { label: "Theatre mode", icon: "maximize", run: () => theatre.show() },
  ]);
  const output = (e: MouseEvent) => nav.openMenu(e, [
    { label: "Sound settings", icon: "adjustments", run: () => ui.openSound() },
    { label: `Loudness and volume limit (${loud.text})`, icon: "volume", run: () => ui.openSound("gear") },
    { label: "USB DAC output", icon: "plug", run: () => { nav.main.page = "advanced"; nav.openTab("main"); } },
  ]);
  const showQueue = () => { ui.queue = !ui.queue; if (!ui.queue) ui.adding = false; };
  const showLyrics = () => { ui.lyrics = ui.queue || !ui.lyrics; ui.queue = false; };
  const showCover = () => { ui.queue = ui.lyrics = false; };

  // ---------- the cover shrinks into the header, and grows back ----------
  let root: HTMLDivElement, bg: HTMLDivElement, cover: HTMLDivElement, big = $state<HTMLDivElement>();
  let small = $state<HTMLButtonElement>();
  let was = false;
  $effect.pre(() => {
    const compact = mode !== "art";
    untrack(() => {
      if (compact === was) return;
      was = compact;
      const from = ui.now ? (compact ? big : small)?.getBoundingClientRect() : null;
      if (from) void tick().then(() => { const node = compact ? small : big; if (node) flip(node, from); });
    });
  });

  // ---------- the sheet ----------
  /** Where the sheet and the cover start: measured when a move begins, never while the finger moves. */
  const geo = { travel: 0, x: 0, y: 0, scale: 1 };
  let art: HTMLElement | null = null, under: HTMLElement | null = null, faded: HTMLElement[] = [];
  function measure() {
    under = mini() ?? null;
    art = under?.querySelector<HTMLElement>(".cover") ?? null;
    faded = [...root.querySelectorAll<HTMLElement>(".fade")];
    if (!under || !art) return;
    const a = art.getBoundingClientRect(), m = under.getBoundingClientRect(), r = root.parentElement!.getBoundingClientRect();
    // offsets ignore transforms: these are where the big cover rests
    geo.travel = m.top - r.top;
    geo.x = a.left - r.left - cover.offsetLeft;
    geo.y = a.top - m.top - cover.offsetTop;
    geo.scale = a.width / (cover.offsetWidth || 1);
  }
  const s = sheet((p) => {
    const k = 1 - p;
    root.style.visibility = p > 0 ? "visible" : "hidden";
    root.style.transform = p < 1 ? `translateY(${k * geo.travel}px)` : "";
    root.style.borderRadius = p < 1 ? "28px 28px 0 0" : "";
    cover.style.transform = p < 1 ? `translate(${k * geo.x}px, ${k * geo.y}px) scale(${geo.scale + (1 - geo.scale) * p})` : "";
    bg.style.opacity = String(Math.min(1, p * 3));
    for (const e of faded) e.style.opacity = String(Math.min(1, Math.max(0, (p - 0.3) / 0.6)));
    if (under) under.style.opacity = String(Math.max(0, 1 - p * 5));
    if (art) art.style.visibility = p > 0 ? "hidden" : "";
  });
  let goal = false, held = false, from = 0;
  $effect(() => {
    const show = ui.now;
    void tick().then(() => untrack(() => {
      if (held || show === goal) return;
      goal = show;
      measure();
      s.to(show);
    }));
  });
  $effect(() => () => { if (under) under.style.opacity = ""; if (art) art.style.visibility = ""; });
  export function begin() { held = true; from = s.p; measure(); }
  /** `dy`: pixels the finger moved, down is positive. */
  export function follow(dy: number) { s.drag(from - dy / (geo.travel || 1)); }
  export function release(vy: number) {
    held = false;
    const h = geo.travel || 1, show = s.p - (vy / h) * 0.2 > 0.5;
    goal = show;
    s.to(show, -vy / h);
    if (show) ui.now = true; else ui.closeNow();
  }

  // down closes (the queue first); up opens the queue
  let turn: "sheet" | "queue" = "sheet";
  const swipe = {
    start: (down: boolean) => {
      turn = down && !ui.queue ? "sheet" : "queue";
      if (turn === "sheet") begin();
      return true;
    },
    move: (dy: number) => { if (turn === "sheet") follow(dy); },
    end: (dy: number, vy: number) => {
      if (turn === "sheet") release(vy);
      else if (ui.queue ? dy > 60 || vy > 500 : dy < -60 || vy < -500) showQueue();
    },
  };
</script>
<svelte:window onresize={() => { if (ui.now) { measure(); s.refresh(); } }} />
{#snippet who()}
  <div class="tx">
    <div class="title"><h2 class="ellipsis">{t.title}</h2>{#if t.spatial}<SpatialBadge on={ui.spatial} onclick={() => nav.toggleSpatial()} />{/if}</div>
    <button class="ellipsis artist press" onclick={() => goArtist(t)}>{t.artist}</button>
    {#if player.gaining}<span class="note">Measuring loudness…</span>
    {:else if player.measured[t.id] !== undefined}<span class="note">Measuring the loudness of this song {Math.round(player.measured[t.id]! * 100)}%</span>{/if}
    {#if heard()}<button class="alone press" aria-label="Isolated: {heard()}. Hear all" onclick={hearAll}><span class="ellipsis">{heard()}</span><Icon name="x" size={12} /></button>{/if}
  </div>
  <button class="circ glass press like" class:liked aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} onclick={() => toggleLike([t.id])}><Icon name={liked ? "star-filled" : "star"} size={21} /></button>
  <button class="circ glass press" aria-label="More" onclick={more}><Icon name="dots-vertical" size={21} /></button>
{/snippet}
<div class="now m-{mode}" class:seeking bind:this={root} inert={!ui.now} use:swipeY={swipe} role="dialog" aria-label="Now Playing">
  <div class="bg" bind:this={bg}>{#if ui.backdrop}<Backdrop id={t.hasArt ? t.id : null} />{/if}</div>
  <div class="body">
    <button class="grab fade" aria-label="Collapse" onclick={() => ui.closeNow()}><span></span></button>
    {#if app.overWarning !== null}<div class="cut fade" role="alert"><Icon name="alert-triangle" size={16} /><span>Silent: the phone volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%.</span><button class="press change" onclick={() => ui.openSound("gear")}>Change limit</button></div>{/if}
    <div class="stage">
      <div class="square">
        <div class="cover" class:hidden={mode !== "art"} bind:this={cover}><div class="big" bind:this={big}><Art id={t.hasArt ? t.id : null} size={384} radius={14} /></div></div>
      </div>
      {#if mode !== "art"}
        <div class="compact fade">
          <div class="head">
            <button class="small" aria-label="Show cover" bind:this={small} onclick={showCover}><Art id={t.hasArt ? t.id : null} size={56} radius={8} /></button>
            {@render who()}
          </div>
          {#if mode === "queue"}<Queue />
          {:else if ui.now}<div class="lyrics noswipe" transition:fade><LyricsPanel /></div>{/if}
        </div>
      {/if}
    </div>
    {#if mode === "art"}<div class="meta fade">{@render who()}</div>{/if}
    <div class="seek fade">
      <SeekBar shown={ui.now && !ui.spatial} bind:seeking>
        {#snippet badge()}<span class="format glass">{kind}</span>{/snippet}
      </SeekBar>
    </div>
    <div class="transport fade">
      <button class="press" aria-label="Previous track" onclick={() => player.prev()}><Icon name="player-track-prev" size={38} /></button>
      <button class="press play" aria-label={player.playing ? "Pause" : "Play"} onclick={() => player.toggle()}><Icon name={player.playing ? "player-pause" : "player-play"} size={48} /></button>
      <button class="press" aria-label="Next track" onclick={() => player.next()}><Icon name="player-track-next" size={38} /></button>
    </div>
    {#if mode !== "queue" && player.pure}
      <!-- the slider would do nothing: it says so instead -->
      <div class="volume fade pure" role="status">Pure is on: Dreepy's volume is off. Set it on the DAC</div>
    {:else if mode !== "queue"}
      <div class="volume fade">
        <button class="press mute" aria-label={volume.muted ? "Unmute" : "Mute"} onclick={() => volume.mute()}><Icon name="volume-off" size={18} /></button>
        <div class="vol"><Slider label="Player volume" text={volume.text} value={volume.pos} min={0} max={1} step={0.005} oninput={(p) => volume.setPos(p)} /></div>
        <span class="loudest"><Icon name="volume" size={18} /></span>
      </div>
    {/if}
    <div class="foot fade">
      <button class="press" aria-label="Lyrics" aria-pressed={mode === "lyrics"} onclick={showLyrics}><span class="ic"><Icon name="microphone-2" size={23} /></span></button>
      <button class="press output" aria-label="Sound output" onclick={output}><span class="ic"><Icon name="headphones" size={23} /></span><span class="name ellipsis">{out}</span></button>
      <button class="press" aria-label="Queue" aria-pressed={mode === "queue"} onclick={showQueue}><span class="ic"><Icon name="playlist" size={23} /></span></button>
    </div>
  </div>
  {#if ui.spatial && ui.now}<div class="spatial noswipe" transition:rise><SpatialView /></div>{/if}
</div>
<style>
  .now { position: absolute; inset: 0; z-index: 30; visibility: hidden; overflow: hidden; touch-action: none; --bg1: #121213; --text2: #ffffffa8; }
  /* under the body, which stays unpositioned so that the cover's offsets are the sheet's */
  .bg { position: absolute; inset: 0; z-index: -1; background: var(--bg1); }
  .body { display: flex; flex-direction: column; height: 100%; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  .grab { flex: none; align-self: center; width: 96px; height: 28px; display: flex; align-items: center; justify-content: center; }
  .grab span { width: 40px; height: 5px; border-radius: 3px; background: #ffffff66; }
  .cut { flex: none; display: flex; gap: 8px; margin: 0 24px 4px; font-size: 13px; line-height: 18px; }
  .cut > :global(.icon) { color: var(--error); }
  .change { flex: none; font-weight: 600; color: var(--link); }
  .stage { flex: 1; min-height: 0; position: relative; margin: 4px 0; }
  /* the cover is the largest square that fits; its own box, so the sheet can measure it */
  .square { position: absolute; inset: 0 24px; container-type: size; }
  .cover { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); margin: calc((100cqh - min(100cqw, 100cqh)) / 2) auto 0; transform-origin: 0 0; }
  .big { width: 100%; height: 100%; transform-origin: 0 0; }
  .big > :global(.art) { width: 100% !important; height: 100% !important; box-shadow: 0 16px 40px #0007; }
  .hidden { visibility: hidden; }
  .compact { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .head, .meta { flex: none; display: flex; align-items: center; gap: 10px; padding: 0 24px; }
  .meta { min-height: 60px; }
  .small { flex: none; width: 56px; height: 56px; margin-right: 2px; transform-origin: 0 0; position: relative; z-index: 1; }
  .small > :global(.art) { width: 100% !important; height: 100% !important; }
  .lyrics { flex: 1; min-height: 0; display: flex; margin-top: 8px; touch-action: pan-y; }
  .lyrics > :global(aside) { flex: 1; width: 100% !important; background: none; }
  .lyrics :global(aside > header) { display: none; }
  .lyrics :global(.list) { padding: 8px 16px 40px; }
  .lyrics :global(.line) { font-size: 25px; line-height: 32px; font-weight: 800; padding-block: 9px; }
  .lyrics :global(button.line) { color: #ffffff70; }
  .lyrics :global(button.line.past) { color: #ffffff40; }
  .lyrics :global(button.line.now) { color: #fff; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
  .tx > * { max-width: 100%; }
  .title { display: flex; align-items: center; gap: 6px; min-width: 0; }
  h2 { font-size: 21px; font-weight: 700; line-height: 26px; }
  .artist { font-size: 17px; line-height: 23px; color: var(--text2); }
  .head h2 { font-size: 15px; line-height: 20px; }
  .head .artist { font-size: 13px; line-height: 18px; }
  .note { font-size: 12px; color: var(--text2); }
  .alone { display: flex; align-items: center; gap: 4px; padding: 0 4px 0 6px; border-radius: 4px; background: #ffffff24; font-size: 12px; line-height: 18px; }
  .like.liked { color: #6ea8ff; }
  .seek { flex: none; position: relative; z-index: 1; margin-top: 8px; }
  .format { max-width: 100%; padding: 1px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; line-height: 16px; white-space: nowrap; box-shadow: none; }
  .transport { flex: none; display: flex; align-items: center; justify-content: center; gap: 32px; height: 84px; }
  .transport button { display: flex; align-items: center; justify-content: center; width: 76px; height: 72px; border-radius: 36px; }
  .volume { flex: none; display: flex; align-items: center; gap: 4px; padding: 0 12px; }
  .mute { flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; color: var(--text2); }
  .mute[aria-label=Unmute] { color: #fff; }
  .loudest { flex: none; display: flex; justify-content: center; width: 40px; color: var(--text2); }
  .vol { flex: 1; min-width: 0; }
  .volume :global(.slider) { padding: 14px 0; margin: 0; }
  .volume :global(.track) { height: 7px; border-radius: 4px; background: #ffffff33; }
  .volume :global(.fill) { background: #ffffffc8; }
  .foot { flex: none; display: flex; align-items: flex-start; justify-content: space-around; height: 70px; padding: 4px 16px 0; }
  .foot button { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 116px; min-height: 48px; color: #ffffffc8; }
  .ic { display: flex; align-items: center; justify-content: center; width: 46px; height: 38px; border-radius: 10px; }
  [aria-pressed=true] .ic { background: #ffffffd8; color: #222; }
  .name { max-width: 100%; font-size: 12px; font-weight: 600; line-height: 16px; }
  /* while seeking there is only the time and the bars */
  .seeking .transport, .seeking .volume, .seeking .foot { visibility: hidden; }
  .spatial { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg1); touch-action: auto; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
  .spatial > :global(*) { flex: 1; min-height: 0; }
  /* a small phone: the cover keeps most of what is left */
  @media (max-height: 700px) {
    .grab { height: 18px; }
    .meta { min-height: 46px; }
    h2 { font-size: 18px; line-height: 22px; }
    .artist { font-size: 14px; line-height: 19px; }
    .seek { margin-top: 2px; --seek-h: 52px; }
    .transport { height: 62px; }
    .transport button { height: 56px; }
    .volume :global(.slider) { padding: 9px 0; }
    .mute { height: 30px; }
    .foot { height: 58px; padding-top: 0; }
    .foot button { gap: 0; min-height: 44px; }
    .ic { height: 34px; }
  }
  .volume.pure { justify-content: center; font-size: 12px; color: var(--text2); text-align: center; }
</style>
