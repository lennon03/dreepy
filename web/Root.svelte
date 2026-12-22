<script lang="ts">
  // Which page the address shows. The player (App.svelte), the settings, the hub and the guide load only when asked for, so the guide never
  // sits on the player's start-up path. The installed app opens straight into the player.
  import "./theme.css";
  import { parseRoute } from "./router";
  import { route, standalone } from "./router.svelte";

  // the Settings button of older extensions opens /#extension
  if (route.now.view === "hub" && location.hash === "#extension") { history.replaceState(null, "", "/settings/where"); route.now = parseRoute("/settings/where"); }
  if (route.now.view === "hub" && standalone()) { history.replaceState(null, "", "/player"); route.now = parseRoute("/player"); }
  const r = $derived(route.now);
</script>

{#if r.view === "player"}
  {#await import("./App.svelte") then m}<m.default />{/await}
{:else if r.view === "settings"}
  {#await import("./settings/SettingsPage.svelte") then m}<m.default section={r.section} />{/await}
{:else if r.view === "start"}
  {#await import("./start/Start.svelte") then m}<m.default />{/await}
{:else if r.view === "docs"}
  {#await import("./docs/Docs.svelte") then m}<m.default page={r.page} />{/await}
{:else}
  {#await import("./hub/Hub.svelte") then m}<m.default />{/await}
{/if}
