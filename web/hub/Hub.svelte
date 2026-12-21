<script lang="ts">
  // The page at `/`: six boxes. The player, the three things to set up (extension, helper, install) and two outside tools.
  import { HELPER_LAUNCH_URL } from "../../shared/extension";
  import { ext, watchExtension } from "../core/ext.svelte";
  import { helper, startHelper, useHelper } from "../core/helper.svelte";
  import { install, installApp } from "../core/install.svelte";
  import { RELEASES, helperFile, linux } from "../eq/globalText";
  import Icon from "../player/ui/Icon.svelte";
  import { follow } from "../router.svelte";

  const LATEST = RELEASES + "/latest";
  const win = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);
  const mac = typeof navigator !== "undefined" && /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);
  // the file for this computer, straight from the newest release (other builds: the releases page)
  const file = linux ? "DreepyHelper-linux-x64" : mac ? "DreepyHelper-macos-arm64" : "DreepyHelper.exe";
  const OPENJOC = "https://github.com/chyinan/OpenJOC";
  const more = [
    { href: "https://usyless.uk/trace/", title: "Trace", line: "A web tool from usyless.uk." },
    { href: "https://potatosalad775.github.io/modernGraphTool/docs/", title: "modernGraphTool", line: "The documentation of modernGraphTool, a graph tool for audio measurements." },
  ];

  startHelper(() => {}); // the link to the helper, so the box can say whether it is there
  $effect(() => watchExtension());
  const x = $derived(ext.status);
</script>

<svelte:window onclick={follow} />
<div class="page">
  <div class="col">
    <header>
      <img src="/icon.svg" alt="" width="48" height="48">
      <div><h1>Dreepy</h1><p>A music player that still sounds full when you turn it down.</p></div>
      <a class="btn" href="/docs"><Icon name="book" /> Guide</a>
    </header>

    <div class="grid">
      <a class="box link" href="/player">
        <span class="ic"><Icon name="music" size={22} /></span>
        <h2>Music player</h2>
        <p>Play your own music with a boost that follows the volume.</p>
        <span class="act"><span class="btn primary">Open the player <Icon name="arrow-right" /></span></span>
      </a>

      <section class="box">
        <span class="ic"><Icon name="puzzle" size={22} /></span>
        <h2>Extension</h2>
        <p>Dreepy's sound on web tabs, such as YouTube. Chrome or Edge.</p>
        <p class="status" class:ok={!!x} role="status">{x ? `Connected, version ${x.version}` : ext.asked ? "Not detected in this browser" : "Looking for it"}</p>
        {#if !x}
          <ol class="steps"><li>Download the zip and unpack it.</li><li>Open <code>chrome://extensions</code> and turn on Developer mode.</li><li>Choose Load unpacked and pick the folder.</li></ol>
        {/if}
        <span class="act">
          {#if !x}<a class="btn primary" href={LATEST} target="_blank" rel="noopener"><Icon name="download" /> Download</a>{/if}
          <a class="btn" href="/docs/extension">Steps</a>
        </span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="plug" size={22} /></span>
        <h2>Helper</h2>
        <p>A small program that reads your system volume, so the boost follows it.</p>
        <p class="status" class:ok={helper.connected} role="status">{helper.connected ? `Connected${helper.via === "extension" ? " through the extension" : ""}` : "Not detected"}</p>
        {#if !helper.connected}<p class="note">For this computer: {helperFile}.</p>{/if}
        <span class="act">
          {#if !helper.connected}
            <a class="btn primary" href="{LATEST}/download/{file}" rel="noopener"><Icon name="download" /> Download</a>
            <button class="btn" onclick={useHelper}>Detect</button>
            {#if win}<a class="btn" href={HELPER_LAUNCH_URL} onclick={useHelper}>Start</a>{/if}
          {/if}
          <a class="btn" href="/docs/helper">Steps</a>
        </span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="download" size={22} /></span>
        <h2>Install app</h2>
        <p>Dreepy as an app: its own window and icon, and it opens offline.</p>
        <p class="status" class:ok={!install.show} role="status">{install.show ? "Not installed" : "Installed"}</p>
        {#if install.help}<p class="note">{install.help}</p>{/if}
        {#if install.show}<span class="act"><button class="btn primary" onclick={installApp}>Install</button></span>{/if}
      </section>

      <a class="box link" href="https://github.com/computablee/apple-personalized-audio-to-sofa" target="_blank" rel="noopener">
        <span class="ic"><Icon name="headphones" size={22} /></span>
        <h2>Personalised head model <Icon name="external-link" size={14} /></h2>
        <p>Turns Apple's personalised spatial audio profile into a SOFA file, a head model other players can use.</p>
        <span class="act"><span class="muted">github.com/computablee</span></span>
      </a>

      <a class="box link" href="https://dsp.kamikami.eu/" target="_blank" rel="noopener">
        <span class="ic"><Icon name="chart-line" size={22} /></span>
        <h2>DSP tool <Icon name="external-link" size={14} /></h2>
        <p>An audio DSP tool that runs in the browser.</p>
        <span class="act"><span class="muted">dsp.kamikami.eu</span></span>
      </a>
    </div>

    <section class="more">
      <h2>More tools</h2>
      <ul>
        {#each more as m (m.href)}
          <li><a href={m.href} target="_blank" rel="noopener">{m.title} <Icon name="external-link" size={12} /></a><span>{m.line}</span></li>
        {/each}
      </ul>
    </section>

    <footer>Spatial audio is decoded by <a href={OPENJOC} target="_blank" rel="noopener">OpenJOC</a>.</footer>
  </div>
</div>

<style>
  .page { height: 100vh; overflow-y: auto; padding: 24px; user-select: text; }
  .col { max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 16px; padding-block: 8px; }
  header div { flex: 1; min-width: 0; }
  header h1 { font-size: 24px; font-weight: 600; line-height: 32px; }
  header p { font-size: 14px; color: var(--text2); line-height: 20px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  @media (max-width: 900px) { .grid { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 560px) { .grid { grid-template-columns: 1fr; } .page { padding: 16px; } header { flex-wrap: wrap; } }
  .box { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 16px; background: var(--bg1); border: 1px solid var(--line); border-radius: 12px; color: var(--text); text-decoration: none; }
  a.box:hover { background: var(--row-hover); border-color: var(--control-border-hover); }
  .ic { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 8px; background: var(--bg3); color: var(--text2); }
  h2 { display: flex; align-items: center; gap: 6px; font-size: 16px; font-weight: 600; line-height: 24px; }
  h2 :global(.icon) { color: var(--text2); }
  p { font-size: 14px; line-height: 20px; color: var(--text2); }
  .status { font-weight: 500; color: var(--text-off); }
  .status.ok { color: var(--repeat-one); }
  .note { font-size: 12px; line-height: 18px; }
  .steps { margin: 0; padding-left: 18px; font-size: 12px; line-height: 18px; color: var(--text2); }
  code { font-size: 12px; }
  .act { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: auto; padding-top: 8px; font-size: 12px; }
  a.btn { text-decoration: none; }
  .more { display: flex; flex-direction: column; gap: 8px; }
  .more ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .more li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: 14px; line-height: 20px; }
  .more li a { display: inline-flex; align-items: center; gap: 4px; font-weight: 500; color: var(--text); }
  .more li span { color: var(--text2); }
  footer { padding-bottom: 16px; font-size: 12px; line-height: 18px; color: var(--text2); text-align: center; }
  footer a { color: var(--text); }
</style>
