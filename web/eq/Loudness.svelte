<script lang="ts">
  // Settings, Loudness: the helper and what hangs on the place (the browser's extension, Whole computer), why it is this loud, the
  // headphones' numbers, the volume limit and preamp, and the markers. All open.
  import { tick } from "svelte";
  import { PREAMP_MAX_DB, PREAMP_MIN_DB } from "../../shared/loud";
  import type { HelperStatus } from "../../shared/extension";
  import { placeInfo } from "../../shared/mode";
  import { app } from "../core";
  import { ext, setLiveCorrection, watchExtension } from "../core/ext.svelte";
  import { pollGlobal } from "../core/global.svelte";
  import { helper, helperAutostart, helperInfo } from "../core/helper.svelte";
  import { host } from "../core/host";
  import { mobile } from "../core/mobile";
  import { currentPlace, modeState, usesSystemVolume } from "../core/mode.svelte";
  import { setFollow } from "../core/places.svelte";
  import { reveal } from "../motion";
  import { nav } from "../player/nav.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import Range from "../ui/Range.svelte";
  import Gear from "./Gear.svelte";
  import GlobalRows from "./GlobalRows.svelte";
  import ListeningOn from "./ListeningOn.svelte";
  import LoudWhy from "./LoudWhy.svelte";
  import { loud, setSystemScalar } from "./loud.svelte";
  import Markers from "./Markers.svelte";
  import Need from "./Need.svelte";
  import NumInput from "./NumInput.svelte";
  import { foldCap } from "./util";

  const s = $derived(app.settings);
  const place = $derived(currentPlace());

  // ----- the helper -----
  const needsHelper = $derived(placeInfo(place).needs.includes("helper"));
  const whole = $derived(place === "computer"); // it always follows
  const can = $derived(modeState.systemUp);
  const scalar = $derived(app.windowsVolume.scalar);
  let info = $state<HelperStatus | null>(null);
  $effect(() => watchExtension()); // asks the extension every 2 s while this page shows
  $effect(() => {
    helper.connected; // ask again as soon as the helper comes or goes
    const stop = pollGlobal();
    const ask = async () => { info = await helperInfo(); };
    void ask();
    const t = setInterval(ask, 2000);
    return () => { stop(); clearInterval(t); };
  });
  const autostart = async (on: boolean) => { await helperAutostart(on); info = await helperInfo(); };

  // "Set markers" and "Change limit" elsewhere leave a flag: this page scrolls there
  let markersEl = $state<HTMLElement>(), limitEl = $state<HTMLElement>();
  $effect(() => {
    const to = nav.toRange;
    if (!to) return;
    nav.toRange = false;
    void tick().then(() => (to === "limit" ? limitEl : markersEl)?.scrollIntoView({ block: "start" }));
  });
</script>

<section class="set-sec" use:reveal><div class="set-card"><ListeningOn /></div></section>
{#if host.volumeSettings}<section class="set-sec" use:reveal><div class="set-sec-hd"><h3 class="sec-title">Phone</h3></div><host.volumeSettings /></section>{/if}

{#if !mobile}
<section class="set-sec" use:reveal>
  <div class="set-sec-hd"><h3 class="sec-title">Helper</h3></div>
  <div class="set-card">
    <div class="set-rows"><Need need="helper" optional={!needsHelper} /></div>
    <div class="set-row">
      <span class="t grow">Follow system volume{#if whole}<small>Whole computer always does</small>{:else if !usesSystemVolume()}<small>Without it, set the system volume once, to the loudest you want</small>{/if}</span>
      <Switch label="Follow system volume" checked={whole || (can && modeState.follow)} disabled={whole || !can} onchange={setFollow} />
    </div>
    {#if usesSystemVolume() && app.windowsVolume.available}
      <div class="set-row">
        <span class="t fixed">System volume</span>
        <div class="grow"><Range label="System volume" disabled={loud.direct} value={scalar} step={0.01} text="{Math.round(scalar * 100)}%" oninput={setSystemScalar} /></div>
        <span class="v">{Math.round(scalar * 100)}%{app.windowsVolume.muted ? ", muted" : ""}</span>
      </div>
    {/if}
    {#if info}
      <div class="set-row"><span class="t grow">Start with the computer</span>
        <Switch label="Start the helper with the computer" checked={info.autostart} onchange={autostart} /></div>
    {/if}
  </div>
</section>

{#if place === "browser"}
<section class="set-sec" use:reveal>
  <div class="set-sec-hd"><h3 class="sec-title">Browser</h3></div>
  <div class="set-card">
    <div class="set-rows"><Need need="extension" /></div>
    {#if ext.status}
      <div class="set-row"><span class="t grow">Even loudness<small>Every song equally loud</small></span>
        <Switch label="Even loudness" checked={ext.status.liveCorrection} onchange={setLiveCorrection} /></div>
    {/if}
  </div>
</section>
{:else if place === "computer"}
<section class="set-sec" use:reveal>
  <div class="set-sec-hd"><h3 class="sec-title">Whole computer</h3></div>
  <div class="set-card">
    <div class="set-rows"><Need need="apo" /></div>
    <GlobalRows />
  </div>
</section>
{/if}
{/if}

<section class="set-sec" use:reveal>
  <div class="set-sec-hd"><h3 class="sec-title">Why this loud</h3></div>
  <div class="set-card pad"><LoudWhy /></div>
</section>

<section class="set-sec" use:reveal><div class="set-sec-hd"><h3 class="sec-title">Headphones</h3></div><Gear /></section>
<section class="set-sec" use:reveal bind:this={limitEl}>
  <div class="set-sec-hd"><h3 class="sec-title">Limit and preamp</h3></div>
  <div class="set-card">
    <div class="lab set-row"><div class="t">Volume limit<small>{host.app && s.volumeWarnPercent >= 100 ? "100%: no limit" : "Louder than this, the sound is cut"}</small></div>
      <div class="num"><NumInput value={s.volumeWarnPercent} min={1} max={100} step={1} decimals={0} onchange={(v) => (s.volumeWarnPercent = v)} title="Volume limit, %" /><span class="muted">%</span></div></div>
    <div class="lab set-row"><div class="t">Preamp<small>Turns all sound up or down</small></div>
      <div class="num"><NumInput disabled={loud.direct} value={s.preampDb} min={PREAMP_MIN_DB} max={PREAMP_MAX_DB} step={0.5} decimals={1} onchange={(v) => { foldCap(); s.preampDb = v; }} title="Preamp, dB" /><span class="muted">dB</span></div></div>
  </div>
</section>
<section class="set-sec" use:reveal bind:this={markersEl}><div class="set-sec-hd"><h3 class="sec-title">Volume markers</h3></div><p class="sec-sub">Quiet, normal and loud, as you hear them.</p><Markers /></section>

<style>
  .muted { color: var(--text2); }
  .t { font-weight: 500; }
  .t small { display: block; font-size: var(--fs-hint); font-weight: 400; color: var(--text2); }
  .lab .t, .grow { flex: 1; min-width: 0; }
  .t.fixed { flex: none; width: 118px; }
  .v { flex: none; min-width: 3em; text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
  .num { display: flex; align-items: center; gap: 8px; }
  @media (max-width: 500px) { .t.fixed { width: 96px; } }
</style>
