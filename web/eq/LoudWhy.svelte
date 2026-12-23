<script lang="ts">
  // "Why this loud": each step from the song to the ear, against the level where the boost ends ("No boost"). The numbers are the engine's own and add up to "You hear".
  import { loudPath, type PathId } from "../../shared/loud";
  import { activeLab } from "../../shared/loudness/config";
  import { gearName } from "../../shared/math";
  import { app, player } from "../core";
  import { currentPlace } from "../core/mode.svelte";
  import { host } from "../core/host";
  import { features } from "../core/platform";
  import { loud } from "./loud.svelte";

  const s = $derived(app.settings);
  const path = $derived(loudPath(s, loud.r, loud.systemDb));
  // outside the player the followed volume is the system's alone: there is no second volume
  const steps = $derived(path.steps.filter((p) => p.id !== "volume" || loud.inPlayer || loud.systemDb === null));
  const NAMES: Record<PathId, string> = { song: "The song", even: "Evened out", loud: "Preamp", system: host.dacDb?.() !== undefined ? "DAC volume" : features.volumeLabel, volume: "Volume", limit: "Volume limit", ceiling: "Song’s limit" };
  const name = (id: PathId) => (id === "song" && !loud.inPlayer ? "A typical song" : id === "volume" && !loud.inPlayer ? "Tab volume" : NAMES[id]);
  const fmt = (x: number) => (Math.abs(x) < 0.05 ? "0 dB" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)} dB`);
  const LO = -30, HI = 20, X = (v: number) => ((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * 100;

  const none = $derived.by(() => {
    if (loud.direct) return "Bit-perfect plays the file as it is.";
    if (currentPlace() === "browser" && loud.volume === null) return "The tab volume is not known without the browser extension.";
    if (loud.volume === null) return `The ${features.volumeName} cannot be read.`;
    if (loud.muted) return "Muted.";
    if (loud.r.silent) return `Silent: the ${features.volumeName} is over your limit.`;
    if (loud.inPlayer && !loud.song) return "Play a song to see why.";
    return "";
  });
  const notes = $derived([
    !loud.inPlayer ? "Dreepy does not see other apps’ songs." : "",
    loud.inPlayer && loud.song && !player.testing && player.current!.trackGainDb === null ? "This song’s loudness is not measured yet." : "",
    loud.inPlayer && activeLab(s) ? "The loudness lab changes it further." : "",
  ].filter(Boolean));
</script>

{#if none}
  <p class="note">{none}</p>
{:else}
  <div class="path" style:--loud="{X(0)}%" role="table" aria-label="Why this loud, {gearName(s.gear.kind)}">
    <span class="hd"></span><span class="lane hd"><span class="cap">No boost</span></span><span class="hd"></span>
    {#each steps as p (p.id)}
      <div class="row" role="row">
        <span class="l" role="rowheader">{name(p.id)}</span>
        <span class="lane" aria-hidden="true"><b style:left="{X(Math.min(p.from, p.to))}%" style:width="{Math.abs(X(p.to) - X(p.from))}%" hidden={p.id === "song"}></b><u style:left="{X(p.to)}%"></u></span>
        <span class="n" role="cell">{fmt(p.db)}</span>
      </div>
    {/each}
    <div class="row end" role="row">
      <span class="l" role="rowheader">You hear</span>
      <span class="lane" aria-hidden="true"><u style:left="{X(path.heard)}%"></u></span>
      <span class="n" role="cell">{fmt(path.heard)}</span>
    </div>
  </div>
  {#each notes as n}<p class="note after">{n}</p>{/each}
{/if}

<style>
  .path { display: grid; grid-template-columns: max-content minmax(60px, 1fr) max-content; column-gap: 14px; font-size: 13px; }
  .row { display: contents; }
  .path > .hd, .row > * { height: 26px; display: flex; align-items: center; color: var(--text2); }
  .path > .hd { height: 20px; font-size: 11px; }
  .n { justify-content: flex-end; font-variant-numeric: tabular-nums; }
  .end > * { color: var(--text); font-weight: 500; }
  .lane { position: relative; }
  .row .lane::before { content: ""; position: absolute; left: var(--loud); top: 0; bottom: 0; width: 1px; background: var(--control-border); }
  .cap { position: absolute; left: var(--loud); transform: translateX(-50%); }
  .lane b { position: absolute; height: 2px; border-radius: 1px; background: #6b6c74; }
  .lane u { position: absolute; width: 7px; height: 7px; margin-left: -3.5px; border-radius: 50%; background: #a3a4ab; }
  .end u { width: 9px; height: 9px; margin-left: -4.5px; background: var(--text); }
  .note { margin: 0; font-size: 13px; color: var(--text2); }
  .after { margin-top: 8px; }
</style>
