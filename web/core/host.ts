// What a host other than the website can replace. The website runs on the defaults; web/android/main.ts changes them before it mounts.
// Read these when something runs, not when a module loads: the host sets them after the imports are done.
import type { IAudioMetadata } from "music-metadata";
import type { Component } from "svelte";
import type { ServerMessage, Track } from "../../shared/types";
import type { DirHandle, FileHandle, Found } from "./web/files";

/** What a host already knows about a song without reading it. Never a gain: the scan reads every file afterwards. */
export interface QuickTags { title?: string; artist?: string; albumArtist?: string; album?: string; trackNo?: number; discNo?: number; year?: number; durationSec?: number }

/** The host's index of a folder: tags by path, how many songs it knew there, and why it had none. */
export interface QuickIndex { tags: Map<string, QuickTags>; state: string; rows: number }

/** How one folder's scan went (the app's scan report). Times in ms. */
export interface ScanReport {
  folder: string; found: number; fresh: number; unchanged: number; native: number; web: number; failed: string[];
  index: { state: string; rows: number; matched: number } | null;
  ms: { list: number; rows: number; index: number; read: number; total: number };
}

export const host = {
  /** The player's screen; null: web/App.svelte. */
  player: null as (() => Promise<{ default: Component }>) | null,
  /** An installed app: it opens on the player and has no home page. */
  app: false,
  /** The intro page (/start) is offered, and shown to somebody new. */
  onboarding: true,
  /** Last.fm scrobbling. */
  lastfm: true,
  /** A folder or song handle as read back from IndexedDB, with its methods again (a browser's own handles keep theirs). */
  reviveHandle: <H extends DirHandle | FileHandle>(h: H): H => h,
  /** Messages the host sends itself, as the helper does (the phone's volume). */
  listen: (_: (m: ServerMessage) => void): void => {},
  /** The Loudness page, in the place of the website's Helper section: following the host's volume. */
  volumeSettings: null as Component | null,
  /** Advanced, in the place of the website's bit-perfect playback: the host's own. */
  bitPerfect: null as Component | null,
  /** Rows the host adds to the Sound page's list. */
  soundRows: null as Component | null,
  /** Library settings, syncing: what the host has in place of the website's "Sync with phone". */
  librarySync: null as Component | null,
  /**
   * The host's own way out for the sound (the app's USB output), asked before each song loads with its source. null: nothing to do, the
   * browser plays as ever. `rate`: the context's; `sink`: what the chain goes into instead of the speakers; `paused`: the song loads
   * but waits for a press of play.
   */
  output: null as null | ((t: Track, src: string) => Promise<{ rate?: number; sink?: (ctx: AudioContext) => Promise<AudioNode>; paused?: boolean }> | null),
  /** The song plays past all of the host's processing, into the sink above (the app's Pure on its DAC). Reactive. */
  pure: null as null | (() => boolean),
  /** The level of a volume control after the chain that the loudness boost follows (the app's DAC), read as part of the level. */
  dacDb: null as null | (() => number | undefined),
  /** Songs of a folder the host has tags for, by path (the app: Android's media index). `ask`: it may prompt for permission.
   * With this, a scan lists every new song at once, by its file name where the index has nothing. */
  quickTags: null as null | ((root: DirHandle, files: Found[], ask: boolean) => Promise<QuickIndex>),
  /** A song's tags read by the host; null: the web reader takes the file. */
  readTags: null as null | ((song: FileHandle, ext: string) => Promise<IAudioMetadata | null>),
  /** The address of a cover the host makes when it is loaded, from a song's picture or else its folder's cover file. */
  coverUrl: null as null | ((song: FileHandle, cover: FileHandle | undefined, px: number) => string),
  /** A song's levels for the seek bars worked out by the host; null: the web's way (web/wave.ts). */
  waveform: null as null | ((song: FileHandle, durationSec: number) => Promise<Uint8Array | null>),
  /** The seek bars show levels. Without them none are worked out. */
  seekLevels: (): boolean => true,
  /** Told how each folder's scan went. */
  scanned: null as null | ((r: ScanReport) => void),
  /** Library settings: rows the host adds under the folders. */
  libraryReport: null as Component | null,
  /** A remembered folder was removed from the library. */
  releaseFolder: (_: DirHandle): void => {},
};
