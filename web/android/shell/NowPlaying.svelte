<script lang="ts">
  // Now Playing, a sheet over the whole screen, arranged after Auxio. The mini player's cover grows into the big one, and the sheet
  // follows the finger both ways: the parent swipes it open from the mini player (begin, follow, release).
  import { tick, untrack } from "svelte";
  import { app, player } from "../../core";
  import { loud } from "../../eq/loud.svelte";
  import { cycleRepeat, goArtist, repeatMenu, toggleLike, trackMenu } from "../../player/actions";
  import { theatre } from "../../player/theatre/state.svelte";
  import { volume } from "../../player/volume";
  import { albumKeyOf, lib } from "../../player/library.svelte";
  import LyricsPanel from "../../player/LyricsPanel.svelte";
  import { fmtTime, nav } from "../../player/nav.svelte";
  import { hearAll, heard } from "../../player/spatial/isolate.svelte";
  import SpatialView from "../../player/spatial/SpatialView.svelte";
  import Art from "../../player/ui/Art.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Slider from "../../player/ui/Slider.svelte";
  import SpatialBadge from "../../player/ui/SpatialBadge.svelte";
  import { fade, rise, sheet, swipeY } from "../../motion";
  import Backdrop from "./Backdrop.svelte";
  import Queue from "./Queue.svelte";
  import SeekBar from "./SeekBar.svelte";
  import { ui } from "./state.svelte";

  /** The mini player, where the cover grows from. */
  let { mini }: { mini: () => HTMLElement | undefined } = $props();

  const t = $derived(player.current!);
  const liked = $derived(lib.liked.has(t.id));
  const repeatName = $derived(player.repeat === "off" ? "Repeat: Off" : player.repeat === "all" ? "Repeat" : "Repeat One");
  const open = (e: MouseEvent, items: ReturnType<typeof trackMenu>) => nav.openMenu(e, items);

  // ---------- the sheet ----------
  let root: HTMLDivElement, bg: HTMLDivElement, cover: HTMLDivElement, body = $state<HTMLDivElement>();
  let queue = $state<Queue>();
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
    root.style.clipPath = p < 1 ? `inset(0 0 ${k * geo.travel}px 0)` : ""; // not behind the bottom bar, which may be see-through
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

  // down closes; up pulls the queue
  let pulling = false;
  const swipe = {
    start: (down: boolean) => {
      if (ui.queue) return false;
      pulling = !down;
      if (pulling) queue?.begin(); else begin();
      return true;
    },
    move: (dy: number) => (pulling ? queue?.follow(dy) : follow(dy)),
    end: (_: number, vy: number) => (pulling ? queue?.release(vy) : release(vy)),
  };
</script>
<svelte:window onresize={() => { if (ui.now) { measure(); s.refresh(); } }} />
<div class="now" bind:this={root} inert={!ui.now} use:swipeY={swipe} role="dialog" aria-label="Now Playing">
  <div class="bg" bind:this={bg}>{#if ui.backdrop}<Backdrop id={t.hasArt ? t.id : null} />{/if}</div>
  <div class="body" bind:this={body}>
    <header class="fade">
      <button class="nav-btn press" aria-label="Collapse" onclick={() => ui.closeNow()}><Icon name="chevron-down" size={22} /></button>
      <span class="balance"></span>
      <div class="what"><b>Now playing</b><span class="ellipsis">{t.album}</span></div>
      <button class="nav-btn press" aria-label="Theatre mode" onclick={() => theatre.show()}><Icon name="maximize" size={20} /></button>
      <button class="nav-btn press" aria-label="More" onclick={(e) => open(e, trackMenu(t))}><Icon name="dots-vertical" size={22} /></button>
    </header>
    {#if app.overWarning !== null}<div class="cut fade" role="alert"><Icon name="alert-triangle" size={16} /><span>Silent: the phone volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%.</span><button class="press change" onclick={() => ui.openSound("gear")}>Change limit</button></div>{/if}
    <div class="stage">
      <div class="square">
        <div class="cover" class:hidden={ui.lyrics && ui.now} bind:this={cover}><Art id={t.hasArt ? t.id : null} size={384} radius={12} /></div>
      </div>
      {#if ui.lyrics && ui.now}<div class="lyrics scrolls noswipe fade" transition:fade><LyricsPanel /></div>{/if}
    </div>
    <div class="meta fade">
      <div class="tx">
        <div class="title"><h2 class="ellipsis">{t.title}</h2>{#if t.spatial}<SpatialBadge on={ui.spatial} onclick={() => nav.toggleSpatial()} />{/if}</div>
        <button class="ellipsis artist press" onclick={() => goArtist(t)}>{t.artist}</button>
        <button class="ellipsis album press" onclick={() => nav.go({ kind: "album", key: albumKeyOf(t) })}>{t.album}</button>
        {#if player.gaining}<span class="note">Measuring loudness…</span>
        {:else if player.measured[t.id] !== undefined}<span class="note">Measuring the loudness of this song {Math.round(player.measured[t.id]! * 100)}%</span>{/if}
        {#if heard()}<button class="alone press" aria-label="Isolated: {heard()}. Hear all" onclick={hearAll}><span class="ellipsis">{heard()}</span><Icon name="x" size={12} /></button>{/if}
      </div>
      <button class="nav-btn press like" class:liked aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} onclick={() => toggleLike([t.id])}><Icon name={liked ? "star-filled" : "star"} size={28} /></button>
    </div>
    <div class="modes fade">
      <button class="press mode" class:on={ui.lyrics} aria-pressed={ui.lyrics} aria-label="Lyrics" onclick={() => (ui.lyrics = !ui.lyrics)}><Icon name="microphone-2" size={22} /></button>
      <button class="press mode" aria-label="Visualiser" onclick={() => nav.toggleSpatial()}><Icon name="cube" size={22} /></button>
      <span class="gap"></span>
      <button class="press mode big" class:on={player.repeat === "all"} class:one={player.repeat === "one"} aria-label={repeatName} onclick={cycleRepeat}
        oncontextmenu={(e) => open(e, repeatMenu())}><Icon name={player.repeat === "one" ? "repeat-once" : "repeat"} size={28} /></button>
      <button class="press mode big" class:on={player.shuffle} aria-pressed={player.shuffle} aria-label="Shuffle" onclick={() => (player.shuffle = !player.shuffle)}><Icon name="arrows-shuffle" size={28} /></button>
    </div>
    <div class="seek fade">
      <SeekBar shown={ui.now && !ui.queue && !ui.spatial}>
        <button class="press skip" aria-label="Previous track" onclick={() => player.prev()}><Icon name="player-track-prev" size={30} /></button>
        <button class="press play" aria-label={player.playing ? "Pause" : "Play"} onclick={() => player.toggle()}><Icon name={player.playing ? "player-pause" : "player-play"} size={40} /></button>
        <button class="press skip" aria-label="Next track" onclick={() => player.next()}><Icon name="player-track-next" size={30} /></button>
      </SeekBar>
    </div>
    <div class="volume fade">
      <button class="nav-btn press" aria-label={volume.muted ? "Unmute" : "Mute"} onclick={() => volume.mute()}><Icon name={volume.muted ? "volume-off" : "volume"} size={20} /></button>
      <div class="vol"><Slider label="Player volume" text={volume.text} value={volume.pos} min={0} max={1} step={0.005} oninput={(p) => volume.setPos(p)} /></div>
      <button class="press gain" aria-label={loud.spoken} onclick={() => ui.openSound("gear")}>{loud.text}</button>
    </div>
    <div class="peek"></div>
  </div>
  <div class="queued fade"><Queue bind:this={queue} body={() => body} /></div>
  {#if ui.spatial && ui.now}<div class="spatial noswipe" transition:rise><SpatialView /></div>{/if}
</div>
<style>
  .now { position: absolute; top: env(safe-area-inset-top); left: env(safe-area-inset-left); right: env(safe-area-inset-right); bottom: calc(var(--bar) + env(safe-area-inset-bottom)); z-index: 20; visibility: hidden; touch-action: none; }
  /* under the body, which stays unpositioned so that the cover's offsets are the sheet's */
  .bg { position: absolute; inset: 0; z-index: -1; background: var(--bg1); }
  .body { display: flex; flex-direction: column; height: 100%; }
  header { flex: none; display: flex; align-items: center; height: 52px; padding: 0 8px; }
  header button, .balance, .volume .nav-btn { flex: none; width: 44px; height: 44px; }
  .meta > button { width: 52px; height: 52px; }
  .what { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; line-height: 18px; }
  .what b { font-size: 14px; font-weight: 600; }
  .what span { max-width: 100%; font-size: 12px; color: var(--text2); }
  .cut { flex: none; display: flex; gap: 8px; margin: 0 16px; font-size: 13px; line-height: 18px; }
  .cut > :global(.icon) { color: var(--error); }
  .change { flex: none; font-weight: 600; color: var(--link); }
  .stage { flex: 1; min-height: 0; position: relative; margin: 8px 24px; }
  /* the cover is the largest square that fits; its own box, so the sheet can measure it */
  .square { height: 100%; container-type: size; }
  .cover { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); margin: calc((100cqh - min(100cqw, 100cqh)) / 2) auto 0; transform-origin: 0 0; }
  .cover > :global(.art) { width: 100% !important; height: 100% !important; }
  .hidden { visibility: hidden; }
  .lyrics { position: absolute; inset: 0; display: flex; touch-action: pan-y; }
  .lyrics > :global(aside) { flex: 1; width: 100% !important; background: none; }
  .lyrics :global(aside > header) { display: none; }
  .meta { flex: none; display: flex; align-items: center; gap: 0; padding: 0 12px 0 24px; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
  .tx > * { max-width: 100%; }
  .title { display: flex; align-items: center; min-width: 0; }
  h2 { font-size: 27px; font-weight: 800; line-height: 34px; }
  .artist { font-size: 18px; font-weight: 600; line-height: 26px; }
  .album { font-size: 14px; line-height: 20px; color: var(--text2); }
  /* over the backdrop the grey text is lighter */
  .now { --text2: #c9cbd1; }
  .note { font-size: 12px; color: var(--text2); }
  .alone { display: flex; align-items: center; gap: 4px; padding: 0 4px 0 6px; border-radius: 4px; background: #3766ad40; font-size: 12px; line-height: 18px; }
  .like.liked { color: var(--primary); }
  .modes { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 16px; }
  .gap { flex: 1; }
  .mode { display: flex; align-items: center; justify-content: center; width: 48px; height: 44px; border-radius: 14px; background: #30303299; color: var(--text2); }
  .mode.big { width: 68px; height: 52px; border-radius: 26px; }
  .mode.on { background: var(--primary); color: var(--primary-text); }
  .mode.one { background: var(--repeat-one); color: var(--frame); }
  .seek { flex: none; }
  .seek :global(.area) { height: 148px; }
  .seek button { display: flex; align-items: center; justify-content: center; border-radius: 50%; }
  .skip { width: 68px; height: 68px; background: #0a0a0bb3; }
  .play { width: 92px; height: 92px; background: color-mix(in srgb, var(--primary) 85%, transparent); color: var(--primary-text); }
  .volume :global(.slider) { padding: 14px 0; margin: 0; }
  .volume { flex: none; display: flex; align-items: center; gap: 6px; padding: 0 16px; }
  .vol { flex: 1; min-width: 0; }
  .gain { flex: none; min-width: 52px; height: 32px; padding: 0 8px; border-radius: 6px; background: var(--bg2); font-size: 12px; font-weight: 600; text-align: center; color: var(--text2); }
  .peek { flex: none; height: 48px; }
  .queued { position: absolute; inset: 0; pointer-events: none; }
  .spatial { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg1); touch-action: auto; }
  .spatial > :global(*) { flex: 1; min-height: 0; }
  /* a small phone: the cover keeps most of what is left */
  @media (max-height: 700px) {
    header { height: 44px; }
    .stage { margin: 4px 24px; }
    h2 { font-size: 22px; line-height: 28px; }
    .artist { font-size: 15px; line-height: 20px; }
    .album { display: none; }
    .modes { padding: 2px 16px; }
    .mode { height: 38px; }
    .mode.big { height: 44px; }
    .seek :global(.area) { height: 112px; }
    .skip { width: 56px; height: 56px; }
    .play { width: 76px; height: 76px; }
    .volume :global(.slider) { padding: 9px 0; }
  }
</style>
