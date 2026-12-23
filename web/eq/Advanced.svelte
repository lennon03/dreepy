<script lang="ts">
  // Advanced: bit-perfect playback first, then the pages fewer people want, and Live math.
  import { hasPlayer } from "../../shared/mode";
  import { host } from "../core/host";
  import { install, installApp } from "../core/install.svelte";
  import { mobile } from "../core/mobile";
  import { currentPlace } from "../core/mode.svelte";
  import { reveal } from "../motion";
  import Icon from "../player/ui/Icon.svelte";
  import BitPerfect from "./BitPerfect.svelte";
  import { openEntry } from "./entries";
  import { eqName, mac } from "./globalText";
  import LiveMath from "./LiveMath.svelte";
  import NeedsPlayer from "./NeedsPlayer.svelte";
</script>

{#snippet link(label: string, run: () => void)}
  <button class="set-row link" onclick={run}><span class="t">{label}</span><Icon name="chevron-right" size={16} /></button>
{/snippet}

{#if host.bitPerfect}<section class="set-sec" use:reveal><host.bitPerfect /></section>
{:else if !mobile}
  {#if hasPlayer(currentPlace())}<BitPerfect />
  {:else}<section class="set-sec" use:reveal><div class="set-sec-hd"><h3 class="sec-title">Bit-perfect playback</h3></div><NeedsPlayer at="advanced" /></section>{/if}
{/if}
<section class="set-sec" use:reveal>
  <div class="set-card">
    {@render link("Volume boost", () => openEntry("preview"))}
    {#if !mac && !host.app}{@render link(eqName(), () => openEntry("output"))}{/if}
    {#if host.onboarding}<div class="set-row"><span class="t">Intro</span><a class="btn" href="/start">Open</a></div>{/if}
    {#if install.show}<div class="set-row"><span class="t">Install Dreepy</span><button class="btn" onclick={installApp}>Install</button></div>{/if}
    {@render link("About", () => openEntry("about"))}
  </div>
</section>
<details><summary><Icon name="chevron-right" size={16} />Live math</summary><div class="fine"><LiveMath /></div></details>

<style>
  .t { flex: 1; min-width: 0; font-weight: 500; }
  a.btn { text-decoration: none; }
  .link { width: 100%; text-align: left; }
  .link:hover { background: var(--row-hover); }
  .link:first-child { border-radius: 11px 11px 0 0; }
  .link:last-child { border-radius: 0 0 11px 11px; }
  .link > :global(.icon) { color: var(--text-off); }
  details > summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--row-alt); font-size: 14px; font-weight: 500; line-height: 20px; cursor: pointer; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary > :global(.icon) { color: var(--text2); transition: transform .15s; }
  details[open] > summary > :global(.icon) { transform: rotate(90deg); }
  summary:hover { background: var(--row-hover); }
  .fine { margin-top: 24px; }
</style>
