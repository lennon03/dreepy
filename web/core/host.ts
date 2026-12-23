// What a host other than the website can replace. The website runs on the defaults; web/android/main.ts changes them before it mounts.
// Read these when something runs, not when a module loads: the host sets them after the imports are done.
import type { Component } from "svelte";

export const host = {
  /** The player's screen; null: web/App.svelte. */
  player: null as (() => Promise<{ default: Component }>) | null,
  /** An installed app: it opens on the player and has no home page. */
  app: false,
  /** The setup page (/start) and the first-launch tour are offered. */
  onboarding: true,
  /** Last.fm scrobbling. */
  lastfm: true,
};
