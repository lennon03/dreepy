<script lang="ts">
  // Spatial audio: how Atmos songs play (the head model, switched while the song plays), and the room file for stereo songs. The
  // head models are the player's only; the room file also works on the whole computer.
  import { hasPlayer } from "../../shared/mode";
  import type { SpatialRender } from "../../shared/openjoc";
  import { SPATIAL_MODES, cleanSpatialMode, hrtfOf, isWide, withWide } from "../../shared/spatial/config";
  import { addHead, app, chooseSpatial, dropHead, player, spatialUi } from "../core";
  import { currentPlace } from "../core/mode.svelte";
  import { hrtfReady } from "../core/web/spatial-mode";
  import Brir from "./Brir.svelte";
  import NeedsPlayer from "./NeedsPlayer.svelte";

  import Icon from "../player/ui/Icon.svelte";
  import Seg from "../player/ui/Seg.svelte";
  const TEXT: Record<string, { name: string; line: string; size?: string }> = {
    "binaural-dreepy": { name: "Dreepy head", line: "Natural. Start here", size: "2.8 MB" },
    "binaural-ku100": { name: "KU100 head", line: "Studio dummy head, drier", size: "18 MB" },
    "binaural-kemar": { name: "KEMAR head", line: "Lab dummy head", size: "18 MB" },
    stereo: { name: "Stereo", line: "No 3D, for speakers" },
  };
  const picked = $derived(cleanSpatialMode(app.settings.spatialMode)), mode = $derived(withWide(picked, false)), wide = $derived(isWide(picked));
  const plays = $derived(player.spatialPlay ? withWide(player.spatialPlay.render, false) : null);
  const choose = (m: SpatialRender) => void chooseSpatial(app.settings, withWide(m, wide || (mode === "stereo" && wasWide)));
  let wasWide = false; // stereo has no virtual speakers: the choice comes back with the next head
  $effect(() => { if (mode !== "stereo") wasWide = wide; });
  let input = $state<HTMLInputElement>();
  const file = (e: Event) => {
    const el = e.currentTarget as HTMLInputElement, f = el.files?.[0];
    el.value = "";
    if (f) void addHead(app.settings, f);
  };
  /** What the option can say about itself now: downloading, playing, or what a tap downloads. */
  function says(m: SpatialRender): string {
    void spatialUi.render; void spatialUi.busy; // read again when a head arrives
    if (m === mode && spatialUi.busy) return `Downloading ${spatialUi.pct}%`;
    if (m === plays) return "Playing now";
    const id = hrtfOf(m);
    return id && !hrtfReady(id) ? `Downloads ${TEXT[m]?.size} once` : "";
  }
  const hasSongs = $derived(app.tracks.some((t) => t.spatial));
  const place = $derived(currentPlace());
</script>

{#if place === "browser"}<NeedsPlayer at="spatial" />{:else}
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Atmos songs</h3></div>
  {#if !hasPlayer(place)}<NeedsPlayer at="spatial" />{:else}
  <p class="sec-sub">In 3D on headphones. Switch heads while a song plays.</p>
  <div class="heads" role="radiogroup" aria-label="Atmos songs">
    {#each SPATIAL_MODES as m (m)}
      <button role="radio" aria-checked={m === mode} class:on={m === mode} aria-label={TEXT[m]!.name} onclick={() => choose(m)}>
        <b>{TEXT[m]!.name}</b><span>{TEXT[m]!.line}</span><small class:now={m === plays}>{says(m)}</small></button>
    {/each}
    {#each spatialUi.own as h (h.id)}
      {@const m = `binaural-${h.id}` as SpatialRender}
      <div class="mine">
        <button role="radio" aria-checked={m === mode} class:on={m === mode} aria-label={h.name} onclick={() => choose(m)}>
          <b class="ellipsis">{h.name}</b><span>Your SOFA file</span><small class:now={m === plays}>{says(m)}</small></button>
        <button class="gone" aria-label="Remove {h.name}" onclick={() => void dropHead(app.settings, h.id)}><Icon name="trash" size={14} /></button>
      </div>
    {/each}
  </div>
  <div class="set-card">
    <div class="lab set-row">
      <div class="t">Your own head<small>A SOFA file (SimpleFreeFieldHRIR)</small></div>
      <button class="btn" disabled={spatialUi.checking} onclick={() => input?.click()}>{spatialUi.checking ? "Checking…" : "Load .sofa"}</button>
      <input bind:this={input} type="file" accept=".sofa" hidden onchange={file} />
    </div>
    {#if mode !== "stereo"}<div class="lab set-row">
      <div class="t">Virtual speakers<small>9.1.6 adds wide and top middle speakers. Experimental</small></div>
      <Seg label="Virtual speakers" value={wide ? "916" : "714"} options={[{ id: "714", label: "7.1.4" }, { id: "916", label: "9.1.6" }]} onpick={(v) => void chooseSpatial(app.settings, withWide(mode, v === "916"))} />
    </div>{/if}
  </div>
  {#if spatialUi.error}<p class="sec-sub err" role="alert">{spatialUi.error} <button class="btn sm" hidden={!hrtfOf(mode) || hrtfReady(hrtfOf(mode)!)} onclick={() => void chooseSpatial(app.settings, picked)}>Try again</button></p>
  {:else if app.ready && !hasSongs}<p class="sec-sub">There are no Atmos songs in your library yet.</p>{/if}
  {/if}
</section>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Stereo songs</h3></div>
  <p class="sec-sub">Also Atmos songs played as Stereo.</p>
  <Brir />
</section>
{/if}
<style>
  .heads { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
  .heads button { display: flex; flex-direction: column; gap: 4px; min-height: 104px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 13px; line-height: 18px; color: var(--text2); }
  .mine { position: relative; display: grid; }
  .heads .mine b { padding-right: 28px; }
  .heads .gone { position: absolute; top: 10px; right: 10px; min-height: 0; padding: 6px; border: 0; border-radius: 6px; background: none; }
  .heads .gone:hover { background: var(--nav-hover); color: var(--text); }
  .set-card { margin-top: 12px; }
  .heads button:hover { border-color: var(--control-border-hover); }
  .heads button.on { border-color: var(--toggled); background: #3766ad26; box-shadow: inset 0 0 0 1px var(--toggled); }
  b { font-size: 15px; font-weight: 600; line-height: 20px; color: var(--text); }
  small { margin-top: auto; min-height: 18px; font-size: 12px; line-height: 18px; }
  .now { color: var(--good); }
  .err { color: var(--error); }
  @media (max-width: 560px) { .heads { grid-template-columns: 1fr; } }
</style>
