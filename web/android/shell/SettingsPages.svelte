<script lang="ts" module>
  // The one place the phone reaches the settings pages through. The website's Sound page is the way to all of them, in the app too; this
  // says which pages the app has. Every page must be named, so `bun run check` fails until someone decides where a new one goes.
  import type { EqTab, MainPage } from "../../player/nav.svelte";

  export const SHOWN: Record<MainPage | EqTab | "library", boolean> = {
    sound: true,
    gear: true,
    ear: true,
    magic: true,
    peq: true,
    spatial: true,
    library: true,
    export: true,
    lab: true,
    advanced: true,
    preview: true,
    about: true,
    output: false, // Equalizer APO / EasyEffects: no system-wide equalizer from the app
    visualiser: false, // the sidebar's: a phone has none
  };
</script>
<script lang="ts">
  // One settings page: the web's own page components.
  import { player } from "../../core";
  import EqSettings from "../../eq/EqSettings.svelte";
  import LibraryPage from "../../player/LibraryPage.svelte";
  import { nav, type SettingsTab } from "../../player/nav.svelte";

  let { page }: { page: SettingsTab } = $props();
  // Pure skips what the sound pages set: they say so and are greyed (still usable, for the speaker)
  const skipped = $derived(player.pure && page !== "library" && !(page === "main" && ["advanced", "about", "export"].includes(nav.main.page)));
</script>
{#if skipped}<p class="pure" role="status">Pure is on: the DAC gets the song without any of these</p>{/if}
<div class="shared" class:skipped>
  {#if page === "library"}<LibraryPage />{:else}<EqSettings page={page === "equalizer" ? "tweak" : "main"} />{/if}
</div>
<style>
  .shared { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; }
  .shared :global(b) { font-weight: 600; }
  .skipped { opacity: .45; }
  .pure { flex: none; padding: max(8px, env(safe-area-inset-top)) 16px 8px; font-size: 13px; color: var(--accent); }
</style>
