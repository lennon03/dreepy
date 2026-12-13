// Typed wrappers for every route in ARCHITECTURE.md, through the backend (the server, or the browser in the web version).
// Folder and playlist calls also refresh `app`.
import { backend } from "./backend";
import { flushSettings, refreshCurves, refreshFolders, refreshLibrary, refreshPlaylists, refreshTracks } from "./store.svelte";

export const api = {
  getSettings: () => backend.getSettings(),
  putSettings: (s: Parameters<typeof backend.putSettings>[0]) => backend.putSettings(s),

  getFolders: () => backend.getFolders(),
  async addFolder(path: string) {
    const f = await backend.addFolder(path);
    await refreshFolders();
    return f;
  },
  async pickFolder() {
    const f = await backend.pickFolder();
    if (f) await refreshFolders();
    return f;
  },
  /** Web only: songs picked one by one. */
  async pickFiles() {
    const f = await backend.pickFiles();
    if (f) await refreshFolders();
    return f;
  },
  async removeFolder(id: number) {
    await backend.removeFolder(id);
    await refreshLibrary();
  },
  scan: () => backend.scan(),

  replayGain: () => backend.replayGain(),
  measureAll: () => backend.measureAll(),
  stopMeasuring: () => backend.stopMeasuring(),

  getTracks: () => backend.getTracks(),
  /** The gain of a song; it is measured first if it has none. */
  trackGain: (id: number) => backend.trackGain(id),
  refreshTracks,
  /** The cover of a song; "" when it has none. */
  artUrl: (id: number, size = 512, retry = false) => backend.artUrl(id, size, retry),

  getPlaylists: () => backend.getPlaylists(),
  async createPlaylist(name: string) {
    const p = await backend.createPlaylist(name);
    await refreshPlaylists();
    return p;
  },
  async updatePlaylist(id: number, patch: { name?: string; trackIds?: number[] }) {
    const p = await backend.updatePlaylist(id, patch);
    await refreshPlaylists();
    return p;
  },
  async deletePlaylist(id: number) {
    await backend.deletePlaylist(id);
    await refreshPlaylists();
  },

  setSystemVolume: (db: number) => backend.setSystemVolume(db),
  setSystemVolumeScalar: (scalar: number) => backend.setSystemVolumeScalar(scalar),
  getUpdate: () => backend.getUpdate(),
  setUpdate: (patch: { auto?: boolean; channel?: "release" | "commit" }) => backend.setUpdate(patch),
  checkUpdate: () => backend.checkUpdate(),
  installUpdate: () => backend.installUpdate(),
  /** Saves the settings, restarts the app and reloads the page once the new build answers. */
  async restartUpdate() {
    await flushSettings();
    await backend.restartUpdate();
  },

  getCurves: () => backend.getCurves(),
  getCurve: (id: string) => backend.getCurve(id),
  async importCurve(name: string, kind: "iem" | "target", text: string) {
    const c = await backend.importCurve(name, kind, text);
    await refreshCurves();
    return c;
  },
};
