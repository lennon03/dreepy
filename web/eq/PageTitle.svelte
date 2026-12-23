<script lang="ts">
  // The header title of a page reached from the Sound page: back to it, then "Sound / <page>".
  import Icon from "../player/ui/Icon.svelte";
  import { tip } from "../player/ui/tip.svelte";
  import { current, openEntry } from "./entries";
  const back = () => openEntry("sound");
</script>
<button class="btn minimal back" aria-label="Back to Sound" onclick={back} use:tip={"Back to Sound"}><Icon name="arrow-left" size={16} /></button>
<h2 class="page-title"><button class="crumb link" onclick={back}>Sound</button><span class="crumb">{" / "}</span>{current()?.label ?? ""}</h2>
<style>
  .back { margin-right: -8px; }
  .link { font: inherit; font-weight: 400; padding: 0; min-height: 24px; text-decoration: underline; text-decoration-color: transparent; text-underline-offset: 3px; }
  .link:hover { color: var(--text); text-decoration-color: currentColor; }
</style>
