// Typed wrappers for every route in ARCHITECTURE.md. Folder and playlist calls also refresh `app`.
import type { CurveData, CurveInfo, Folder, Playlist, ReplayGainStatus, Settings, Track, UpdateStatus } from "../../shared/types";
import { artUrl, audioUrl, request } from "./http";
import { flushSettings, refreshCurves, refreshFolders, refreshLibrary, refreshPlaylists, refreshTracks } from "./store.svelte";

export const api = {
  getSettings: () => request<Settings>("GET", "/api/settings"),
  putSettings: (s: Settings) => request<Settings>("PUT", "/api/settings", s),

  getFolders: () => request<Folder[]>("GET", "/api/folders"),
  async addFolder(path: string) {
    const f = await request<Folder>("POST", "/api/folders", { path });
    await refreshFolders();
    return f;
  },
  async pickFolder() {
    const f = await request<Folder | null>("POST", "/api/folders/pick");
    if (f) await refreshFolders();
    return f;
  },
  async removeFolder(id: number) {
    await request<void>("DELETE", `/api/folders/${id}`);
    await refreshLibrary();
  },
  scan: () => request<void>("POST", "/api/scan"),

  replayGain: () => request<ReplayGainStatus>("GET", "/api/replaygain"),
  measureAll: () => request<ReplayGainStatus>("POST", "/api/replaygain"),
  stopMeasuring: () => request<ReplayGainStatus>("DELETE", "/api/replaygain"),

  getTracks: () => request<Track[]>("GET", "/api/tracks"),
  /** The gain of a song; the server measures it first if it has none. */
  trackGain: (id: number) => request<{ trackGainDb: number | null; loudnessLufs: number | null }>("POST", `/api/tracks/${id}/gain`),
  refreshTracks,
  audioUrl,
  artUrl,

  getPlaylists: () => request<Playlist[]>("GET", "/api/playlists"),
  async createPlaylist(name: string) {
    const p = await request<Playlist>("POST", "/api/playlists", { name });
    await refreshPlaylists();
    return p;
  },
  async updatePlaylist(id: number, patch: { name?: string; trackIds?: number[] }) {
    const p = await request<Playlist>("PUT", `/api/playlists/${id}`, patch);
    await refreshPlaylists();
    return p;
  },
  async deletePlaylist(id: number) {
    await request<void>("DELETE", `/api/playlists/${id}`);
    await refreshPlaylists();
  },

  getUpdate: () => request<UpdateStatus>("GET", "/api/update"),
  setUpdate: (patch: { auto?: boolean; channel?: "release" | "commit" }) => request<UpdateStatus>("PUT", "/api/update", patch),
  checkUpdate: () => request<UpdateStatus>("POST", "/api/update/check"),
  installUpdate: () => request<UpdateStatus>("POST", "/api/update/install"),
  /** Saves the settings, restarts the app and reloads the page once the new build answers. Throws if it does not within a minute. */
  async restartUpdate() {
    const before = (await request<UpdateStatus>("GET", "/api/update")).build;
    await flushSettings();
    await request<void>("POST", "/api/update/restart");
    const same = (b: UpdateStatus["build"]) => b?.version === before?.version && b?.commit === before?.commit && b?.time === before?.time;
    for (const end = Date.now() + 60_000; Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, 1000));
      try { if (!same((await request<UpdateStatus>("GET", "/api/update")).build)) { location.reload(); return; } } catch {} // down for a moment
    }
    throw new Error("Dreepy did not start again. Open it yourself.");
  },

  getCurves: () => request<CurveInfo[]>("GET", "/api/curves"),
  getCurve: (id: string) => request<CurveData>("GET", `/api/curves/${encodeURIComponent(id)}`),
  async importCurve(name: string, kind: "iem" | "target", text: string) {
    const c = await request<CurveInfo>("POST", "/api/curves", { name, kind, text });
    await refreshCurves();
    return c;
  },
};
