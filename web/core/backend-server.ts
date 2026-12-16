// Desktop backend: the Bun server on this PC (routes in ARCHITECTURE.md).
import { globalReply, type GlobalReply } from "../../shared/global";
import type { CurveData, CurveInfo, Folder, LoudnessProfile, Playlist, ReplayGainStatus, ServerMessage, Settings, Track, UpdateStatus } from "../../shared/types";
import type { Backend, GainResult } from "./backend";
import { request } from "./http";

/** The app's /api/global routes forward to the helper; 503 is "helper not running", 501 "helper too old". */
async function globalCall(method: "GET" | "PUT", path: string, body?: unknown): Promise<GlobalReply> {
  try {
    const r = await fetch(path, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return globalReply(r.status, await r.json().catch(() => null));
  } catch { return globalReply(0, null); }
}

export const serverBackend: Backend = {
  getSettings: () => request<Settings>("GET", "/api/settings"),
  putSettings: (s, keepalive = false) => request<Settings>("PUT", "/api/settings", s, keepalive),

  getFolders: () => request<Folder[]>("GET", "/api/folders"),
  addFolder: (path) => request<Folder>("POST", "/api/folders", { path }),
  pickFolder: () => request<Folder | null>("POST", "/api/folders/pick"),
  pickFiles: () => Promise.reject(new Error("not on the desktop")),
  removeFolder: (id) => request<void>("DELETE", `/api/folders/${id}`),
  scan: () => request<void>("POST", "/api/scan"),

  replayGain: () => request<ReplayGainStatus>("GET", "/api/replaygain"),
  measureAll: () => request<ReplayGainStatus>("POST", "/api/replaygain"),
  stopMeasuring: () => request<ReplayGainStatus>("DELETE", "/api/replaygain"),

  getTracks: () => request<Track[]>("GET", "/api/tracks"),
  trackGain: (id) => request<GainResult>("POST", `/api/tracks/${id}/gain`),
  loudnessProfile: (id) => request<LoudnessProfile>("POST", `/api/tracks/${id}/profile`),
  audioSrc: async (id) => `/api/tracks/${id}/audio`,
  artUrl: (id, size, retry = false) => `/api/tracks/${id}/art?size=${size}${retry ? "&retry=1" : ""}`,

  getPlaylists: () => request<Playlist[]>("GET", "/api/playlists"),
  createPlaylist: (name) => request<Playlist>("POST", "/api/playlists", { name }),
  updatePlaylist: (id, patch) => request<Playlist>("PUT", `/api/playlists/${id}`, patch),
  deletePlaylist: (id) => request<void>("DELETE", `/api/playlists/${id}`),

  getCurves: () => request<CurveInfo[]>("GET", "/api/curves"),
  getCurve: (id) => request<CurveData>("GET", `/api/curves/${encodeURIComponent(id)}`),
  importCurve: (name, kind, text) => request<CurveInfo>("POST", "/api/curves", { name, kind, text }),

  setSystemVolumeScalar: (scalar) => request<unknown>("PUT", "/api/system-volume", { scalar }).then(() => undefined),
  setSystemVolume: (db) => request<unknown>("PUT", "/api/system-volume", { db }).then(() => undefined),

  globalGet: () => globalCall("GET", "/api/global"),
  globalSet: (patch) => globalCall("PUT", "/api/global", patch),
  globalTable: (table) => globalCall("PUT", "/api/global/table", table),

  getUpdate: () => request<UpdateStatus>("GET", "/api/update"),
  setUpdate: (patch) => request<UpdateStatus>("PUT", "/api/update", patch),
  checkUpdate: () => request<UpdateStatus>("POST", "/api/update/check"),
  installUpdate: () => request<UpdateStatus>("POST", "/api/update/install"),
  /** Restarts the app and reloads the page once the new build answers. Throws if it does not within a minute. */
  async restartUpdate() {
    const before = (await request<UpdateStatus>("GET", "/api/update")).build;
    await request<void>("POST", "/api/update/restart");
    const same = (b: UpdateStatus["build"]) => b?.version === before?.version && b?.commit === before?.commit && b?.time === before?.time;
    for (const end = Date.now() + 60_000; Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, 1000));
      try { if (!same((await request<UpdateStatus>("GET", "/api/update")).build)) { location.reload(); return; } } catch {} // down for a moment
    }
    throw new Error("Dreepy did not start again. Open it yourself.");
  },

  listen(on, reconnected) {
    let delay = 500;
    let first = true;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const sock = new WebSocket(`${proto}//${location.host}/ws`);
      let opened = false;
      sock.onopen = () => {
        delay = 500;
        if (opened) return;
        opened = true;
        if (!first) reconnected(); // we may have missed changes
        first = false;
      };
      sock.onmessage = (ev) => {
        let m: ServerMessage;
        try { m = JSON.parse(ev.data); } catch { return; }
        on(m);
      };
      sock.onclose = () => {
        // the last system volume is kept while down
        setTimeout(connect, delay);
        delay = Math.min(delay * 2, 5000);
      };
      sock.onerror = () => { try { sock.close(); } catch {} };
    };
    connect();
  },
};
