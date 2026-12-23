// The one place the UI talks to its storage and library: the browser itself (backend-web.ts: IndexedDB, picked files, localStorage).
import type { IrUpload } from "../../shared/convolution";
import type { Lyrics } from "../../shared/lyrics";
import type { GlobalOutput, GlobalReply, GlobalPatch, GlobalTable } from "../../shared/global";
import type { CurveData, CurveInfo, Folder, LoudnessProfile, Playlist, ReplayGainStatus, ServerMessage, Settings, Track } from "../../shared/types";
import type { Solo, SpatialRender } from "../../shared/openjoc";
import { webBackend } from "./backend-web";

export interface GainResult { trackGainDb: number | null; loudnessLufs: number | null; peakDb?: number | null; /** an Atmos song: the render the gain was measured in */ spatialRender?: SpatialRender }

export interface Backend {
  /** As stored, not checked: null when there are none yet, undefined when they cannot be read (they are kept aside then). */
  getSettings(): Promise<unknown>;
  putSettings(s: Settings, keepalive?: boolean): Promise<Settings>;

  getFolders(): Promise<Folder[]>;
  /** A folder picked in a dialog; null if cancelled. Starts a scan. */
  pickFolder(): Promise<Folder | null>;
  /** Single files picked in a dialog; null if cancelled. */
  pickFiles(): Promise<Folder | null>;
  removeFolder(id: number): Promise<void>;
  scan(): Promise<void>;

  replayGain(): Promise<ReplayGainStatus>;
  measureAll(): Promise<ReplayGainStatus>;
  stopMeasuring(): Promise<ReplayGainStatus>;

  getTracks(): Promise<Track[]>;
  /** Read access to the song's folder. It may prompt, which needs a click: call it early in one, before measuring. Throws NoAccess. */
  /** A song listed before its file was read is read here, and returned: the page's copy of it is not the whole truth. */
  askAccess(id: number): Promise<Track | void>;
  /** The gain of a song, measured first if it has none. Never prompts: throws NoAccess without access. */
  trackGain(id: number): Promise<GainResult>;
  /** The song's true peak (dBFS), measuring it when it is not known; a gain the song has stays. */
  trackPeak(id: number): Promise<number | null>;
  /** How many channels the song's file has; read from it for a song scanned before this was kept. Undefined: the file does not say. */
  channels(id: number): Promise<number | undefined>;
  /** An Atmos song that is being measured goes before the others (the one that plays). */
  measureFirst(id: number): void;
  /** `f` hears how far the measure of an Atmos song is (0..1), and null when it is over. */
  onMeasuring(f: (id: number, part: number | null) => void): void;
  /** Experimental loudness lab: the scan-ahead profile of a song (cached, analysed first if needed). Asked for only while the lab is on. */
  loudnessProfile(id: number): Promise<LoudnessProfile>;
  /** A song's level per half second (web/wave.ts), for seek bars; null when it cannot be had. */
  waveform(id: number): Promise<Uint8Array | null>;
  /** What the audio element plays. For an Atmos song, the render it is wanted in (default: the one the setting gives) and what is isolated. */
  audioSrc(id: number, render?: SpatialRender, solo?: Solo | null): Promise<string>;
  /** The song's file for reading it, without asking for access: throws when that is needed first (after a reload, until it plays). */
  songFile(id: number): Promise<File>;
  /** A song counts as played (shared/plays.ts): kept with it. Null: no such song. */
  played(id: number): Promise<{ plays: number; playedAt: number } | null>;
  /** The cover; "" when there is none. */
  artUrl(id: number, size: number, retry?: boolean): string;
  /** A small copy of the cover for a tile of `size` css px, only when it is ready now ("" when it has to be made first, see artThumbLoad). */
  artThumb(id: number, size: number, retry?: boolean): string;
  /** Makes (or reads) the small copy: a few at a time, `cancel` when the tile is gone. Null when artThumb already has it or there is no cover. */
  artThumbLoad(id: number, size: number): { done: Promise<string>; cancel(): void } | null;

  /** The lyrics of a song: a file next to it or its tags, then (only with `web`) lrclib.net. Null when there are none. */
  lyrics(id: number, web: boolean): Promise<Lyrics | null>;

  getPlaylists(): Promise<Playlist[]>;
  createPlaylist(name: string): Promise<Playlist>;
  updatePlaylist(id: number, patch: { name?: string; trackIds?: number[] }): Promise<Playlist>;
  deletePlaylist(id: number): Promise<void>;

  getCurves(): Promise<CurveInfo[]>;
  getCurve(id: string): Promise<CurveData>;
  importCurve(name: string, kind: "iem" | "target", text: string): Promise<CurveInfo>;

  /** Through the helper: sets the system master volume in dB (it fails if it cannot be set). */
  setSystemVolume(db: number): Promise<void>;
  /** Through the helper: sets the system master volume as the 0..1 value its slider shows. */
  setSystemVolumeScalar(scalar: number): Promise<void>;

  /** All system sound (shared/global.ts), through the helper. Never throw: a reply says "none" (no helper), "old" or "error". */
  globalGet(): Promise<GlobalReply>;
  globalOutput(): Promise<GlobalOutput | "none" | "old">;
  globalSet(patch: GlobalPatch): Promise<GlobalReply>;
  globalIr(file: IrUpload): Promise<GlobalReply>;
  globalTable(table: GlobalTable): Promise<GlobalReply>;

  /** Pushed messages (system volume, scan progress, curves). `opened` runs on every (re)connect after the first. */
  listen(on: (m: ServerMessage) => void, reconnected: () => void): void;
}

export const backend: Backend = webBackend;
