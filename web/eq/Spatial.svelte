<script lang="ts">
  // Spatial & convolution: how Atmos songs play (the head model, switched while the song plays), and the BRIR. Both are the player's only.
  import type { SpatialRender } from "../../shared/openjoc";
  import { SPATIAL_MODES, cleanSpatialMode, hrtfOf } from "../../shared/spatial/config";
  import { app, chooseSpatial, player, spatialUi } from "../core";
  import { hrtfReady } from "../core/web/spatial-mode";
  import Brir from "./Brir.svelte";

  const TEXT: Record<SpatialRender, { name: string; line: string; size?: string }> = {
    "binaural-dreepy": { name: "Dreepy head", line: "A measured head most listeners find natural. Start here.", size: "2.8 MB" },
    "binaural-ku100": { name: "KU100 head", line: "The studio dummy head, drier and more direct.", size: "18 MB" },
    "binaural-kemar": { name: "KEMAR head", line: "The lab dummy head. Try it if the others sound off.", size: "18 MB" },
    stereo: { name: "Stereo", line: "A plain mix. For speakers, or no 3D." },
  };
  const mode = $derived(cleanSpatialMode(app.settings.spatialMode));
  const plays = $derived(player.spatialPlay?.render ?? null);
  /** What the option can say about itself now: downloading, playing, or what a tap downloads. */
  function state(m: SpatialRender): string {
    void spatialUi.render; void spatialUi.busy; // read again when a head arrives
    if (m === mode && spatialUi.busy) return `Downloading ${spatialUi.pct}%`;
    if (m === plays) return "Playing now";
    const id = hrtfOf(m);
    return id && !hrtfReady(id) ? `Downloads ${TEXT[m].size} once` : "";
  }
  const hasSongs = $derived(app.tracks.some((t) => t.spatial));
</script>

<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Spatial audio</h3></div>
  <p class="sec-sub">Atmos files (E-AC-3 JOC) in the Dreepy player, in 3D on headphones. Every head sounds a little different, because yours is: switch while a song plays and keep the one that sounds most outside your head. Experimental, some files do not play.</p>
  <div class="heads" role="radiogroup" aria-label="Spatial audio">
    {#each SPATIAL_MODES as m (m)}
      <button role="radio" aria-checked={m === mode} class:on={m === mode} aria-label={TEXT[m].name} onclick={() => void chooseSpatial(app.settings, m)}>
        <b>{TEXT[m].name}</b><span>{TEXT[m].line}</span><small class:now={m === plays}>{state(m)}</small></button>
    {/each}
  </div>
  {#if spatialUi.error}<p class="sec-sub err" role="alert">{spatialUi.error} <button class="btn sm" onclick={() => void chooseSpatial(app.settings, mode)}>Try again</button></p>
  {:else if app.ready && !hasSongs}<p class="sec-sub">There are no Atmos songs in your library yet.</p>{/if}
</section>
<section class="set-sec">
  <div class="set-sec-hd"><h3 class="sec-title">Convolution</h3></div>
  <p class="sec-sub">Plays stereo songs through the recording of a room or of speakers (a BRIR file). Skipped for Atmos songs on a head, which are in 3D already.</p>
  <Brir />
</section>
<style>
  .heads { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
  .heads button { display: flex; flex-direction: column; gap: 4px; min-height: 104px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 13px; line-height: 18px; color: var(--text2); }
  .heads button:hover { border-color: var(--control-border-hover); }
  .heads button.on { border-color: var(--toggled); background: #3766ad26; box-shadow: inset 0 0 0 1px var(--toggled); }
  b { font-size: 15px; font-weight: 600; line-height: 20px; color: var(--text); }
  small { margin-top: auto; min-height: 18px; font-size: 12px; line-height: 18px; }
  .now { color: var(--good); }
  .err { color: var(--error); }
  @media (max-width: 560px) { .heads { grid-template-columns: 1fr; } }
</style>
