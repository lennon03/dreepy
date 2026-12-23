// What a host other than the website can replace. The website runs on the defaults; web/android/main.ts changes them before it mounts.
// Read these when something runs, not when a module loads: the host sets them after the imports are done.
import type { Component } from "svelte";
import type { ServerMessage, Track } from "../../shared/types";
import type { DirHandle, FileHandle } from "./web/files";

export const host = {
  /** The player's screen; null: web/App.svelte. */
  player: null as (() => Promise<{ default: Component }>) | null,
  /** An installed app: it opens on the player and has no home page. */
  app: false,
  /** The setup page (/start) and the first-launch tour are offered. */
  onboarding: true,
  /** Last.fm scrobbling. */
  lastfm: true,
  /** A folder or song handle as read back from IndexedDB, with its methods again (a browser's own handles keep theirs). */
  reviveHandle: <H extends DirHandle | FileHandle>(h: H): H => h,
  /** Messages the host sends itself, as the helper does (the phone's volume). */
  listen: (_: (m: ServerMessage) => void): void => {},
  /** Under Headphones & volume, Volume: what the host adds. */
  volumeSettings: null as Component | null,
  /** Library settings, syncing: what the host has in place of the website's "Sync with phone". */
  librarySync: null as Component | null,
  /**
   * The host's own way out for the sound (the app's USB output), asked before each song loads with its source. null: nothing to do, the
   * browser plays as ever. `rate`: the context's; `sink`: what the chain goes into instead of the speakers; `paused`: the song loads
   * but waits for a press of play.
   */
  output: null as null | ((t: Track, src: string) => Promise<{ rate?: number; sink?: (ctx: AudioContext) => Promise<AudioNode>; paused?: boolean }> | null),
  /** A remembered folder was removed from the library. */
  releaseFolder: (_: DirHandle): void => {},
};
