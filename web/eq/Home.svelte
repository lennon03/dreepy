<script lang="ts">
  // The first page of the equalizer: what to do, then a link to each page, by group.
  import { app } from "../core";
  import Icon from "../player/ui/Icon.svelte";

  let { groups, onopen }: { groups: { title: string; links: { id: string; label: string; sub: string }[] }[]; onopen: (id: string) => void } = $props();
</script>

<p>The equalizer adds bass and treble as you listen quieter, so music keeps its balance at any volume.</p>
<ol>
  <li>Check your earphones and DAC under <b>Gear</b>.</li>
  <li>Mark your volumes in <b>My range</b>. {app.settings.hearingRange ? "Done: the loudest one caps the volume." : "This also stops you from going too loud by accident."}</li>
  <li>Shape the sound under <b>EQ</b> and <b>Profiles</b>, or tune the boost yourself with <b>Set by ear</b>.</li>
</ol>
{#if !app.settings.eqEnabled}<p class="warn">The equalizer is off. Switch it on with the power button above.</p>{/if}

<nav>
  {#each groups as g}
    <h3>{g.title}</h3>
    {#each g.links as l}
      <button onclick={() => onopen(l.id)}>
        <span><b>{l.label}</b><small>{l.sub}</small></span>
        <Icon name="arrow-forward-up" size={16} />
      </button>
    {/each}
  {/each}
</nav>

<style>
  p, ol { font-size: 14px; line-height: 22px; margin: 0 0 10px; }
  ol { padding-left: 20px; }
  nav { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
  h3 { margin: 12px 0 0; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--text2); }
  button { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; text-align: left; border: 1px solid var(--border); border-radius: 8px; background: var(--row-alt); }
  button:hover { background: var(--nav-hover); border-color: var(--primary); }
  span { display: flex; flex-direction: column; gap: 2px; }
  b { font-size: 15px; }
  small { font-size: 12px; color: var(--text2); }
</style>
