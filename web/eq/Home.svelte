<script lang="ts">
  // The first page of the equalizer: what to do, then a link to each of the two pages.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";

  let { onopen }: { onopen: (page: "main" | "tweak") => void } = $props();
  const links = [
    { id: "main", label: "Main settings", sub: "Your gear, your volume range and the live math." },
    { id: "tweak", label: "Tweaking", sub: "EQ, profiles, Set by ear, and charts of what it does." },
  ] as const;
</script>

<p>The equalizer adds bass and treble as you listen quieter, so music keeps its balance at any volume.</p>
<ol>
  <li>Check your earphones and DAC under <b>Main settings</b>.</li>
  <li>Mark your volumes in <b>My range</b>, also under <b>Main settings</b>. {app.settings.hearingRange ? "Done: the loudest one caps the volume." : "This also stops you from going too loud by accident."}</li>
  <li>Under <b>Tweaking</b>, shape the sound in <b>EQ</b> and <b>Profiles</b>, or tune the boost yourself with <b>Set by ear</b>.</li>
</ol>
{#if !app.settings.eqEnabled}<p class="warn">The equalizer is off. Switch it on with the power button above.</p>{/if}

<nav>
  {#each links as l}
    <button onclick={() => onopen(l.id)}>
      <span><b>{l.label}</b><small>{l.sub}</small></span>
      <Icon name="arrow-forward-up" size={16} />
    </button>
  {/each}
</nav>

<style>
  p, ol { font-size: 14px; line-height: 22px; margin: 0 0 10px; }
  ol { padding-left: 20px; }
  nav { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
  button { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; text-align: left; border: 1px solid var(--border); border-radius: 8px; background: var(--row-alt); }
  button:hover { background: var(--nav-hover); border-color: var(--primary); }
  span { display: flex; flex-direction: column; gap: 2px; }
  b { font-size: 15px; }
  small { font-size: 12px; color: var(--text2); }
</style>
