<script lang="ts">
  // Sound: the first settings page. Where Dreepy works, and every effect with its switch and its one main control. What takes more than
  // that has a page of its own, one click away.
  import { MAX_BOOST_AMOUNT, boostAmountOf } from "../../shared/math";
  import { placeInfo } from "../../shared/mode";
  import { RENDER_NAMES, cleanSpatialMode } from "../../shared/spatial/config";
  import { app } from "../core";
  import { brir, setBrir } from "../core/brir.svelte";
  import { currentMode, currentPlace, usesSystemVolume } from "../core/mode.svelte";
  import { PLACE_ICON, needsSetup } from "../core/places.svelte";
  import { report } from "../player/actions";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import Range from "../ui/Range.svelte";
  import EqProfileBar from "./EqProfileBar.svelte";
  import { openEntry } from "./SettingsNav.svelte";
  import { amountWord } from "./util";

  const s = $derived(app.settings);
  const place = $derived(currentPlace());
  const amount = $derived(boostAmountOf(s));
  const follows = $derived(usesSystemVolume() ? "It follows your system volume." : currentMode() === "web" ? "It follows the volume slider in the extension." : "It follows the volume slider in the player.");
  const bands = $derived(s.fixedFilters.filter((f) => f.enabled !== false).length);
</script>

{#snippet link(id: string, label: string)}<button class="go" onclick={() => openEntry(id)}>{label}<Icon name="chevron-right" size={16} /></button>{/snippet}

<section class="set-sec">
  <button class="set-card place" onclick={() => openEntry("where")}>
    <span class="ic"><Icon name={PLACE_ICON[place]} size={20} /></span>
    <span class="tx"><b>{place === "player" ? "Works in the Dreepy player" : place === "browser" ? "Works in your browser" : "Works on the whole computer"}</b>
      {#if needsSetup()}<small class="bad">Something is missing. Finish the setup.</small>{:else}<small>{placeInfo(place).line} {follows}</small>{/if}</span>
    <span class="go">{needsSetup() ? "Set up" : "Change"}<Icon name="chevron-right" size={16} /></span>
  </button>
</section>

<section class="set-sec">
  <div class="set-card" class:alloff={!s.eqEnabled}>
    <div class="fx">
      <div class="hd"><Icon name="chart-line" size={20} /><div class="t"><b>Volume boost</b><small>Adds bass and treble as you turn down, so quiet music still sounds full.</small></div>
        <Switch label="Volume boost" checked={s.volumeEqEnabled} disabled={!s.eqEnabled} onchange={(v) => (s.volumeEqEnabled = v)} /></div>
      <div class="ctl" class:dim={!s.volumeEqEnabled}>
        <span class="lb">Amount</span><div class="grow"><Range label="Boost amount" value={amount} max={MAX_BOOST_AMOUNT} step={0.05} text={amountWord(amount)} oninput={(v) => (s.boostAmount = v)} /></div>
        <output>{amountWord(amount)}</output>{@render link("preview", "Open")}</div>
    </div>
    <div class="fx">
      <div class="hd"><Icon name="adjustments-horizontal" size={20} /><div class="t"><b>Equalizer</b><small>{bands ? `${bands} ${bands === 1 ? "band" : "bands"}, the same at every volume.` : "Your own bands or a headphone preset. None yet."}</small></div>
        <Switch label="Equalizer" checked={s.fixedEnabled} disabled={!s.eqEnabled} onchange={(v) => (s.fixedEnabled = v)} /></div>
      <div class="ctl">{@render link("peq", "Open")}</div>
    </div>
    <div class="fx">
      <div class="hd"><Icon name="cube" size={20} /><div class="t"><b>Spatial audio<i>Player only</i></b><small>Atmos files play as: {RENDER_NAMES[cleanSpatialMode(s.spatialMode)]}.</small></div></div>
      <div class="ctl">{@render link("spatial", "Open")}</div>
    </div>
    <div class="fx">
      <div class="hd"><Icon name="wave-sine" size={20} /><div class="t"><b>Convolution<i>Player only</i></b><small>{brir.name ?? "Plays music through a recorded room or headphone. No file yet."}</small></div>
        {#if brir.name}<Switch label="Convolution" checked={brir.enabled} onchange={(v) => void setBrir({ enabled: v }).catch(report)} />{/if}</div>
      <div class="ctl">{@render link("spatial", brir.name ? "Open" : "Add a file")}</div>
    </div>
  </div>
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Profile</h3></div>
  <p class="sec-sub">Keeps the volume boost and the equalizer together. Make one for each pair of headphones or taste.</p>
  <div class="set-card"><div class="set-row"><EqProfileBar /></div></div>
</section>

<style>
  .place { display: flex; align-items: center; gap: 16px; width: 100%; padding: 16px; text-align: left; }
  .place:hover { background: var(--row-hover); }
  .place:hover .go { color: var(--text); }
  .ic { display: flex; align-items: center; justify-content: center; flex: none; width: 40px; height: 40px; border-radius: 10px; background: #3766ad33; color: var(--link); }
  .tx, .t { flex: 1; min-width: 0; }
  b { display: block; font-size: 15px; font-weight: 600; line-height: 20px; }
  b i { margin-left: 8px; font-size: 12px; font-style: normal; font-weight: 400; color: var(--text2); }
  small { display: block; margin-top: 2px; font-size: 13px; line-height: 18px; color: var(--text2); overflow-wrap: anywhere; }
  .bad { color: var(--error); }
  .fx { padding: 16px; }
  .fx + .fx { border-top: 1px solid var(--line); }
  .hd { display: flex; align-items: flex-start; gap: 16px; }
  .hd > :global(.icon) { color: var(--text2); }
  .ctl { display: flex; align-items: center; justify-content: flex-end; gap: 16px; padding-left: 36px; }
  .grow { flex: 1; min-width: 60px; }
  .lb { color: var(--text2); }
  output { min-width: 5.5em; font-weight: 500; }
  .dim > :not(.go), .alloff .hd, .alloff .ctl > :not(.go) { opacity: .55; }
  .go { display: inline-flex; align-items: center; gap: 4px; flex: none; min-height: 28px; font-size: 14px; color: var(--text2); }
  .go:hover { color: var(--text); }
  @media (max-width: 640px) { .ctl { padding-left: 0; gap: 10px; } }
</style>
