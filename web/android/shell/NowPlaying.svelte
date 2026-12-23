<script lang="ts">
  // Now Playing, a sheet over the whole screen, arranged after Auxio. The mini player's cover grows into the big one, and the sheet
  // follows the finger both ways: the parent swipes it open from the mini player (begin, follow, release).
  import { tick, untrack } from "svelte";
  import { PLAYER_MIN_DB } from "../../../shared/defaults";
  import { dbToPos, posToDb } from "../../../shared/taper";
  import { app, player } from "../../core";
  import { goArtist, toggleLike, trackMenu } from "../../player/actions";
  import { cycleRepeat, gainLabel, gainMenu, muted, repeatMenu, repeatName, setPlayerDb, toggleMute, volumeText } from "../../player/controls.svelte";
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
  import Queue from "./Queue.svelte";
  import { ui } from "./state.svelte";

  /** The mini player, where the cover grows from. */
  let { mini }: { mini: () => HTMLElement | undefined } = $props();

  const t = $derived(player.current!);
  const liked = $derived(lib.liked.has(t.id));
  const dur = $derived(player.durationSec || t.durationSec || 0);
  let scrub = $state<number | null>(null);
  const pos = $derived(Math.min(scrub ?? player.timeSec, dur || Infinity));
  function seeked() { if (scrub !== null) { player.seek(scrub); scrub = null; } }
  const db = $derived(app.settings.playerVolumeDb);
  const gain = $derived(gainLabel());
  const open = (e: MouseEvent, items: ReturnType<typeof gainMenu>) => nav.openMenu(e, items);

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
  <div class="bg" bind:this={bg}></div>
  <div class="body" bind:this={body}>
    <header class="fade">
      <button class="nav-btn press" aria-label="Collapse" onclick={() => ui.closeNow()}><Icon name="chevron-down" size={22} /></button>
      <div class="what"><b>Now playing</b><span class="ellipsis">{t.album}</span></div>
      <button class="nav-btn press" aria-label="Sound settings" onclick={() => ui.openSound()}><Icon name="adjustments" size={22} /></button>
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
      <button class="nav-btn press like" class:liked aria-label={liked ? "Unlike" : "Like"} aria-pressed={liked} onclick={() => toggleLike([t.id])}><Icon name={liked ? "star-filled" : "star"} size={22} /></button>
      <button class="nav-btn press" aria-label="More" onclick={(e) => open(e, trackMenu(t))}><Icon name="dots-vertical" size={22} /></button>
    </div>
    <div class="seek fade">
      <Slider label="Position" text={fmtTime(pos)} value={pos} max={dur || 1} step={0.1} oninput={(v) => (scrub = v)} onrelease={seeked} />
      <div class="times"><span>{fmtTime(pos, true)}</span><span>{fmtTime(dur, true)}</span></div>
    </div>
    <div class="transport fade">
      <button class="press round" class:on={player.repeat === "all"} class:one={player.repeat === "one"} aria-label={repeatName()} onclick={cycleRepeat}
        oncontextmenu={(e) => open(e, repeatMenu())}><Icon name={player.repeat === "one" ? "repeat-once" : "repeat"} size={20} /></button>
      <button class="press skip" aria-label="Previous track" onclick={() => player.prev()}><Icon name="player-track-prev" size={24} /></button>
      <button class="press play" aria-label={player.playing ? "Pause" : "Play"} onclick={() => player.toggle()}><Icon name={player.playing ? "player-pause" : "player-play"} size={30} /></button>
      <button class="press skip" aria-label="Next track" onclick={() => player.next()}><Icon name="player-track-next" size={24} /></button>
      <button class="press round" class:on={player.shuffle} aria-pressed={player.shuffle} aria-label="Shuffle" onclick={() => (player.shuffle = !player.shuffle)}><Icon name="arrows-shuffle" size={20} /></button>
    </div>
    <div class="volume fade">
      <button class="nav-btn press" aria-label={muted() ? "Unmute" : "Mute"} onclick={toggleMute}><Icon name={muted() ? "volume-off" : "volume"} size={20} /></button>
      <div class="vol"><Slider label="Player volume" text={volumeText()} value={dbToPos(db, PLAYER_MIN_DB, 0)} min={0} max={1} step={0.005} oninput={(p) => setPlayerDb(posToDb(p, PLAYER_MIN_DB, 0))} /></div>
      <button class="press gain" aria-label="Gain: {gain}" onclick={(e) => open(e, gainMenu())}>{gain}</button>
    </div>
    <div class="tools fade">
      <button class="press" class:on={ui.lyrics} aria-pressed={ui.lyrics} onclick={() => (ui.lyrics = !ui.lyrics)}><Icon name="microphone-2" size={18} />Lyrics</button>
      <button class="press" onclick={() => nav.toggleSpatial()}><Icon name="cube" size={18} />Visualiser</button>
    </div>
    <div class="peek"></div>
  </div>
  <div class="queued fade"><Queue bind:this={queue} body={() => body} /></div>
  {#if ui.spatial && ui.now}<div class="spatial noswipe" transition:rise><SpatialView /></div>{/if}
</div>
<style>
  .now { position: absolute; inset: 0; z-index: 20; visibility: hidden; touch-action: none; }
  /* under the body, which stays unpositioned so that the cover's offsets are the sheet's */
  .bg { position: absolute; inset: 0; z-index: -1; background: var(--bg1); }
  .body { display: flex; flex-direction: column; height: 100%; }
  header { flex: none; display: flex; align-items: center; height: 56px; padding: 0 8px; }
  header button, .meta > button, .volume .nav-btn { width: 44px; height: 44px; }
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
  h2 { font-size: 20px; font-weight: 700; line-height: 26px; }
  .artist, .album { font-size: 14px; line-height: 20px; color: var(--text2); }
  .note { font-size: 12px; color: var(--text2); }
  .alone { display: flex; align-items: center; gap: 4px; padding: 0 4px 0 6px; border-radius: 4px; background: #3766ad40; font-size: 12px; line-height: 18px; }
  .like.liked { color: var(--primary); }
  .seek { flex: none; padding: 8px 24px 0; }
  .seek :global(.slider), .volume :global(.slider) { padding: 14px 0; margin: 0; }
  .times { display: flex; justify-content: space-between; margin-top: -6px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text2); }
  .transport { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 8px 24px; }
  .transport button { display: flex; align-items: center; justify-content: center; }
  .round { width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--control-border); color: var(--text2); }
  .skip { width: 60px; height: 60px; border-radius: 12px; background: var(--bg2); }
  .play { width: 72px; height: 72px; border-radius: 16px; background: var(--primary); color: var(--primary-text); }
  .round.on { border-color: var(--toggled); color: var(--toggled); }
  .round.one { border-color: var(--repeat-one); color: var(--repeat-one); }
  .volume { flex: none; display: flex; align-items: center; gap: 6px; padding: 0 16px; }
  .vol { flex: 1; min-width: 0; }
  .gain { flex: none; min-width: 52px; height: 32px; padding: 0 8px; border-radius: 6px; background: var(--bg2); font-size: 12px; font-weight: 600; text-align: center; color: var(--text2); }
  .tools { flex: none; display: flex; justify-content: center; gap: 12px; padding: 4px 0 8px; }
  .tools button { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border-radius: 8px; font-size: 13px; font-weight: 600; color: var(--text2); }
  .tools button.on { background: var(--bg3); color: var(--text); }
  .peek { flex: none; height: 56px; }
  .queued { position: absolute; inset: 0; pointer-events: none; }
  .spatial { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--bg1); touch-action: auto; }
  .spatial > :global(*) { flex: 1; min-height: 0; }
</style>
