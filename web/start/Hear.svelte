<script lang="ts">
  // "Hear the difference", the first thing somebody new sees. It runs by itself: the volume glides from loud to quiet and back, and the
  // graph and the numbers are what computeLevel gives at that volume. "Play with sound" adds a short loop of our own (core/testsong.ts)
  // through an engine of its own, in step with the glide. The settings are this screen's own (below): nothing is read or saved.
  import { onDestroy } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { DEFAULT_SETTINGS, PLAYER_MIN_DB } from "../../shared/defaults";
  import { hasPlayer } from "../../shared/mode";
  import { combinedResponseDb, computeLevel, logFreqs, unreadSystemDb } from "../../shared/math";
  import { dbToPos } from "../../shared/taper";
  import type { MathResult, Settings } from "../../shared/types";
  import { app, init } from "../core";
  import { Engine } from "../core/engine";
  import { currentPlace } from "../core/mode.svelte";
  import { testSong } from "../core/testsong";
  import Icon from "../player/ui/Icon.svelte";
  import { markHeard } from "./first";

  void init();
  $effect(() => { document.title = "Hear the difference"; return () => { document.title = "Dreepy"; }; });

  // The default bass and treble groups, and softer upper mids when loud. Groups fade to nothing at the loud end, so a cut there is a
  // fixed EQ cut plus a group that gives it back as the volume goes down.
  const MIDS = { freq: 3200, q: 1.2 }, CUT_DB = 4;
  const demo: Settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    fixedEnabled: true,
    fixedFilters: [{ ...MIDS, gainDb: -CUT_DB }],
    groups: [...structuredClone(DEFAULT_SETTINGS.groups), { id: "upper-mids", name: "Upper mids", curve: "steady", power: 1, fullAtDb: 18, filters: [{ ...MIDS, gainDb: CUT_DB }] }],
  };

  // ----- the glide -----
  const QUIET_DB = -18; // player volume where the boost is full; 0 is where there is none
  const HOLD = 1.1, GLIDE = 1.6, PERIOD = 2 * (HOLD + GLIDE), QUIET_AT = HOLD + GLIDE; // seconds
  const ease = (x: number) => (1 - Math.cos(Math.PI * x)) / 2;
  /** The volume `t` seconds in: loud, down, quiet, up. */
  function volumeAt(t: number): number {
    const at = t % PERIOD;
    const down = at < HOLD ? 0 : at < QUIET_AT ? ease((at - HOLD) / GLIDE) : at < QUIET_AT + HOLD ? 1 : 1 - ease((at - QUIET_AT - HOLD) / GLIDE);
    return QUIET_DB * down + 0;
  }
  const still = new MediaQuery("prefers-reduced-motion: reduce"); // no glide on screen: loud and quiet side by side
  let time = $state(0), away = $state(document.visibilityState === "hidden");
  let playing = $state(false), starting = $state(false), played = $state(false), failed = $state(false);
  const moving = $derived(!away && (!still.current || playing));
  $effect(() => {
    if (!moving) return;
    let last: number | null = null;
    let id = requestAnimationFrame(function step(now) {
      if (last !== null) time += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  });
  const db = $derived(volumeAt(time));

  // ----- the maths -----
  let rate = $state(48000);
  const level = (playerVolumeDb: number) =>
    computeLevel({ settings: { ...demo, playerVolumeDb }, windowsVolumeDb: unreadSystemDb(demo), track: { trackGainDb: 0 }, sampleRate: rate, silent: app.overWarning !== null });
  const F = logFreqs(181, 20, 20000);
  const H = 220, ZERO = 150, PX = 13; // px per dB; the room under the line is for the upper mids
  function picture(volumeDb: number) {
    const r = level(volumeDb);
    const ys = combinedResponseDb([...r.fixed, ...r.groups.flatMap((g) => g.filters)], F, rate);
    const gain = (id: string) => r.groups.find((g) => g.id === id)!.boostDb;
    return {
      line: ys.map((v, i) => `${i ? "L" : "M"}${((i / (F.length - 1)) * 720).toFixed(1)} ${(ZERO - v * PX).toFixed(1)}`).join(""),
      bass: dB(gain("bass")),
      mids: dB(gain("upper-mids") + (r.fixed[0]?.gainDb ?? 0)),
      treble: dB(gain("treble")),
      percent: Math.round(dbToPos(volumeDb, PLAYER_MIN_DB, 0) * 100),
      quiet: volumeDb < QUIET_DB / 2,
    };
  }
  const dB = (v: number) => `${v >= 0.05 ? "+" : v <= -0.05 ? "−" : ""}${Math.abs(v).toFixed(1)} dB`;
  const LOUD = "Loud: softer upper mids", QUIET = "Quiet: more bass and treble";
  const at = (f: number) => `${(Math.log10(f / 20) / 3) * 100}%`;

  // ----- the sound -----
  const SOFTER_DB = -6; // under the volume shown, so the loud end is a comfortable level
  const heard = $derived.by((): MathResult => { const r = level(db); return { ...r, playerVolumeDb: r.playerVolumeDb + SOFTER_DB }; });
  const engine = new Engine();
  let gone = false;
  $effect(() => { const r = heard; if (playing) engine.update(r); });
  async function play() {
    if (starting || playing) return;
    starting = true;
    failed = false;
    try {
      time = QUIET_AT; // the sound starts at the soft end
      engine.start(heard);
      const ctx = engine.ctx!;
      await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
      if (ctx.state !== "running") throw new Error("not running");
      if (gone || document.visibilityState === "hidden") return;
      rate = engine.sampleRate;
      time = QUIET_AT;
      engine.applyDirect(heard);
      engine.playTest(testSong(rate), 1.2); // fades in
      engine.release(heard);
      playing = played = true;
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
  function visibility() {
    away = document.visibilityState === "hidden";
    if (away) void stop();
  }
  onDestroy(() => { gone = true; void engine.hold().then(() => engine.close()); });

  /** Continue and Skip go to the music, or to the Sound page where Dreepy works elsewhere. The sound fades out before the page goes. */
  const to = $derived(hasPlayer(currentPlace()) ? "/player" : "/settings");
  async function leave(e: MouseEvent) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    markHeard();
    await stop();
    location.assign(to);
  }
</script>

<svelte:document onvisibilitychange={visibility} />
<svelte:window onpagehide={() => void stop()} />

{#snippet card(volumeDb: number, id: string, current: boolean)}
  {@const p = picture(volumeDb)}
  <section class="card" class:current aria-hidden="true">
    <p class="line">{p.quiet ? QUIET : LOUD}</p>
    <div class="vals">
      <span class="bass"><i></i>Bass<b>{p.bass}</b></span>
      <span class="mids"><i></i>Upper mids<b>{p.mids}</b></span>
      <span class="treble"><i></i>Treble<b>{p.treble}</b></span>
    </div>
    <svg viewBox="0 0 720 {H}" preserveAspectRatio="none">
      <defs><linearGradient {id} gradientUnits="userSpaceOnUse" x1="0" x2="720"><stop offset=".25" stop-color="#d9a066" /><stop offset=".5" stop-color="#b1b3b9" /><stop offset=".58" stop-color="#b1b3b9" /><stop offset=".72" stop-color="#d58cb6" /><stop offset=".8" stop-color="#d58cb6" /><stop offset=".89" stop-color="#7fb8c4" /></linearGradient></defs>
      <path class="zero" d="M0 {ZERO}H720" />
      <path fill="url(#{id})" opacity=".2" d="{p.line}L720 {ZERO}L0 {ZERO}Z" />
      <path class="top" stroke="url(#{id})" d={p.line} />
    </svg>
    <div class="axis"><span style:left={at(100)}>100 Hz</span><span style:left={at(1000)}>1 kHz</span><span style:left={at(10000)}>10 kHz</span></div>
    <div class="volume">
      <Icon name="volume" size={20} />
      <span class="bar"><span style:width="{dbToPos(volumeDb, PLAYER_MIN_DB, 0) * 100}%"></span></span>
      <span class="percent">{p.percent}%</span>
    </div>
  </section>
{/snippet}

<div class="page hear">
  <header>
    <a class="brand" href="/" onclick={markHeard}><img src="/icon.svg" alt="" width="24" height="24">Dreepy</a>
    <a class="skip" href={to} onclick={leave}>Skip</a>
  </header>
  <main class:two={still.current}>
    <h1>Hear the difference</h1>
    <p class="sr">The volume goes from loud to quiet and back. {QUIET}. {LOUD}.</p>
    {#if still.current}
      <div class="pair">
        {@render card(0, "hear-loud", playing && db >= QUIET_DB / 2)}
        {@render card(QUIET_DB, "hear-quiet", playing && db < QUIET_DB / 2)}
      </div>
    {:else}
      {@render card(db, "hear-line", false)}
    {/if}
    <div class="act">
      <button class="play" class:first={!played} disabled={starting || !app.ready} onclick={() => void (playing ? stop() : play())}>
        <Icon name={playing ? "player-pause" : "player-play"} size={16} />{playing ? "Stop sound" : "Play with sound"}
      </button>
      <a class="continue" class:tried={played} href={to} onclick={leave}>Continue</a>
    </div>
    <p class="status" role="status">{failed ? "Sound could not start. You can continue." : app.overWarning !== null ? "Silent: the system volume is over your limit." : ""}</p>
  </main>
</div>

<style>
  .page { height: 100vh; height: 100dvh; overflow-y: auto; background: var(--bg1); font-size: 14px; line-height: 20px; }
  header { display: flex; align-items: center; gap: 8px; max-width: 1040px; min-height: 72px; margin: 0 auto; padding: 20px 24px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-right: auto; font-size: 16px; font-weight: 600; color: var(--text); text-decoration: none; }
  .skip { padding: 6px 12px; border-radius: 6px; font-weight: 500; color: var(--text2); text-decoration: none; }
  .skip:hover { color: var(--text); }
  main { max-width: 760px; margin: 0 auto; padding: 16px 24px 32px; }
  main.two { max-width: 1040px; }
  h1 { margin-bottom: 16px; font-size: 30px; line-height: 38px; font-weight: 600; letter-spacing: -.01em; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .card { min-width: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--frame); }
  .card.current { border-color: var(--text2); }
  .line { padding: 16px 20px 0; font-size: 18px; line-height: 26px; font-weight: 600; }
  .vals { display: grid; grid-template-columns: 1fr 1fr 1fr; padding: 12px 20px 0; color: var(--text2); }
  .vals span:nth-child(2) { text-align: center; }
  .vals span:last-child { text-align: right; }
  .vals i { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; }
  .bass i { background: #d9a066; }
  .mids i { background: #d58cb6; }
  .treble i { background: #7fb8c4; }
  .vals b { display: block; margin-top: 2px; font-size: 22px; line-height: 28px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
  svg { display: block; width: 100%; height: clamp(130px, 100vh - 470px, 280px); height: clamp(130px, 100dvh - 470px, 280px); }
  path { vector-effect: non-scaling-stroke; }
  .zero { stroke: var(--control-border); }
  .top { fill: none; stroke-width: 2.5px; stroke-linejoin: round; }
  .axis { position: relative; height: 22px; font-size: 12px; line-height: 18px; color: var(--text-off); }
  .axis span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
  .volume { display: flex; align-items: center; gap: 14px; height: 52px; padding: 0 20px; border-top: 1px solid var(--line); background: var(--row-alt); }
  .volume > :global(.icon) { flex: none; color: var(--text2); }
  .bar { flex: 1; min-width: 0; height: 6px; border-radius: 3px; overflow: hidden; background: var(--bg3); }
  .bar span { display: block; height: 100%; background: var(--text2); }
  .percent { flex: none; width: 3em; text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
  .act { display: flex; gap: 10px; margin-top: 14px; }
  .play, .continue { display: flex; flex: none; align-items: center; justify-content: center; gap: 8px; height: 44px; padding: 0 20px; border-radius: 9px; font-size: 15px; font-weight: 500; background: var(--bg3); }
  .play { flex: 1; }
  .continue { color: var(--text); text-decoration: none; }
  .play:hover, .continue:hover { background: var(--secondary-hover); }
  .play.first, .continue.tried { background: var(--primary); }
  .play.first:hover, .continue.tried:hover { background: var(--primary-hover); }
  .play:disabled { opacity: .5; }
  .status { margin-top: 12px; color: var(--text2); }
  .status:empty { margin: 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @media (max-width: 700px) { .pair { grid-template-columns: 1fr; } .pair svg { height: 120px; } .pair .volume { height: 40px; } }
  @media (max-height: 640px) {
    header { min-height: 52px; padding-block: 10px; }
    main { padding-top: 0; }
    h1 { margin-bottom: 8px; font-size: 22px; line-height: 28px; }
    .line { padding-top: 10px; }
    .vals { padding-top: 6px; }
    .vals b { font-size: 18px; line-height: 24px; }
    .volume { height: 40px; }
    .act { margin-top: 10px; }
  }
  @media (max-width: 480px) {
    header { min-height: 60px; padding: 14px 12px; }
    main { padding: 8px 12px 32px; }
    h1 { font-size: 26px; line-height: 32px; }
    .line { padding-inline: 14px; font-size: 16px; }
    .vals { padding-inline: 14px; }
    .volume { gap: 10px; padding-inline: 14px; }
    .act { flex-direction: column; }
    .play { flex: none; }
  }
</style>
