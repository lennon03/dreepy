<script lang="ts">
  // library_view_header.rs + nav_buttons.rs. `detail` pages show only the arrows, over the page.
  import type { Snippet } from "svelte";
  import { host } from "../core/host";
  import { nav } from "./nav.svelte";
  import Icon from "./ui/Icon.svelte";
  import { tip } from "./ui/tip.svelte";
  let { title, rights, back = true }: { title?: string; rights?: Snippet; back?: boolean } = $props();
</script>
<header>
  {#if back}
    <div class="nav nav-group">
      {#if nav.phone && !host.app}<button class="nav-btn" onclick={() => (nav.drawer = true)} use:tip={"Menu"}><Icon name="layout-sidebar" /></button>{/if}
      <button class="nav-btn" disabled={!nav.stack.length} onclick={() => nav.back()} use:tip={"Back"}><Icon name="arrow-left" /></button>
      {#if nav.ahead.length}<div class="fwd"><button class="nav-btn" onclick={() => nav.forward()} use:tip={"Forward"}><Icon name="arrow-right" /></button></div>{/if}
    </div>
    <div class="gap" class:two={nav.phone && !host.app}></div>
  {/if}
  {#if title}<h1 class="ellipsis">{title}</h1>{/if}
  {@render rights?.()}
</header>
<style>
  header { position: relative; flex: none; display: flex; gap: 6px; height: 49px; padding: 10px; border-bottom: 1px solid var(--border); }
  .nav { position: absolute; top: 10px; left: 10px; z-index: 1; }
  .gap { flex: none; width: 28px; }
  .two { width: 60px; }
  h1 { flex: 1; padding-left: 5px; font-size: 18px; line-height: 28px; font-weight: 600; }
  .fwd { position: absolute; left: 24px; display: none; padding-left: 4px; border-radius: 0 6px 6px 0; background: var(--bg2); }
  .nav:hover .fwd, .nav:focus-within .fwd { display: block; }
</style>
