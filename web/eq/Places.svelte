<script lang="ts">
  // Where it works: the one choice of a place, what that place needs, and the settings that only count there.
  import type { HelperStatus } from "../../shared/extension";
  import { PLACES, placeInfo, type Place } from "../../shared/mode";
  import { app } from "../core";
  import { ext, setLiveCorrection, watchExtension } from "../core/ext.svelte";
  import { pollGlobal } from "../core/global.svelte";
  import { helper, helperAutostart, helperInfo } from "../core/helper.svelte";
  import { currentMode, currentPlace, modeState } from "../core/mode.svelte";
  import { PLACE_ICON, lacks, setFollow, setPlace } from "../core/places.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import EffectsTable from "../ui/EffectsTable.svelte";
  import GlobalRows from "./GlobalRows.svelte";
  import Need from "./Need.svelte";
  import WebVolume from "./WebVolume.svelte";

  const place = $derived(currentPlace());
  const needs = $derived(placeInfo(place).needs);
  const missing = $derived(lacks(place));
  const x = $derived(ext.status);
  const vol = $derived(app.windowsVolume);
  let info = $state<HelperStatus | null>(null);
  let busy = $state(false);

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
  async function pick(p: Place) { if (p === place || busy) return; busy = true; try { await setPlace(p); } finally { busy = false; } }
</script>

<section class="set-sec">
  <div class="places" role="radiogroup" aria-label="Where Dreepy works">
    {#each PLACES as p (p.id)}
      <button role="radio" aria-checked={place === p.id} aria-label={p.title} class:on={place === p.id} data-place={p.id} onclick={() => pick(p.id)}>
        <Icon name={PLACE_ICON[p.id]} size={22} /><b>{p.title}</b><span>{p.line}</span>
        <small class:ok={lacks(p.id) === null}>{lacks(p.id) === null ? "Ready" : "Needs a setup"}</small></button>
    {/each}
  </div>
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">{missing ? "Finish the setup" : "Connected parts"}</h3></div>
  <div class="set-card needs">
    {#each needs as n (n)}<Need need={n} />{/each}
    {#if !needs.includes("helper")}<Need need="helper" optional />{/if}
  </div>
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Volume</h3></div>
  <div class="set-card">
    {#if place !== "computer"}
      <div class="lab set-row">
        <div class="t">Follow the system volume<small>{!modeState.systemUp ? "Available once the helper is connected. Until then the boost follows Dreepy's own volume slider." : modeState.follow ? `The boost follows your volume keys.${vol.available ? ` Now at ${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}.` : ""}` : "Off: the boost follows Dreepy's own volume slider. Leave the system volume where it is."}</small></div>
        <Switch label="Follow the system volume" checked={modeState.follow && modeState.systemUp} disabled={!modeState.systemUp} onchange={setFollow} />
      </div>
    {:else}
      <div class="lab set-row"><div class="t">Follows the system volume<small>{vol.available ? `Now at ${Math.round(vol.scalar * 100)}%${vol.muted ? ", muted" : ""}.` : "It is read once the helper is connected."}</small></div></div>
    {/if}
    {#if currentMode() === "web"}<div class="set-row web"><div class="lab"><div class="t">Tab volume<small>The volume of the tabs Dreepy is on. The same slider is in the extension's popup.</small></div></div><WebVolume /></div>{/if}
    {#if place === "browser" && x}
      <div class="lab set-row"><div class="t">Even loudness<small>Tabs cannot be measured first, so each track is measured as it plays and brought to the level of your own songs.</small></div>
        <Switch label="Even loudness" checked={x.liveCorrection} onchange={setLiveCorrection} /></div>
    {/if}
    {#if place === "computer"}<GlobalRows />{/if}
    {#if info}
      <div class="lab set-row"><div class="t">Start the helper with the computer<small>It starts when you sign in.</small></div>
        <Switch label="Start the helper with the computer" checked={info.autostart} onchange={autostart} /></div>
    {/if}
  </div>
</section>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">What works where</h3></div>
  <div class="set-card pad"><EffectsTable on={place} /></div>
</section>

<style>
  .places { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .places button { display: flex; flex-direction: column; gap: 4px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 13px; line-height: 18px; color: var(--text2); }
  .places button:hover { border-color: var(--control-border-hover); }
  .places button.on { border-color: var(--toggled); background: #3766ad26; box-shadow: inset 0 0 0 1px var(--toggled); }
  .places button.on > :global(.icon) { color: var(--link); }
  .places b { margin-top: 8px; font-size: 15px; font-weight: 600; line-height: 20px; color: var(--text); }
  .places small { margin-top: auto; padding-top: 8px; font-size: 12px; }
  .places .ok { color: var(--good); }
  .needs > :global(* + *) { border-top: 1px solid var(--line); }
  .web { flex-direction: column; align-items: stretch; gap: 8px; }
  @media (max-width: 640px) { .places { grid-template-columns: 1fr; } }
</style>
