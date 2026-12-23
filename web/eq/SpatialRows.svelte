<script lang="ts">
  // Spatial audio open in place on the Sound page: how Atmos songs play, and the room file for stereo songs. SOFA files, virtual
  // speakers and the rest are on the Spatial audio page. Atmos is the player's only; the room file also works on the whole computer.
  import { hasPlayer } from "../../shared/mode";
  import type { SpatialRender } from "../../shared/openjoc";
  import { SPATIAL_MODES, cleanSpatialMode, isWide, renderName, withWide } from "../../shared/spatial/config";
  import { app, chooseSpatial, spatialUi } from "../core";
  import { brir, chooseBrir, removeBrir, setBrir } from "../core/brir.svelte";
  import { removeFromComputer } from "../core/convolution.svelte";
  import { currentPlace } from "../core/mode.svelte";
  import { report } from "../player/actions";
  import Icon from "../player/ui/Icon.svelte";
  import Switch from "../player/ui/Switch.svelte";
  import { openEntry } from "./entries";
  import NeedsPlayer from "./NeedsPlayer.svelte";

  const place = $derived(currentPlace());
  const picked = $derived(cleanSpatialMode(app.settings.spatialMode)), mode = $derived(withWide(picked, false));
  const heads = $derived([...SPATIAL_MODES.map((m) => ({ m: m as SpatialRender, name: renderName(m) })), ...spatialUi.own.map((h) => ({ m: `binaural-${h.id}` as SpatialRender, name: h.name }))]);
  const run = (p: Promise<unknown>) => void p.catch(report);
  let input = $state<HTMLInputElement>();
  function file(e: Event) {
    const el = e.currentTarget as HTMLInputElement, f = el.files?.[0];
    el.value = "";
    if (f) run(chooseBrir(f));
  }
</script>

<div class="sub">
  <h4>Atmos songs</h4>
  {#if hasPlayer(place)}
    <div role="radiogroup" aria-label="Atmos songs">
      {#each heads as h (h.m)}
        <button class="line" role="radio" aria-checked={h.m === mode} onclick={() => void chooseSpatial(app.settings, withWide(h.m, isWide(picked)))}>
          <span class="dot"></span><span class="ellipsis">{h.name}</span>{#if h.m === mode && spatialUi.busy}<small>Downloading {spatialUi.pct}%</small>{/if}</button>
      {/each}
    </div>
    {#if spatialUi.error}<p class="err" role="alert">{spatialUi.error}</p>{/if}
  {:else}
    <NeedsPlayer at="spatial" />
  {/if}
  {#if place !== "browser"}
    <h4>Stereo songs</h4>
    <div class="line">
      <span class="t">Room file<small class="ellipsis">{brir.name ?? "A WAV impulse response (BRIR)"}</small></span>
      {#if brir.name}<button class="btn" onclick={() => run(removeBrir().then(removeFromComputer))}>Remove</button>
        <Switch label="Room file" checked={brir.enabled} onchange={(v) => run(setBrir({ enabled: v }))} />
      {:else}<button class="btn" onclick={() => input?.click()}>Load file</button>{/if}
      <input bind:this={input} type="file" accept=".wav,audio/wav,audio/x-wav" hidden onchange={file} />
    </div>
  {/if}
  <div class="acts"><button class="btn lg minimal" onclick={() => openEntry("spatial")}>All options<Icon name="chevron-right" size={14} /></button></div>
</div>

<style>
  .sub { display: flex; flex-direction: column; gap: 4px; padding: 0 16px 12px; }
  h4 { margin: 6px 0 0; font-size: var(--fs-hint); font-weight: 500; color: var(--text2); }
  .line { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; text-align: left; }
  .dot { flex: none; width: 18px; height: 18px; border: 1.5px solid var(--control-border-hover); border-radius: 50%; }
  [aria-checked="true"] .dot { border: 5px solid var(--primary-hover); background: var(--text); }
  .t { flex: 1; min-width: 0; font-weight: 500; }
  small { display: block; font-size: var(--fs-hint); font-weight: 400; color: var(--text2); }
  .err { margin: 0; color: var(--error); }
  .acts { display: flex; justify-content: flex-end; }
</style>
