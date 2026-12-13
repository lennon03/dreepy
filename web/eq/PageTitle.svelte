<script lang="ts">
  // The page title in a settings header: "Settings / <page>". G0 option A: the breadcrumb of the settings nav, and on a
  // sub-page (Find my volume) a back button and a link to its parent. Option B: `b`, the page's own name.
  import { variant } from "../dev/variants.svelte";
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { crumbs } from "./SettingsNav.svelte";
  let { b }: { b: string } = $props();
  const c = $derived(variant("G0") === "A" ? crumbs() : { parents: [], page: b });
  const up = $derived(c.parents.filter((p) => p.open).at(-1));
</script>
{#if up}<button class="btn minimal back" onclick={up.open} use:tip={`Back to ${up.label}`}><Icon name="arrow-left" size={16} /></button>{/if}
<h2 class="page-title"><span class="crumb">Settings /</span>
  {#each c.parents as p}{#if p.open}<button class="crumb link" onclick={p.open}>{p.label}</button>{:else}<span class="crumb">{p.label}</span>{/if}<span class="crumb">{" / "}</span>{/each}{c.page}</h2>
<style>
  .back { margin-right: -8px; }
  .link { font: inherit; font-weight: 400; padding: 0; min-height: 24px; text-decoration: underline; text-decoration-color: transparent; text-underline-offset: 3px; }
  .link:hover { color: var(--text); text-decoration-color: currentColor; }
</style>
