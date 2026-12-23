<script lang="ts">
  // Settings, Volume: how loud it is against the user's loud, saying what loud is, the system volume, why it is this loud, and under
  // Advanced the headphones' numbers, the volume limit, the preamp and the markers.
  import { onDestroy, tick } from "svelte";
  import { LOUD_GAIN_MAX_DB, LOUD_GAIN_MIN_DB, loudReason, resetLoud, setLoudGain, thisIsLoud } from "../../shared/loud";
  import { dbToPos, posToDb } from "../../shared/taper";
  import { app } from "../core";
  import { currentPlace, modeState, usesSystemVolume } from "../core/mode.svelte";
  import { setFollow } from "../core/places.svelte";
  import { reveal } from "../motion";
  import { nav } from "../player/nav.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import Range from "../ui/Range.svelte";
  import Gear from "./Gear.svelte";
  import ListeningOn from "./ListeningOn.svelte";
  import LoudPicture from "./LoudPicture.svelte";
  import LoudWhy from "./LoudWhy.svelte";
  import { loud, setSystemScalar } from "./loud.svelte";
  import Markers from "./Markers.svelte";
  import NumInput from "./NumInput.svelte";
  import { foldCap } from "./util";

  const s = $derived(app.settings);
  const set = $derived(!!s.gear.loud);
  const borrowed = $derived(!!s.gear.loud?.borrowed); // Browser and Whole computer: kept from the profile before
  const reason = $derived(loud.direct ? "Bit-perfect is on: set the volume on your DAC or amplifier" : loud.volume === null || loud.muted ? "" : loudReason(s, loud.r, loud.systemDb));

  // ----- saying what loud is -----
  let undo = $state.raw<(() => void) | null>(null);
  let setting = $state(false);
  let kept = $state("");
  /** Changes when the volume or the song's level does: Undo would then put back a volume the user has left. */
  const key = () => JSON.stringify([s.preampDb, s.playerVolumeDb, loud.systemDb, s.profileId, s.gear.flatAtDb, s.markers.map((m) => [m.id, m.db])]);
  const canUndo = $derived(!setting && !!undo && kept === key());

  function start() {
    undo = thisIsLoud(s, loud.r, { ownVolume: loud.inPlayer, systemDb: loud.systemDb });
    setting = true;
  }
  function cancel() {
    if (!setting) return;
    undo?.();
    undo = null;
    setting = false;
  }
  function done() {
    setting = false;
    kept = key();
  }
  function back() {
    undo?.();
    undo = null;
  }
  function reset() {
    undo = null;
    resetLoud(s, loud.inPlayer);
  }
  /** While setting loud: the gain, never past what the limit or this song can play (the slider would say more than is heard). */
  function gain(db: number) {
    const was = s.preampDb;
    setLoudGain(s, db, loud.systemDb);
    const held = loud.r.capCutDb + loud.r.clipCutDb;
    if (db > was && held < -0.05) setLoudGain(s, Math.max(was, db + held), loud.systemDb);
  }
  onDestroy(cancel);
  $effect(() => { if (loud.direct) cancel(); }); // the helper took the song over while loud was being set
  $effect(() => nav.stopWith(setting, cancel)); // Escape cancels first

  // ----- following the system volume -----
  const whole = $derived(currentPlace() === "computer"); // it always follows
  const can = $derived(modeState.systemUp);
  const scalar = $derived(app.windowsVolume.scalar);

  // ----- why, and Advanced -----
  let why = $state(false);
  let advanced = $state(false);
  let markersEl = $state<HTMLElement>(), limitEl = $state<HTMLElement>();
  // "Set markers" and "Change limit" elsewhere leave a flag: this page opens Advanced there
  $effect(() => {
    const to = nav.toRange;
    if (!to) return;
    nav.toRange = false;
    advanced = true;
    void tick().then(() => (to === "limit" ? limitEl : markersEl)?.scrollIntoView({ block: "start" }));
  });
</script>

<div class="vol">
  {#if !setting}<div class="set-card" use:reveal><ListeningOn /></div>{/if}
  <div class="set-card" use:reveal>
    {#if setting}
      <div class="block">
        <label for="loud-gain">Turn up until it is loud</label>
        <div class="gain"><Range label="Turn up until it is loud" value={dbToPos(s.preampDb, LOUD_GAIN_MIN_DB, LOUD_GAIN_MAX_DB)} step={0.005} text="{s.preampDb.toFixed(1)} dB"
          oninput={(p) => gain(posToDb(p, LOUD_GAIN_MIN_DB, LOUD_GAIN_MAX_DB))} /></div>
        <div class="acts">
          {#if reason}<span class="why">{reason}</span>{/if}
          <button class="btn" onclick={cancel}>Cancel</button>
          <button class="btn primary" onclick={done}>This is loud</button>
        </div>
      </div>
    {:else}
      <div class="block big">
        <div class="of"><b>{loud.text}</b>{#if loud.isShare}<span>of loud</span>{/if}</div>
        <LoudPicture height={170} grip />
        <p class="why" role="status">{reason}</p>
      </div>
      <div class="row">
        <span class="t">Loud</span>
        <span class="grow muted">{borrowed ? "Same as the last profile" : set ? "Set by you" : "Not set"}</span>
        {#if loud.direct}{:else if canUndo}<button class="link" onclick={back}>Undo</button>{:else if set && !borrowed}<button class="link" onclick={reset}>Reset</button>{/if}
        <button class="btn" disabled={loud.volume === null || loud.muted || loud.r.silent} onclick={start}>Set</button>
      </div>
    {/if}
  </div>

  <div class="set-card" use:reveal>
    <div class="row">
      <span class="t grow">Follow system volume{#if whole}<small>Whole computer always does</small>{:else if !usesSystemVolume()}<small>{can ? "" : "Needs the helper. "}Without it, set the system volume once, to the loudest you want</small>{/if}</span>
      <Switch label="Follow system volume" checked={whole || (can && modeState.follow)} disabled={whole || !can} onchange={setFollow} />
    </div>
    {#if usesSystemVolume() && app.windowsVolume.available}
      <div class="row">
        <span class="t fixed">System volume</span>
        <div class="grow"><Range label="System volume" disabled={loud.direct} value={scalar} step={0.01} text="{Math.round(scalar * 100)}%" oninput={setSystemScalar} /></div>
        <span class="v">{Math.round(scalar * 100)}%</span>
      </div>
    {/if}
  </div>

  <div class="set-card" use:reveal>
    <button class="fold" aria-expanded={why} onclick={() => (why = !why)}><Icon name="chevron-right" size={16} />Why this loud</button>
    {#if why}<div class="block line"><LoudWhy /></div>{/if}
  </div>

  {#if !setting}<!-- the gear cannot change under a loud that is being said -->
  <div class="more">
    <button class="set-card fold" aria-expanded={advanced} onclick={() => (advanced = !advanced)}><Icon name="chevron-right" size={16} />Advanced</button>
    {#if advanced}
      <section class="set-sec"><div class="set-sec-hd"><h3 class="sec-title">Headphones</h3></div><Gear /></section>
      <section class="set-sec" bind:this={limitEl}><div class="set-card">
        <div class="lab set-row"><div class="t">Volume limit<small>Louder than this, the sound is cut</small></div>
          <div class="num"><NumInput value={s.volumeWarnPercent} min={1} max={100} step={1} decimals={0} onchange={(v) => (s.volumeWarnPercent = v)} title="Volume limit, %" /><span class="muted">%</span></div></div>
        <div class="lab set-row"><div class="t">Preamp<small>What "your loud" is, in dB</small></div>
          <div class="num"><NumInput disabled={loud.direct} value={s.preampDb} min={LOUD_GAIN_MIN_DB} max={LOUD_GAIN_MAX_DB} step={0.5} decimals={1} onchange={(v) => { foldCap(); s.preampDb = v; }} title="Preamp, dB" /><span class="muted">dB</span></div></div>
      </div></section>
      <section class="set-sec" bind:this={markersEl}><div class="set-sec-hd"><h3 class="sec-title">Volume markers</h3></div><p class="sec-sub">Quiet, normal and loud, as you hear them.</p><Markers /></section>
    {/if}
  </div>
  {/if}
</div>

<style>
  .vol { width: 100%; max-width: 500px; display: flex; flex-direction: column; gap: 20px; }
  .block { padding: 18px 16px 16px; }
  .block.line { border-top: 1px solid var(--line); padding-top: 14px; }
  .big { padding-inline: 18px; }
  .of { display: flex; align-items: baseline; gap: 7px; margin-bottom: 14px; }
  .of b { font-size: 28px; line-height: 32px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .of span, .muted { color: var(--text2); }
  .why { margin: 10px 0 0; font-size: 13px; color: var(--text2); }
  .big .why:empty { display: none; }
  label { font-weight: 500; }
  .gain { margin: 14px 0 18px; }
  .acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
  .acts .why { margin: 0 auto 0 0; }
  .row { display: flex; align-items: center; gap: 14px; min-height: 54px; padding: 10px 16px; }
  .row + .row, .block + .row { border-top: 1px solid var(--line); }
  .t { font-weight: 500; }
  .t small { display: block; font-size: var(--fs-hint); font-weight: 400; color: var(--text2); }
  .t:not(.grow) { flex: none; width: 118px; }
  .grow { flex: 1; min-width: 0; }
  .v { flex: none; min-width: 3em; text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
  .link { font-size: 13px; color: var(--text2); }
  .link:hover { color: var(--text); }
  .fold { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 54px; padding: 10px 16px; font-size: 14px; font-weight: 500; text-align: left; border-radius: 12px; }
  .fold > :global(.icon) { color: var(--text2); transition: transform .12s; }
  .fold[aria-expanded="true"] > :global(.icon) { transform: rotate(90deg); }
  .more { display: flex; flex-direction: column; gap: 24px; }
  .more .fold { background: var(--row-alt); }
  .num { display: flex; align-items: center; gap: 8px; }
  @media (max-width: 500px) { .t:not(.grow) { width: 96px; } .row { gap: 10px; padding-inline: 12px; } }
</style>
