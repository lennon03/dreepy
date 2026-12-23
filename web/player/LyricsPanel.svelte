<script lang="ts">
  // The lyrics of the song that plays. With times, the line at hand is lit and kept in the middle, and a click on a line plays from it.
  import { untrack } from "svelte";
  import { lineAt, type Lyrics } from "../../shared/lyrics";
  import { app, player } from "../core";
  import { api } from "../core/api";
  import { reduced } from "../motion";
  import { nav } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import Scroll from "./ui/Scroll.svelte";
  import { tip } from "./ui/tip.svelte";
  import ViewHeader from "./ViewHeader.svelte";

  // flat: in theatre mode (lyrics.rs, Surface::Flat at text scale 1.4), no header, the text on the background
  let { flat = false, padded = true }: { flat?: boolean; padded?: boolean } = $props();
  let lyrics = $state<Lyrics | null>(null);
  let busy = $state(false);
  let error = $state("");
  let view = $state<{ scrollTo(y: number): void }>();
  let top = $state(0);
  let list = $state<HTMLDivElement>();
  let height = $state(0);

  const id = $derived(player.current?.id ?? null);
  const web = $derived(nav.ui.lyricsWeb);
  // after a reload the browser may only open the file once the song plays: looked for again then
  const opened = $derived(!lyrics && player.playing);
  let seq = 0;
  let shown: number | null = null;
  $effect(() => {
    const want = id, online = web, my = ++seq;
    opened;
    if (want !== shown) { lyrics = null; shown = want; }
    error = "";
    busy = false;
    if (want === null || lyrics) return;
    busy = true;
    api.lyrics(want, online).then((l) => { if (my === seq) lyrics = l; }, (e) => { if (my === seq) error = (e as Error).message; }).finally(() => { if (my === seq) busy = false; });
  });

  const at = $derived(lyrics?.synced ? lineAt(lyrics.lines, player.timeSec + 0.15) : -1);
  let hands = 0; // when the user last scrolled: the panel does not pull the text away from them
  const touched = () => { hands = Date.now(); cancelAnimationFrame(glide); };
  function follow(i: number) {
    const el = list?.children[i] as HTMLElement | undefined;
    if (!el) return;
    const y = el.offsetTop - height / 2 + el.offsetHeight / 2;
    if (!flat || reduced()) return view?.scrollTo(y);
    // theatre mode glides there, 180 ms ease-out, as lyrics.rs does
    cancelAnimationFrame(glide);
    const from = untrack(() => top), to = Math.max(0, y), t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 180);
      view?.scrollTo(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }
  let glide = 0;
  $effect(() => () => cancelAnimationFrame(glide));
  $effect(() => { if (at >= 0 && Date.now() - hands > (flat ? 2000 : 4000)) follow(at); });
  function jump(time: number) { hands = 0; player.seek(time); }
</script>
<aside class:panel={!flat} class:flat class:padded style:width={flat ? null : `${nav.ui.size.queue}px`} aria-label="Lyrics">
  {#if !flat}
  <ViewHeader title="Lyrics" back={false}>
    {#snippet rights()}<div class="nav-group"><button class="nav-btn" onclick={() => nav.togglePanel("lyrics")} use:tip={"Close"}><Icon name="x" /></button></div>{/snippet}
  </ViewHeader>
  {/if}
  {#if lyrics}
    <div class="body" onwheel={touched} ontouchmove={touched} role="presentation">
      {#key id}
        <Scroll bind:this={view} bind:height bind:top fade={flat}>
          <div class="list" bind:this={list}>
            {#each lyrics.lines as l, i (i)}
              {#if l.time !== null}<button class="line" class:now={i === at} class:past={i < at} aria-current={i === at ? "true" : undefined} onclick={() => jump(l.time!)}>{l.text || (flat ? "" : "♪")}</button>
              {:else}<p class="line">{l.text || "\u00a0"}</p>{/if}
            {/each}
            {#if lyrics.source === "web"}<p class="src">From lrclib.net</p>{/if}
          </div>
        </Scroll>
      {/key}
    </div>
  {:else}
    <div class="none">
      {#if !player.current}Nothing is playing
      {:else if busy}Looking for lyrics…
      {:else}
        <span class="msg">{#if flat}<Icon name="microphone-2" size={22} />{/if}{error || "No lyrics found"}</span>
        {#if !web}<button class="btn" onclick={() => (nav.ui.lyricsWeb = true)}>Look up online</button><small>Sends the title, artist, album and length to lrclib.net</small>{/if}
      {/if}
    </div>
  {/if}
</aside>
<style>
  aside { flex: none; display: flex; flex-direction: column; }
  @media (max-width: 700px) { aside { width: 100% !important; } }
  .body { flex: 1; min-height: 0; display: flex; }
  .list { position: relative; padding: 16px 8px 40px; }
  .line { display: block; width: 100%; margin: 0; padding: 6px 8px; border-radius: 6px; font-size: 16px; line-height: 24px; font-weight: 600; text-align: left; color: var(--text); overflow-wrap: anywhere; }
  button.line { color: var(--text2); transition: color .2s; }
  button.line.past { color: var(--text-off); }
  button.line.now { color: var(--text); }
  button.line:hover { background: var(--nav-hover); color: var(--text); }
  p.line { padding-block: 1px; font-weight: 400; user-select: text; }
  .src { margin: 16px 8px 0; font-size: 12px; color: var(--text2); }
  .none { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px; text-align: center; color: var(--text2); }
  .none small { font-size: 12px; }
  .msg { display: flex; align-items: center; gap: 8px; }
  aside.flat { flex: 1; min-width: 0; min-height: 0; width: 100%; }
  .flat .list { padding: 5px 0; }
  .flat .line { max-width: 88%; padding: 9.8px 0; border-radius: 6px; font-size: 30.8px; line-height: 33.6px; font-weight: 700; }
  .flat.padded .line { padding-inline: 14px; }
  .flat button.line { color: var(--text2); min-height: 22.4px; transition: color .18s, font-size .18s, line-height .18s, padding .18s, max-width .18s; transition-timing-function: cubic-bezier(.33, 1, .68, 1); }
  .flat button.line:empty { padding-block: 0; height: 22.4px; }
  .flat button.line.past { color: var(--text2); }
  .flat button.line.now { max-width: 100%; padding-block: 12.6px; font-size: 35px; line-height: 37px; font-weight: 800; color: var(--text); }
  .flat button.line:hover { background: none; }
  .flat p.line { max-width: 100%; padding-block: 0; font-size: 28px; line-height: 35.8px; font-weight: 700; }
  .flat p.line:first-child { padding-top: 7px; }
  .flat .src { margin-inline: 0; }
  .flat.padded .src { margin-inline: 14px; }
  .flat .none { font-size: 22.4px; line-height: 30px; }
  .flat .none .btn { font-size: 14px; line-height: 14px; }
  @media (prefers-reduced-motion: reduce) { .flat button.line { transition: none; } }
</style>
