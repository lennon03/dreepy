// Typed wrappers for every route in ARCHITECTURE.md, through the backend (the browser).
// Folder and playlist calls also refresh `app`.
import { backend } from "./backend";
import { refreshCurves, refreshFolders, refreshLibrary, refreshPlaylists, refreshTracks } from "./store.svelte";

export const api = {
  getSettings: () => backend.getSettings(),
  putSettings: (s: Parameters<typeof backend.putSettings>[0]) => backend.putSettings(s),

  getFolders: () => backend.getFolders(),
  async pickFolder() {
    const f = await backend.pickFolder();
    if (f) await refreshFolders();
    return f;
  },
  /** Songs picked one by one. */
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
  artThumb: (id: number, size: number, retry = false) => backend.artThumb(id, size, retry),
  artThumbLoad: (id: number, size: number) => backend.artThumbLoad(id, size),

  lyrics: (id: number, web: boolean) => backend.lyrics(id, web),
  waveform: (id: number) => backend.waveform(id),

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

  getCurves: () => backend.getCurves(),
  getCurve: (id: string) => backend.getCurve(id),
  async importCurve(name: string, kind: "iem" | "target", text: string) {
    const c = await backend.importCurve(name, kind, text);
    await refreshCurves();
    return c;
  },
};
