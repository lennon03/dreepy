<script lang="ts">
  // The page at `/`: what Dreepy is for, shown with its main effect, which effects work where, and the ways in.
  import { ext, watchExtension } from "../core/ext.svelte";
  import { helper, startHelper } from "../core/helper.svelte";
  import { install, installApp } from "../core/install.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { follow } from "../router.svelte";
  import { isSetUp } from "../start/done";
  import BoostCurve from "../ui/BoostCurve.svelte";
  import EffectsTable from "../ui/EffectsTable.svelte";
  import Range from "../ui/Range.svelte";

  const back = isSetUp();
  let volume = $state(0.35);
  startHelper(() => {}); // the link to the helper, so the page can say whether it is there
  $effect(() => watchExtension());
  const parts = $derived([
    { name: "Extension", ok: !!ext.status, href: "/docs/extension" },
    { name: "Helper", ok: helper.connected, href: "/docs/helper" },
  ]);
</script>

<svelte:window onclick={follow} />
<div class="page">
  <div class="col">
    <header>
      <span class="brand"><img src="/icon.svg" alt="" width="28" height="28">Dreepy</span>
      <nav aria-label="Dreepy"><a href="/player">Player</a><a href="/settings">Sound settings</a><a href="/docs">Guide</a></nav>
    </header>

    <section class="hero">
      <h1>Better sound for everything you listen to</h1>
      <p class="lead">Dreepy adds audio effects to your music, your browser or your whole computer: an equalizer that follows the volume, spatial audio and convolution.</p>
      <div class="act">
        {#if back}<a class="btn primary xl" href="/player">Open the player</a><a class="btn xl" href="/start">Change the setup</a>
        {:else}<a class="btn primary xl" href="/start">Set up Dreepy</a><a class="btn xl" href="/player">Open the player</a>{/if}
      </div>
    </section>

    <section class="demo" aria-labelledby="demo-t">
      <div class="demo-hd">
        <div><h2 id="demo-t">Quiet music loses its bass and treble. Dreepy puts them back.</h2>
        <p>Ears hear less of both at low volume. Move the volume to see what is added.</p></div>
      </div>
      <BoostCurve {volume} height={190} />
      <div class="axis" aria-hidden="true"><span>Bass</span><span>Voices</span><span>Treble</span></div>
      <div class="vol"><Icon name="volume" size={18} /><Range label="Volume" value={volume} min={0.03} text="{Math.round(volume * 100)}%" oninput={(v) => (volume = v)} /><output>{Math.round(volume * 100)}%</output></div>
    </section>

    <section>
      <h2>What works where</h2>
      <EffectsTable />
      <p class="under">The player needs nothing. The browser needs an extension, the whole computer a small helper. <a href="/start">The setup</a> asks where you want it and installs only that.</p>
    </section>

    <footer>
      <div class="links">
        {#each parts as p (p.name)}<a href={p.href}>{p.name}: <span class:ok={p.ok}>{p.ok ? "connected" : "not connected"}</span></a>{/each}
        {#if install.show}<button onclick={installApp}>Install as an app</button>{/if}
        <a href="/docs/better-binaural">Better binaural sound</a>
        <a href="https://usyless.uk/trace/" target="_blank" rel="noopener">Trace <Icon name="external-link" size={12} /></a>
        <a href="https://potatosalad775.github.io/modernGraphTool/docs/" target="_blank" rel="noopener">modernGraphTool <Icon name="external-link" size={12} /></a>
      </div>
      {#if install.help}<p role="status">{install.help}</p>{/if}
      <p>Your music stays on this device. Spatial audio is decoded by <a class="credit" href="https://github.com/chyinan/OpenJOC" target="_blank" rel="noopener">OpenJOC</a>.</p>
    </footer>
  </div>
</div>

<style>
  .page { height: 100vh; overflow-y: auto; background: var(--bg1); user-select: text; }
  .col { max-width: 960px; margin: 0 auto; padding: 0 32px 40px; display: flex; flex-direction: column; gap: 56px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 24px; }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 600; }
  nav { display: flex; gap: 24px; font-size: 14px; }
  nav a { color: var(--text2); text-decoration: none; }
  nav a:hover { color: var(--text); }
  .hero { padding-top: 24px; }
  h1 { max-width: 15em; font-size: clamp(32px, 5vw, 48px); font-weight: 600; line-height: 1.1; letter-spacing: -.025em; text-wrap: balance; }
  .lead { max-width: 38em; margin: 20px 0 28px; font-size: 17px; line-height: 27px; color: var(--text2); text-wrap: pretty; }
  .act { display: flex; flex-wrap: wrap; gap: 12px; }
  a.btn { text-decoration: none; }
  .btn.xl { padding: 12px 18px; font-size: 15px; font-weight: 500; line-height: 20px; border-radius: 8px; box-shadow: none; }
  h2 { font-size: 20px; font-weight: 600; line-height: 28px; letter-spacing: -.01em; text-wrap: balance; }
  .demo { border-radius: 16px; background: var(--frame); overflow: hidden; }
  .demo-hd { padding: 28px 28px 0; }
  .demo-hd p { margin-top: 4px; font-size: 15px; line-height: 24px; color: var(--text2); }
  .axis { display: flex; justify-content: space-between; padding: 0 28px; font-size: 13px; line-height: 20px; color: var(--text2); }
  .vol { display: flex; align-items: center; gap: 14px; padding: 20px 28px 24px; }
  output { width: 3em; text-align: right; font-size: 15px; font-weight: 600; }
  section > h2:first-child { margin-bottom: 20px; }
  .under { margin-top: 20px; font-size: 14px; line-height: 22px; color: var(--text2); }
  .under a, .credit { color: var(--link); }
  footer { padding-top: 24px; border-top: 1px solid var(--line); font-size: 13px; line-height: 20px; color: var(--text2); display: flex; flex-direction: column; gap: 12px; }
  .links { display: flex; flex-wrap: wrap; gap: 8px 24px; }
  .links :is(a, button) { display: inline-flex; align-items: center; gap: 4px; color: var(--text2); text-decoration: none; }
  .links :is(a, button):hover { color: var(--text); }
  .ok { color: var(--good); }
  @media (max-width: 560px) { .col { padding-inline: 20px; gap: 40px; } nav { gap: 16px; } .demo-hd, .vol { padding-inline: 20px; } .axis { padding-inline: 20px; } nav a:first-child { display: none; } }
</style>
