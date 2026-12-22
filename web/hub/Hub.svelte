<script lang="ts">
  // The page at `/`: what Dreepy is for in one line, six boxes (player, sound settings, install, extension, helper, better binaural sound), then two outside tools.
  import { HELPER_LAUNCH_URL } from "../../shared/extension";
  import { hasPlayer } from "../../shared/mode";
  import { mobile } from "../core/mobile";
  import { ext, watchExtension } from "../core/ext.svelte";
  import { helper, startHelper, useHelper } from "../core/helper.svelte";
  import { currentPlace } from "../core/mode.svelte";
  import { install, installApp } from "../core/install.svelte";
  import { EXTENSION_ZIP, RELEASES, linux } from "../eq/globalText";
  import Icon from "../player/ui/Icon.svelte";
  import { follow } from "../router.svelte";
  import { isSetUp } from "../start/done";

  const LATEST = RELEASES + "/latest";
  const win = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);
  const mac = typeof navigator !== "undefined" && /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);
  // the file for this computer, straight from the newest release (other builds: the releases page)
  const file = linux ? "DreepyHelper-linux-x64" : mac ? "DreepyHelper-macos-arm64" : "DreepyHelper.exe";
  const OPENJOC = "https://github.com/chyinan/OpenJOC";
  const more = [
    { href: "https://usyless.uk/trace/", title: "Trace" },
    { href: "https://potatosalad775.github.io/modernGraphTool/docs/", title: "modernGraphTool", note: "Documentation" },
  ];

  startHelper(() => {}); // the link to the helper, so the box can say whether it is there
  $effect(() => watchExtension());
  const x = $derived(ext.status);
  const setUp = isSetUp();
  // "Music player" switches back to the player's place first (the switch is loaded only then)
  async function music(e: MouseEvent) {
    if (hasPlayer(currentPlace()) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    await (await import("../core/places.svelte")).openPlayer();
  }
</script>

<svelte:window onclick={follow} />
<div class="page">
  <div class="col">
    <header>
      <img src="/icon.svg" alt="" width="48" height="48">
      <h1>Dreepy</h1>
      <a class="btn" href="/docs"><Icon name="book" /> Guide</a>
      <a class="btn" class:primary={!setUp} href="/start">Set up</a>
    </header>
    <p class="what">Better sound for your music, your browser or your whole computer: volume-aware EQ, spatial audio and convolution.</p>

    <div class="hub-grid">
      <section class="box">
        <span class="ic"><Icon name="music" size={22} /></span>
        <h2>Music player</h2>
        <span class="act"><a class="btn primary" href="/player" onclick={music}>Open</a></span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="adjustments-horizontal" size={22} /></span>
        <h2>Sound settings</h2>
        <span class="act"><a class="btn primary" href="/settings">Open</a></span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="download" size={22} /></span>
        <h2>Install app</h2>
        <p class="status" class:ok={!install.show} role="status">{install.show ? "Not installed" : "Installed"}</p>
        {#if install.help}<p class="note">{install.help}</p>{/if}
        {#if install.show}<span class="act"><button class="btn primary" onclick={installApp}>Install</button></span>{/if}
      </section>

      <section class="box">
        <span class="ic"><Icon name="puzzle" size={22} /></span>
        <h2>Extension</h2>
        <p class="status" class:ok={!!x} role="status">{x ? "Connected" : mobile ? "Needs a computer" : ext.asked ? "Not found" : "Checking"}</p>
        {#if !x && !mobile}<p class="note">Load unpacked in <code>chrome://extensions</code>.</p>{/if}
        <span class="act">
          {#if !x && !mobile}<a class="btn primary" href={EXTENSION_ZIP} download><Icon name="download" /> Download</a>{/if}
          <a class="btn" href="/docs/extension">Steps</a>
        </span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="plug" size={22} /></span>
        <h2>Helper</h2>
        <p class="status" class:ok={helper.connected} role="status">{helper.connected ? "Connected" : mobile ? "Needs a computer" : "Not running"}</p>
        <span class="act">
          {#if !helper.connected && !mobile}
            <a class="btn primary" href="{LATEST}/download/{file}" rel="noopener"><Icon name="download" /> Download</a>
            <button class="btn" onclick={useHelper}>Detect</button>
            {#if win}<a class="btn" href={HELPER_LAUNCH_URL} onclick={useHelper}>Start</a>{/if}
          {/if}
          <a class="btn" href="/docs/helper">Steps</a>
        </span>
      </section>

      <section class="box">
        <span class="ic"><Icon name="headphones" size={22} /></span>
        <h2>Better binaural sound</h2>
        <span class="act"><a class="btn primary" href="/docs/better-binaural">Read</a></span>
      </section>
    </div>

    <section class="more">
      <h2>More tools</h2>
      <ul>
        {#each more as m (m.href)}
          <li><a href={m.href} target="_blank" rel="noopener">{m.title} <Icon name="external-link" size={12} /></a>{#if m.note}<span>{m.note}</span>{/if}</li>
        {/each}
      </ul>
    </section>

    <footer>Spatial audio is decoded by <a href={OPENJOC} target="_blank" rel="noopener">OpenJOC</a>.</footer>
  </div>
</div>

<style>
  .page { height: 100vh; height: 100dvh; overflow-y: auto; padding: 24px; user-select: text; }
  .col { max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 16px; padding-block: 8px; }
  header h1 { flex: 1; font-size: 24px; font-weight: 600; line-height: 32px; }
  .what { margin-top: -12px; font-size: 16px; line-height: 24px; }
  .hub-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  @media (max-width: 900px) { .hub-grid { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 560px) { .hub-grid { grid-template-columns: 1fr; } .page { padding: 16px; } header { flex-wrap: wrap; } }
  .box { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 16px; background: var(--bg1); border: 1px solid var(--line); border-radius: 12px; color: var(--text); text-decoration: none; }
  .ic { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 8px; background: var(--bg3); color: var(--text2); }
  h2 { display: flex; align-items: center; gap: 6px; font-size: 16px; font-weight: 600; line-height: 24px; }
  h2 :global(.icon) { color: var(--text2); }
  p { font-size: 14px; line-height: 20px; color: var(--text2); }
  .status { font-weight: 500; color: var(--text-off); }
  .status.ok { color: var(--repeat-one); }
  .note { font-size: 12px; line-height: 18px; }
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
