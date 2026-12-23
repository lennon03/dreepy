<script lang="ts">
  // The app's context menus (nav.menu, made by the shared player/actions.ts) as a sheet from the bottom.
  import { nav, type MenuItem } from "../../player/nav.svelte";
  import Icon from "../../player/ui/Icon.svelte";
  import Sheet from "./Sheet.svelte";
  let armed = $state<MenuItem | null>(null);
  $effect(() => { nav.menu; armed = null; });
  function run(i: MenuItem) {
    if (i.confirm && armed !== i) { armed = i; return; }
    nav.menu = null;
    i.run();
  }
</script>
{#if nav.menu}
  <Sheet label="Menu" role="menu" onclose={() => (nav.menu = null)}>
    {#each nav.menu?.items ?? [] as i}
      {#if i === "sep"}<div class="sep"></div>
      {:else}
        <button role="menuitem" class="pick press" class:danger={armed === i} onclick={() => run(i)}>
          <span class="mi">{#if i.checked}<Icon name="check" size={20} />{:else if i.icon}<Icon name={i.icon} size={20} />{/if}</span>
          {#if i.curve}<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d={i.curve} fill="none" stroke="currentColor" stroke-width="1.5" /></svg>{/if}
          <span class="ellipsis">{armed === i ? i.confirm?.replace("Click", "Tap") : i.label}</span>
        </button>
      {/if}
    {/each}
  </Sheet>
{/if}
<style>
  .danger, .danger .mi { color: var(--error); }
  .sep { height: 1px; margin: 4px 0; background: var(--elev-border); }
</style>
