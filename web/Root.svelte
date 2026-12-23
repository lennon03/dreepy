<script lang="ts">
  // Which page the address shows. The player (App.svelte), the settings, the hub and the guide load only when asked for, so the guide never
  // sits on the player's start-up path. The installed app opens straight into the player.
  import "./theme.css";
  import { hasPlayer } from "../shared/mode";
  import { host } from "./core/host";
  import { currentPlace } from "./core/mode.svelte";
  import { parseRoute, settingsPath } from "./router";
  import { route, standalone } from "./router.svelte";
  import { isNew } from "./start/first";

  // the Settings button of older extensions opens /#extension
  if (route.now.view === "hub" && location.hash === "#extension") { history.replaceState(null, "", "/settings/where"); route.now = parseRoute("/settings/where"); }
  if (route.now.view === "hub" && (host.app || standalone())) { history.replaceState(null, "", "/player"); route.now = parseRoute("/player"); }
  // somebody new hears the difference first; replaced, so Back leaves and nothing loops. Not in the app: it opens on the player.
  if ((route.now.view === "hub" || route.now.view === "player") && host.onboarding && isNew()) { history.replaceState(null, "", "/start"); route.now = parseRoute("/start"); }
  const r = $derived(route.now);
  // Outside the player's place the player's address shows the settings. The entry is replaced, so Back leaves it and nothing loops.
  let instead = $state(false);
  const there = $derived(hasPlayer(currentPlace()));
  $effect(() => {
    if (r.view !== "player" || there) return;
    instead = true;
    history.replaceState(null, "", settingsPath(null));
    route.now = parseRoute("/settings");
  });
</script>

{#if r.view === "player"}
  {#if there}{#await host.player?.() ?? import("./App.svelte") then m}<m.default />{/await}{/if}
{:else if r.view === "settings"}
  {#await import("./settings/SettingsPage.svelte") then m}<m.default section={r.section} {instead} />{/await}
{:else if r.view === "start"}
  {#await import("./start/Hear.svelte") then m}<m.default />{/await}
{:else if r.view === "docs"}
  {#await import("./docs/Docs.svelte") then m}<m.default page={r.page} />{/await}
{:else}
  {#await import("./hub/Hub.svelte") then m}<m.default />{/await}
{/if}
