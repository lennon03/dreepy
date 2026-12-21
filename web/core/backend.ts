// The one place the UI talks to its storage and library. Desktop: the Bun server (backend-server.ts, HTTP + WebSocket).
// Web: the browser itself (backend-web.ts: IndexedDB, picked files, localStorage). Both keep the routes of ARCHITECTURE.md.
import type { GlobalReply, GlobalTable } from "../../shared/global";
import type { CurveData, CurveInfo, Folder, LoudnessProfile, Playlist, ReplayGainStatus, ServerMessage, Settings, Track, UpdateStatus } from "../../shared/types";
import type { SpatialRender } from "../../shared/openjoc";
import { isWeb } from "./platform";
import { serverBackend } from "./backend-server";
import { webBackend } from "./backend-web";

export interface GainResult { trackGainDb: number | null; loudnessLufs: number | null; /** an Atmos song: the render the gain was measured in */ spatialRender?: SpatialRender }

export interface Backend {
  getSettings(): Promise<Settings>;
  putSettings(s: Settings, keepalive?: boolean): Promise<Settings>;

  getFolders(): Promise<Folder[]>;
  /** Desktop only: a folder by its path. */
  addFolder(path: string): Promise<Folder>;
  /** A folder picked in a dialog; null if cancelled. Starts a scan. */
  pickFolder(): Promise<Folder | null>;
  /** Web only: single files picked in a dialog; null if cancelled. */
  pickFiles(): Promise<Folder | null>;
  removeFolder(id: number): Promise<void>;
  scan(): Promise<void>;

  replayGain(): Promise<ReplayGainStatus>;
  measureAll(): Promise<ReplayGainStatus>;
  stopMeasuring(): Promise<ReplayGainStatus>;

  getTracks(): Promise<Track[]>;
  /** The gain of a song, measured first if it has none. */
  trackGain(id: number): Promise<GainResult>;
  /** Experimental loudness lab: the scan-ahead profile of a song (cached, analysed first if needed). Asked for only while the lab is on. */
  loudnessProfile(id: number): Promise<LoudnessProfile>;
  /** What the audio element plays. `render`: web only, the render an Atmos song is wanted in (default: the one the setting gives). */
  audioSrc(id: number, render?: SpatialRender): Promise<string>;
  /** The cover; "" when there is none. */
  artUrl(id: number, size: number, retry?: boolean): string;

  getPlaylists(): Promise<Playlist[]>;
  createPlaylist(name: string): Promise<Playlist>;
  updatePlaylist(id: number, patch: { name?: string; trackIds?: number[] }): Promise<Playlist>;
  deletePlaylist(id: number): Promise<void>;

  getCurves(): Promise<CurveInfo[]>;
  getCurve(id: string): Promise<CurveData>;
  importCurve(name: string, kind: "iem" | "target", text: string): Promise<CurveInfo>;

  /** Desktop only: sets the Windows master volume in dB (409 if it cannot be set). */
  setSystemVolume(db: number): Promise<void>;
  /** Desktop only: sets the Windows master volume as the 0..1 value its slider shows. */
  setSystemVolumeScalar(scalar: number): Promise<void>;

  /** All system sound (shared/global.ts), through the helper. Never throw: a reply says "none" (no helper), "old" or "error". */
  globalGet(): Promise<GlobalReply>;
  globalSet(patch: { enabled?: boolean; loudness?: boolean; eq?: boolean }): Promise<GlobalReply>;
  globalTable(table: GlobalTable): Promise<GlobalReply>;

  getUpdate(): Promise<UpdateStatus>;
  setUpdate(patch: { auto?: boolean; channel?: "release" | "commit" }): Promise<UpdateStatus>;
  checkUpdate(): Promise<UpdateStatus>;
  installUpdate(): Promise<UpdateStatus>;
  restartUpdate(): Promise<void>;

  /** Pushed messages (system volume, scan progress, curves, updates). `opened` runs on every (re)connect after the first. */
  listen(on: (m: ServerMessage) => void, reconnected: () => void): void;
}

export const backend: Backend = isWeb ? webBackend : serverBackend;
