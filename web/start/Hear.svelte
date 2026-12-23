<script lang="ts">
  // "Hear the difference", the first thing somebody new sees: a short loop of our own (core/testsong.ts) through an engine of its own,
  // with the boost the volume here gets from the real maths, and "Hold for original" to take it out. The equalizer and the convolution
  // play no part. Nothing is saved: the volume is this page's own.
  import { onDestroy, tick } from "svelte";
  import { Tween } from "svelte/motion";
  import { PLAYER_MIN_DB } from "../../shared/defaults";
  import { originalLevel } from "../../shared/global";
  import { hasPlayer } from "../../shared/mode";
  import { boostAmountOf, combinedResponseDb, computeLevel, logFreqs, unreadSystemDb } from "../../shared/math";
  import { posToDb } from "../../shared/taper";
  import { app, init } from "../core";
  import { Engine } from "../core/engine";
  import { currentPlace } from "../core/mode.svelte";
  import { original, release } from "../core/original.svelte";
  import { testSong } from "../core/testsong";
  import { reduced } from "../motion";
  import Icon from "../player/ui/Icon.svelte";
  import HoldButton from "../ui/HoldButton.svelte";
  import Range from "../ui/Range.svelte";
  import { markHeard } from "./first";

  void init();
  $effect(() => { document.title = "Hear the difference"; return () => { document.title = "Dreepy"; }; });

  let volume = $state(0.25); // quiet, and where the default boost is full
  let rate = $state(48000);
  let playing = $state(false), starting = $state(false), started = $state(false), tried = $state(false), failed = $state(false);

  // the saved groups and amount, without the fixed equalizer; a boost that is off is on here, or there is nothing to hear
  const boosted = $derived.by(() => {
    const s = { ...app.settings, eqEnabled: true, volumeEqEnabled: true, fixedEnabled: false, boostAmount: boostAmountOf(app.settings) || 1, playerVolumeDb: posToDb(volume, PLAYER_MIN_DB, 0) };
    const system = app.windowsVolume.available ? app.windowsVolume.db : unreadSystemDb(s);
    return computeLevel({ settings: s, windowsVolumeDb: system, track: { trackGainDb: 0 }, sampleRate: rate, silent: app.overWarning !== null });
  });
  const heard = $derived(original.held ? originalLevel(boosted) : boosted);
  $effect(() => { if (original.held) tried = true; });

  // ----- the sound -----
  const engine = new Engine();
  let gone = false;
  $effect(() => { engine.update(heard); });
  async function play() {
    if (starting || playing) return;
    starting = true;
    failed = false;
    try {
      engine.start(heard);
      const ctx = engine.ctx!;
      await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
      if (ctx.state !== "running") throw new Error("not running");
      if (gone) return;
      rate = engine.sampleRate;
      engine.applyDirect(heard);
      engine.playTest(testSong(rate), 1); // starts softly
      engine.release(heard);
      playing = true;
      const first = !started;
      started = true;
      // the Play button is gone: the focus goes on to what took its place
      if (first) { await tick(); document.querySelector<HTMLElement>(".hear .hold")?.focus(); }
    } catch {
      failed = true;
    } finally { starting = false; }
  }
  async function stop() {
    if (!playing) return;
    playing = false;
    await engine.hold();
    if (!playing) engine.stopTest();
  }
  const hidden = () => { if (document.visibilityState === "hidden") void stop(); };
  onDestroy(() => { gone = true; release(); void engine.hold().then(() => engine.close()); });

  /** Continue and Skip go to the music, or to the Sound page where Dreepy works elsewhere. The sound fades out before the page goes. */
  const to = $derived(hasPlayer(currentPlace()) ? "/player" : "/settings");
  async function leave(e: MouseEvent) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    markHeard();
    await stop();
    location.assign(to);
  }

  // ----- the picture -----
  const H = 230, ZERO = 172, PX = 9; // px per dB
  const F = logFreqs(181, 20, 20000);
  const ys = $derived(combinedResponseDb(heard.groups.flatMap((g) => g.filters), F, rate));
  const shown = Tween.of(() => ys, { duration: () => (reduced() ? 0 : 120) });
  const line = $derived(shown.current.map((v, i) => `${i ? "L" : "M"}${((i / (F.length - 1)) * 720).toFixed(1)} ${Math.max(3, Math.min(H - 3, ZERO - v * PX)).toFixed(1)}`).join(""));
  /** The boost on one side: of the group that does most there. */
  function side(treble: boolean): string {
    let most = 0;
    for (const g of heard.groups) {
      const main = g.filters.reduce<(typeof g.filters)[number] | null>((m, f) => (!m || Math.abs(f.gainDb) > Math.abs(m.gainDb) ? f : m), null);
      if (main && main.freq >= 1000 === treble && Math.abs(g.boostDb) > Math.abs(most)) most = g.boostDb;
    }
    return `${most >= 0.05 ? "+" : most <= -0.05 ? "−" : ""}${Math.abs(most).toFixed(1)} dB`;
  }
  const bass = $derived(side(false)), treble = $derived(side(true));
  const percent = $derived(`${Math.round(volume * 100)}%`);
  const at = (f: number) => `${(Math.log10(f / 20) / 3) * 100}%`;
</script>

<svelte:document onvisibilitychange={hidden} />
<svelte:window onpagehide={() => void stop()} />
<div class="page hear">
  <header>
    <a class="brand" href="/" onclick={markHeard}><img src="/icon.svg" alt="" width="24" height="24">Dreepy</a>
    <a class="skip" href={to} onclick={leave}>Skip</a>
  </header>
  <main>
    <h1>Hear the difference</h1>
    <section class="card">
      <div class="scope">
        <div class="vals"><span>Bass<b>{bass}</b></span><span>Treble<b>{treble}</b></span></div>
        <svg viewBox="0 0 720 {H}" preserveAspectRatio="none" role="img" aria-label="What Dreepy adds now: bass {bass}, treble {treble}">
          <defs><linearGradient id="hear-line" gradientUnits="userSpaceOnUse" x1="0" x2="720"><stop offset=".3" stop-color="#d9a066" /><stop offset=".55" stop-color="#b1b3b9" /><stop offset=".8" stop-color="#7fb8c4" /></linearGradient></defs>
          <path class="zero" d="M0 {ZERO}H720" />
          <path fill="url(#hear-line)" opacity=".18" d="{line}L720 {ZERO}L0 {ZERO}Z" />
          <path class="top" stroke="url(#hear-line)" d={line} />
        </svg>
        <div class="axis" aria-hidden="true"><span style:left={at(100)}>100 Hz</span><span style:left={at(1000)}>1 kHz</span><span style:left={at(10000)}>10 kHz</span></div>
      </div>
      <div class="volume">
        <!-- the big button is the one Play; this one comes once it has played -->
        <button class="pp" class:unused={!started} aria-label={playing ? "Pause" : "Play"} onclick={() => void (playing ? stop() : play())}><Icon name={playing ? "player-pause" : "player-play"} size={16} /></button>
        <Icon name="volume" size={20} />
        <div class="grow"><Range label="Volume" value={volume} text={percent} oninput={(v) => (volume = v)} /></div>
        <output>{percent}</output>
      </div>
    </section>
    <div class="act">
      <div class="main">
        {#if started}<HoldButton />
        {:else}<button class="play" disabled={starting || !app.ready} onclick={() => void play()}><Icon name="player-play" size={16} />Play</button>{/if}
      </div>
      <a class="continue" class:tried={tried && !original.held} href={to} onclick={leave}>Continue</a>
    </div>
    <p class="status" role="status">{failed ? "Sound could not start. You can continue." : heard.silent ? "Silent: the system volume is over your limit." : ""}</p>
    <p class="sr" role="status">{original.held ? "Original" : tried ? "Boost on" : ""}</p>
  </main>
</div>

<style>
  .page { height: 100vh; height: 100dvh; overflow-y: auto; background: var(--bg1); font-size: 14px; line-height: 20px; }
  header { display: flex; align-items: center; gap: 8px; max-width: 1040px; min-height: 72px; margin: 0 auto; padding: 20px 24px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-right: auto; font-size: 16px; font-weight: 600; color: var(--text); text-decoration: none; }
  .skip { padding: 6px 12px; border-radius: 6px; font-weight: 500; color: var(--text2); text-decoration: none; }
  .skip:hover { color: var(--text); }
  main { max-width: 680px; margin: 0 auto; padding: 24px 24px 48px; }
  h1 { margin-bottom: 20px; font-size: 30px; line-height: 38px; font-weight: 600; letter-spacing: -.01em; }
  .card { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .scope { background: var(--frame); }
  .vals { display: flex; justify-content: space-between; padding: 18px 20px 0; color: var(--text2); }
  .vals span:last-child { text-align: right; }
  .vals b { display: block; margin-top: 2px; font-size: 22px; line-height: 28px; font-weight: 600; color: var(--text); }
  svg { display: block; width: 100%; height: 200px; }
  path { vector-effect: non-scaling-stroke; }
  .zero { stroke: var(--control-border); }
  .top { fill: none; stroke-width: 2.5px; stroke-linejoin: round; }
  .axis { position: relative; height: 22px; font-size: 12px; line-height: 18px; color: var(--text-off); }
  .axis span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
  .volume { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 20px; border-top: 1px solid var(--line); background: var(--row-alt); }
  .volume > :global(.icon) { flex: none; color: var(--text2); }
  .pp { display: flex; flex: none; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; background: var(--bg3); }
  .pp:hover { background: var(--secondary-hover); }
  .pp.unused { visibility: hidden; }
  .grow { flex: 1; min-width: 0; }
  output { flex: none; width: 3em; text-align: right; font-weight: 500; }
  .act { display: flex; gap: 10px; margin-top: 14px; }
  .main { flex: 1; min-width: 0; }
  .play, .continue { display: flex; flex: none; align-items: center; justify-content: center; gap: 8px; height: 44px; padding: 0 20px; border-radius: 9px; font-size: 15px; font-weight: 500; }
  .continue { color: var(--text); text-decoration: none; }
  .play { width: 100%; background: var(--primary); }
  .play:hover { background: var(--primary-hover); }
  .play:disabled { opacity: .5; }
  .continue { background: var(--bg3); }
  .continue:hover { background: var(--secondary-hover); }
  .continue.tried { background: var(--primary); }
  .continue.tried:hover { background: var(--primary-hover); }
  .status { margin-top: 12px; color: var(--text2); }
  .status:empty { margin: 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @media (max-width: 820px) { svg { height: 170px; } }
  @media (max-width: 480px) {
    header { min-height: 60px; padding: 14px 12px; }
    main { padding: 12px 12px 48px; }
    h1 { font-size: 26px; line-height: 32px; }
    .volume { gap: 10px; padding-inline: 14px; }
    .vals { padding-inline: 14px; }
    .act { flex-direction: column; }
  }
</style>
