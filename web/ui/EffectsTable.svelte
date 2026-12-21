<script lang="ts">
  // Which effect works in which place. The one honest answer to "what does this do, and where": on the home page and in Where it works.
  import { PLACES, type Place } from "../../shared/mode";
  import Icon from "../player/ui/Icon.svelte";
  let { on = null }: { on?: Place | null } = $props();
  const rows: [string, string, Place[]][] = [
    ["Volume boost", "More bass and treble as you turn down", ["player", "browser", "computer"]],
    ["Equalizer", "Your own bands, or a preset to import", ["player", "browser", "computer"]],
    ["Even loudness", "Every song equally loud", ["player", "browser", "computer"]],
    ["Spatial audio", "Atmos files in 3D on headphones", ["player"]],
    ["Convolution", "A room or headphone recording (BRIR)", ["player"]],
  ];
</script>
<table>
  <thead><tr><td></td>{#each PLACES as p (p.id)}<th scope="col" class:on={on === p.id}>{p.title}</th>{/each}</tr></thead>
  <tbody>
    {#each rows as [name, line, where] (name)}
      <tr><th scope="row">{name}<small>{line}</small></th>
        {#each PLACES as p (p.id)}<td class:on={on === p.id}>{#if where.includes(p.id)}<span class="yes"><Icon name="check" size={18} /><span class="sr">Yes</span></span>{:else}<span class="no" aria-hidden="true"></span><span class="sr">No</span>{/if}</td>{/each}</tr>
    {/each}
  </tbody>
</table>
<style>
  table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 20px; }
  th { text-align: left; font-weight: 500; }
  thead th { padding: 0 8px 12px; text-align: center; vertical-align: bottom; color: var(--text2); }
  thead th.on { color: var(--text); }
  tbody th { padding: 12px 8px 12px 0; }
  tbody tr { border-top: 1px solid var(--line); }
  small { display: block; font-size: 13px; font-weight: 400; color: var(--text2); }
  thead td { width: 43%; }
  tbody td { width: 19%; }
  td { padding: 8px; text-align: center; }
  .yes { display: inline-flex; vertical-align: middle; color: var(--good); }
  .no { display: inline-block; vertical-align: middle; width: 10px; height: 2px; border-radius: 1px; background: var(--control-border); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @media (max-width: 560px) { small { display: none; } thead td { width: 34%; } tbody td { width: 22%; } thead th { font-size: 12px; line-height: 16px; } }
</style>
