<script lang="ts">
  // One thing a place needs (the extension, the helper, Equalizer APO): whether it is there, and if not, the steps to get it.
  // Used by the setup (/start), by Where it works and, as a row with its download at the right (`row`), by the Sound page.
  import { HELPER_LAUNCH_URL } from "../../shared/extension";
  import type { Need } from "../../shared/mode";
  import { ext } from "../core/ext.svelte";
  import { globalMode } from "../core/global.svelte";
  import { helper, useHelper } from "../core/helper.svelte";
  import { needState } from "../core/places.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { APO_URL, EXTENSION_ZIP, RELEASES, canExtend, helperFile, helperUrl, linux, mac, where, windows } from "./globalText";

  let { need, optional = false, row = false }: { need: Need; optional?: boolean; row?: boolean } = $props();
  const ICON = { extension: "puzzle", helper: "plug", apo: "adjustments-horizontal" } as const;
  const have = $derived(needState(need));
  const ok = $derived(have === "ready");
  const name = $derived(need === "extension" ? "Browser extension" : need === "helper" ? "Dreepy helper" : where);
  const why = $derived(need === "extension" ? "For the sound of your tabs"
    : need === "helper" ? (optional ? "Lets the boost follow your system volume" : "Connects Dreepy to your computer's sound")
    : "The free equalizer that changes all sound");
  const status = $derived(ok ? (need === "extension" ? `Connected, version ${ext.status!.version}` : need === "helper" ? "Connected" : "Ready")
    : have === "old" ? "Needs an update" : have === "looking" ? (need === "apo" ? "Checked once the helper is connected" : "Looking for it") : optional ? "Optional" : "Not found yet");
  let asked = $state(false), copied = $state(false);
  const connect = () => { asked = true; useHelper(); };
  const copy = async () => { try { await navigator.clipboard.writeText("chrome://extensions"); copied = true; } catch {} };
</script>

{#snippet download()}
  {#if need === "extension"}<a class="btn primary" class:lg={row} href={EXTENSION_ZIP} download><Icon name="download" size={14} />{row ? "Download" : "Download the extension"}</a>
  {:else if need === "helper"}<a class="btn" class:primary={!optional} class:lg={row} href={helperUrl} rel="noopener"><Icon name="download" size={14} />{row ? "Download" : `Download ${helperFile}`}</a>
  {:else}<a class="btn primary" class:lg={row} href={APO_URL} target="_blank" rel="noopener"><Icon name="download" size={14} />{row ? "Download" : "Download Equalizer APO"}</a>{/if}
{/snippet}
<div class="need" data-need={need} class:ok class:row>
  {#if row}<span class="kind"><Icon name={ICON[need]} size={20} /></span>{:else}<span class="mark" aria-hidden="true">{#if ok}<Icon name="check" size={14} />{/if}</span>{/if}
  <div class="body">
    <div class="hd"><b>{name}</b>
      {#if row && have !== "looking" && (need === "extension" ? canExtend : need === "helper" || (helper.connected && windows))}{@render download()}
      {:else}<span class="st" role="status">{status}</span>{/if}</div>
    {#if !row}<p>{why}</p>{/if}
    {#if need === "extension" && !ok && have !== "looking"}
      {#if !canExtend}<p class="note">This browser cannot load it. Open Dreepy in Chrome or Edge on a computer.</p>
      {:else}
        <ol>
          <li>{#if row}Unpack it{:else}{@render download()} and unpack it{/if}{have === "old" ? " over the old folder" : ""}.</li>
          <li>Open <code>chrome://extensions</code> <button class="btn sm" onclick={copy}>{copied ? "Copied" : "Copy address"}</button> and {have === "old" ? "press the reload button on Dreepy." : "turn on Developer mode, top right."}</li>
          {#if have !== "old"}<li>Choose <b>Load unpacked</b> and pick the unpacked folder.</li>{/if}
        </ol>
      {/if}
    {:else if need === "helper" && !ok}
      <ol>
        {#if !row}<li>{@render download()}<a class="alt" href={RELEASES} target="_blank" rel="noopener">all downloads</a></li>{/if}
        <li>{#if linux || mac}Make it executable with <code>chmod +x</code> and run it in a terminal.{:else}Open it once. It stays in the tray.{/if}</li>
        <li><button class="btn" onclick={connect}>Connect</button>{#if windows} or <a href={HELPER_LAUNCH_URL} onclick={connect}>start it again</a>{/if}<span class="alt">{asked ? "Looking for it. Allow the local network if asked." : "Allow the local network if asked."}</span></li>
      </ol>
    {:else if need === "apo" && !ok && helper.connected}
      {#if mac}<p class="note">Whole computer is not available on macOS yet. Browser works.</p>
      {:else if linux}<ol><li>Install EasyEffects 8.2.8 or newer.</li><li>Add a second Equalizer at the end of its output effects.</li></ol>
      {:else}
        <ol>
          <li>{#if row}Install it.{:else}{@render download()} and install it.{/if}</li>
          <li>Tick the device you listen on when it asks.</li>
          <li>Restart the computer.</li>
        </ol>
      {/if}
      {#if globalMode.status?.problem}<p class="note">{globalMode.status.problem}</p>{/if}
    {/if}
  </div>
</div>

<style>
  .need { display: flex; gap: 12px; padding: 16px; font-size: 14px; line-height: 20px; }
  .mark { flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid var(--control-border-hover); }
  .kind { flex: none; display: flex; align-items: center; height: 32px; color: var(--text2); }
  .row .hd { align-items: center; min-height: 32px; }
  .row ol { margin-top: 8px; }
  .ok .mark { border-color: var(--good); background: var(--good); color: var(--frame); }
  .body { flex: 1; min-width: 0; }
  .hd { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; }
  .hd b { font-weight: 600; }
  .st { color: var(--text2); }
  .ok .st { color: var(--good); }
  p { color: var(--text2); }
  .note { margin-top: 8px; color: var(--text); }
  ol { margin: 12px 0 0; padding: 0; list-style: none; counter-reset: n; display: flex; flex-direction: column; gap: 8px; }
  li { counter-increment: n; position: relative; min-height: 28px; padding: 4px 0 4px 24px; }
  li::before { content: counter(n) "."; position: absolute; left: 0; color: var(--text2); }
  li b { font-weight: 600; }
  a.btn { text-decoration: none; }
  li .btn { margin-block: -4px; vertical-align: baseline; }
  a:not(.btn) { color: var(--link); }
  .alt { margin-left: 8px; }
  code { font-size: 13px; }
</style>
