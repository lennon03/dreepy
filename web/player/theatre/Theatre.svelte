<script lang="ts">
  // Theatre mode: Hummingbird's src/ui/theater.rs with theater/track.rs and playback.rs (values in docs/ui-parity.md). The queue, the
  // lyrics, the sliders and the covers are the player's own.
  import { untrack } from "svelte";
  import { app, player } from "../../core";
  import { api } from "../../core/api";
  import { host } from "../../core/host";
  import { bit } from "../../core/output.svelte";
  import { cycleRepeat, goArtist, infoMenu, repeatMenu, toggleLike } from "../actions";
  import { albumKeyOf, lib } from "../library.svelte";
  import LyricsPanel from "../LyricsPanel.svelte";
  import { fmtTime, nav } from "../nav.svelte";
  import QueuePanel from "../QueuePanel.svelte";
  import Art from "../ui/Art.svelte";
  import Icon from "../ui/Icon.svelte";
  import type { IconName } from "../ui/icons";
  import Slider from "../ui/Slider.svelte";
  import { tip } from "../ui/tip.svelte";
  import { volume, volumeWheel } from "../volume";
  import { dominantColor, toneColor } from "./color";
  import { ART_GAP, computeLayout, MIN_COLUMN_WIDTH, singleView, THUMBNAIL_SIZE, type Panel, type Playback } from "./layout";
  import { theatre } from "./state.svelte";

  let width = $state(0), height = $state(0);
  const layout = $derived(width && height ? computeLayout(width, height, theatre.queue, theatre.lyrics) : null);

  const t = $derived(player.current);
  const liked = $derived(!!t && lib.liked.has(t.id));
  const art = $derived(t?.hasArt ? api.artUrl(t.id, 512) : "");
  const dur = $derived(player.durationSec || t?.durationSec || 0);
  let scrub = $state<number | null>(null);
  const pos = $derived(Math.min(scrub ?? player.timeSec, dur || Infinity));
  function release() { if (scrub !== null) { player.seek(scrub); scrub = null; } }
  const rep = $derived(player.repeat);
  const album = () => { if (t) nav.go({ kind: "album", key: albumKeyOf(t) }); };

  // ----- the colour behind everything: read once per cover, from a small copy of it -----
  const PLAIN = "#121213";
  let color = $state(untrack(() => (art && colors.get(art)) || PLAIN));
  $effect(() => {
    const url = art;
    if (!url) { color = PLAIN; return; }
    const known = colors.get(url);
    if (known) { color = known; return; }
    let gone = false;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 128 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return;
      g.drawImage(img, 0, 0, c.width, c.height);
      const found = dominantColor(g.getImageData(0, 0, c.width, c.height).data);
      colors.set(url, found ? toneColor(found) : PLAIN);
      if (!gone) color = colors.get(url)!;
    };
    img.onerror = () => { if (!gone) color = PLAIN; };
    img.src = url;
    return () => { gone = true; };
  });

  // ----- the title row's buttons: in one column the art, the lyrics and the queue take turns -----
  const single = $derived(layout?.mode === "single");
  const shown = $derived(singleView(theatre.queue, theatre.lyrics));
  const lyricsOn = $derived(single ? shown === "lyrics" : theatre.lyrics);
  const queueOn = $derived(single ? shown === "queue" : theatre.queue);
  function show(queue: boolean, lyrics: boolean) { theatre.queue = queue; theatre.lyrics = lyrics; }

  // ----- keys and focus -----
  let root: HTMLDivElement;
  let queue = $state<{ unpick(): boolean }>();
  function onkey(e: KeyboardEvent) {
    // whatever lies over theatre mode takes Escape first; nothing under it gets it
    if (e.key !== "Escape" || e.defaultPrevented || nav.searchOpen || nav.addTo || nav.menu || nav.popover || nav.confirm) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!queue?.unpick()) theatre.close();
  }
  $effect(() => {
    nav.drawer = false;
    root.focus({ preventScroll: true });
    addEventListener("keydown", onkey, true);
    return () => removeEventListener("keydown", onkey, true);
  });
</script>

<script lang="ts" module>
  const colors = new Map<string, string>();
</script>

{#snippet button(label: string, icon: IconName, size: "s" | "m" | "l", run: () => void, cls = "", off = false)}
  <button class="ib {size} {cls}" disabled={off} onclick={run} use:tip={label}><Icon name={icon} size={size === "s" ? 18 : size === "m" ? 26 : 36} /></button>
{/snippet}

{#snippet artwork(size: number)}
  <button class="art" aria-label="Go to album" tabindex={t ? 0 : -1} style:width="{size}px" style:height="{size}px" style:border-radius="{Math.min(12, Math.max(5, size * 0.025))}px" onclick={album} disabled={!t}>
    {#if !art}<Icon name="music" size={size * 0.3} />
    {:else if size === THUMBNAIL_SIZE}<Art id={t!.id} {size} radius={0} />
    {:else}<img src={art} alt="" draggable="false" decoding="async" />{/if}
  </button>
{/snippet}

{#snippet info(compact: boolean)}
  <div class="info" class:compact role="presentation" oncontextmenu={(e) => nav.openMenu(e, infoMenu(t))}>
    <div class="text">
      {#if t}
        <button class="title ellipsis" onclick={album}>{t.title}</button>
        {#if player.gaining}<span class="artist ellipsis">Measuring loudness…</span>{:else}<button class="artist ellipsis" onclick={() => goArtist(t)}>{t.artist || "Unknown Artist"}</button>{/if}
      {:else}<span class="title ellipsis">Dreepy</span>{/if}
    </div>
    {#if t}{@render button(liked ? "Unlike" : "Like", liked ? "star-filled" : "star", "s", () => toggleLike([t.id]), liked ? "like liked" : "like")}{/if}
  </div>
{/snippet}

{#snippet controls(withInfo: boolean, withVolume: boolean)}
  <div class="controls">
    {#if withInfo}<div class="row" style:height="60px">{@render info(false)}</div>{/if}
    <div class="row" style:height="34px">
      <div class="progress">
        <div class="sl"><Slider label="Position" text={fmtTime(pos)} value={pos} max={dur || 1} step={0.1} disabled={!t} oninput={(v) => (scrub = v)} onrelease={release} /></div>
        <div class="times">
          <span>{fmtTime(pos, true)}</span><span class="dur">{fmtTime(dur, true)}</span>
          <span class="rem">-{fmtTime(Math.max(0, Math.floor(dur) - Math.floor(pos)), true)}</span>
        </div>
      </div>
    </div>
    <div class="row" style:height="64px">
      <div class="transport">
        <button class="ib s" class:on={player.shuffle} aria-pressed={player.shuffle} onclick={() => (player.shuffle = !player.shuffle)} use:tip={player.shuffle ? "Stop shuffling" : "Shuffle"}><Icon name="arrows-shuffle" size={18} /></button>
        {@render button("Previous Track", "player-track-prev", "m", () => player.prev(), "", !t)}
        {@render button(player.playing ? "Pause" : "Play", player.playing ? "player-pause" : "player-play", "l", () => player.toggle(), "play", !t)}
        {@render button("Next Track", "player-track-next", "m", () => player.next(), "", !t)}
        <button class="ib s" class:on={rep === "all"} class:one={rep === "one"} onclick={cycleRepeat} oncontextmenu={(e) => nav.openMenu(e, repeatMenu())}
          use:tip={rep === "off" ? "Repeat: Off" : rep === "all" ? "Repeat" : "Repeat One"}><Icon name={rep === "one" ? "repeat-once" : "repeat"} size={18} /></button>
      </div>
    </div>
    <!-- bit-perfect: the volume does nothing, so it is not there -->
    {#if withVolume && !bit.using}
      <div class="row" style:height="34px">
        <div class="volume">
          {@render button(volume.muted ? "Unmute" : "Mute", volume.muted ? "volume-off" : "volume", "s", () => volume.mute(), "mute")}
          <div class="sl grow" use:volumeWheel use:tip={volume.text}><Slider label="Player volume" text={volume.text} value={volume.pos} min={0} max={1} step={0.005} oninput={(p) => volume.setPos(p)} /></div>
        </div>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet compactRow()}
  <div class="thumbrow">
    {@render artwork(THUMBNAIL_SIZE)}
    <div class="fill">{@render info(true)}</div>
  </div>
{/snippet}

{#snippet column(p: Playback, max: number)}
  {#if p.kind === "large"}
    <div class="playback" style:width="{Math.min(max, Math.max(p.art, MIN_COLUMN_WIDTH))}px">
      <div class="top" style:margin-bottom="{ART_GAP}px">{@render artwork(p.art)}</div>
      {@render controls(true, true)}
    </div>
  {:else}
    <div class="playback compact" style:width="{Math.min(max, 520)}px">{@render compactRow()}{@render controls(false, p.volume)}</div>
  {/if}
{/snippet}

{#snippet panel(which: Panel, padded = true)}
  <div class="pane {which}">
    {#if which === "lyrics"}<LyricsPanel flat {padded} />{:else}<QueuePanel flat bind:this={queue} />{/if}
  </div>
{/snippet}

<div class="theatre" class:app={host.app} bind:this={root} role="dialog" aria-modal="true" aria-label="Theatre mode" tabindex="-1" style:--theatre-bg={color}>
  <div class="box" bind:clientWidth={width} bind:clientHeight={height}>
    <header>
      <div class="left">
        <img src="/icon.svg" alt="" width="18" height="18" />
        <button class="nav-btn" onclick={() => theatre.close()} use:tip={"Exit theatre mode"}><Icon name="minimize" size={16} /></button>
      </div>
      <div class="views">
        {#if single}<button class="nav-btn" class:on-view={!shown} aria-pressed={!shown} onclick={() => show(false, false)} use:tip={"Album art"}><Icon name="music" size={16} /></button>{/if}
        <button class="nav-btn" class:on-view={lyricsOn} aria-pressed={lyricsOn} onclick={() => (single ? show(false, !lyricsOn) : show(theatre.queue, !theatre.lyrics))} use:tip={"Lyrics"}><Icon name="microphone-2" size={16} /></button>
        <button class="nav-btn" class:on-view={queueOn} aria-pressed={queueOn} onclick={() => (single ? show(!queueOn, false) : show(!theatre.queue, theatre.lyrics))} use:tip={"Queue"}><Icon name="menu-2" size={16} /></button>
      </div>
    </header>
    {#if app.overWarning !== null && !bit.using}
      <div class="cut" role="alert">Silent: the system volume is {app.overWarning}%, over your limit of {app.settings.volumeWarnPercent}%.</div>
    {/if}
    {#if layout}
      {@const b = layout.body}
      <div class="body" style:padding="{layout.padding * 0.5}px {layout.padding}px {layout.padding}px">
        {#if b.kind === "playback" && b.playback.kind === "large" && single}
          <div class="stack art-alone">
            <div class="middle" style:padding-bottom="{ART_GAP}px">{@render artwork(b.playback.art)}</div>
            {@render controls(true, true)}
          </div>
        {:else if b.kind === "playback"}
          <div class="columns"><div class="centre">{@render column(b.playback, width - layout.padding * 2)}</div></div>
        {:else if b.kind === "panel"}
          <div class="stack one">
            {@render compactRow()}
            {@render panel(b.panel, false)}
            {@render controls(false, true)}
          </div>
        {:else}
          <div class="columns">
            {#if b.panels.kind === "stacked"}
              <div class="centre">{@render column(b.playback, b.playbackWidth)}</div>
              <div class="stack stacked" style:width="{b.panels.width}px">
                {#if theatre.lyrics}{@render panel("lyrics")}{/if}
                {#if theatre.queue}{@render panel("queue")}{/if}
              </div>
            {:else}
              <div class="centre fixed" style:width="{b.playbackWidth}px">{@render column(b.playback, b.playbackWidth)}</div>
              {@render panel("lyrics")}
              <div class="stack stacked" style:width="{b.panels.queueWidth}px">{@render panel("queue")}</div>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  /* the colour as a property the browser can fade: 450 ms, ease-out cubic (background.rs) */
  @property --theatre-bg { syntax: "<color>"; inherits: true; initial-value: #121213; }
  .theatre { position: fixed; inset: 0; z-index: 55; display: flex; padding: max(6px, env(safe-area-inset-top)) max(6px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left));
    background: var(--theatre-bg); transition: --theatre-bg .45s cubic-bezier(.33, 1, .68, 1); color: var(--text);
    --nav-hover: rgb(172 172 236 / .125); --nav-active: rgb(0 0 3 / .5); --pb-active: rgb(0 0 3 / .5); }
  .theatre:focus-visible { outline: none; }
  .box { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  header { flex: none; display: flex; align-items: center; justify-content: space-between; height: 30px; }
  .left { display: flex; align-items: center; gap: 8px; padding-left: 12px; }
  .left img { margin-left: 7px; }
  .views { display: flex; gap: 4px; }
  .on-view { color: var(--toggled); }
  .cut { flex: none; padding: 4px 12px 0; text-align: center; font-size: 14px; line-height: 18px; color: var(--error); }
  .body { flex: 1; min-height: 0; }
  .columns { display: flex; gap: 32px; width: 100%; height: 100%; }
  .centre { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; }
  .centre.fixed { flex: none; }
  .stack { display: flex; flex-direction: column; min-height: 0; }
  .art-alone, .one { width: 100%; height: 100%; }
  .one { gap: 16px; }
  .one > :global(.pane.queue) { margin-inline: -14px; }
  .stacked { flex: none; gap: 16px; height: 100%; }
  .middle { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
  .pane { flex: 1; min-width: 0; min-height: 0; display: flex; overflow: hidden; }
  .playback { flex: none; display: flex; flex-direction: column; }
  .playback.compact { gap: 10px; }
  .top { display: flex; justify-content: center; }
  .art { flex: none; display: flex; align-items: center; justify-content: center; overflow: hidden; background: var(--art-bg); color: var(--text2);
    box-shadow: 0 10px 15px -3px #0000001a, 0 4px 6px -4px #0000001a; }
  .art:disabled { cursor: default; }
  .art img { width: 100%; height: 100%; object-fit: cover; }
  .thumbrow { flex: none; display: flex; align-items: center; gap: 14px; width: 100%; height: 56px; }
  .fill { flex: 1; min-width: 0; }
  .controls { flex: none; display: flex; flex-direction: column; gap: 10px; width: 100%; }
  .row { display: flex; align-items: center; }
  .info { display: flex; align-items: flex-end; gap: 12px; width: 100%; min-width: 0; }
  .info.compact { align-items: center; }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
  .text > * { max-width: 100%; }
  .title { font-size: 22px; line-height: 1.3; font-weight: 700; }
  .artist { font-size: 17px; line-height: 1.3; color: var(--text2); }
  .compact .text { gap: 2px; }
  .compact .title { font-size: 16px; }
  .compact .artist { font-size: 14px; }
  .info :global(.like) { margin-right: -8px; color: var(--text2); }
  .info :global(.like.liked) { color: var(--primary); }
  /* slider colours that read on any background: from the text colour (playback.rs) */
  .sl { width: 100%; --track: rgb(241 242 244 / .18); --primary: rgb(241 242 244 / .85); }
  .sl.grow { flex: 1; min-width: 40px; }
  .progress { display: flex; flex-direction: column; gap: 6px; width: 100%; }
  .times { display: flex; align-items: center; font-size: 13px; line-height: 16px; font-weight: 600; }
  .dur { margin-left: 6px; padding-left: 6px; border-left: 2px solid rgb(241 242 244 / .3); color: var(--text2); }
  .rem { margin-left: auto; }
  .transport { display: flex; align-items: center; justify-content: center; gap: 14px; width: 100%; }
  .theatre :global(.ib) { flex: none; display: flex; align-items: center; justify-content: center; border-radius: 4px; }
  .theatre :global(.ib:hover) { background: var(--nav-hover); }
  .theatre :global(.ib:active) { background: var(--nav-active); }
  .theatre :global(.ib:disabled) { background: none; cursor: default; }
  .theatre :global(.ib.s) { width: 34px; height: 34px; }
  .theatre :global(.ib.m) { width: 48px; height: 48px; }
  .theatre :global(.ib.l) { width: 64px; height: 64px; }
  .transport .on { color: var(--toggled); }
  .transport .one { color: var(--repeat-one); }
  .volume { display: flex; align-items: center; gap: 6px; width: 100%; }
  .volume :global(.mute) { margin-left: -8px; color: var(--text2); }
  /* the app: everything is pressed with a finger */
  .app header { height: 48px; }
  .app header .nav-btn { width: 44px; height: 44px; }
  .app :global(.ib.s) { width: 44px; height: 44px; }
  @media (prefers-reduced-motion: reduce) { .theatre { transition: none; } }
</style>
