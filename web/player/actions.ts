// Shared UI actions that open dialogs and call the API.
import { api, app } from "../core";
import { nav } from "./nav.svelte";

function report(e: unknown) { app.error = (e as Error)?.message ?? String(e); }

export function newPlaylist(thenAdd: number[] = []) {
  nav.dialog = {
    kind: "prompt", title: "New playlist", value: "", confirmLabel: "Create",
    onok: async (name) => {
      try {
        const p = await api.createPlaylist(name.trim());
        if (thenAdd.length) await api.updatePlaylist(p.id, { trackIds: thenAdd });
        if (!thenAdd.length) nav.go({ kind: "playlist", id: p.id });
      } catch (e) { report(e); }
    },
  };
}
export function renamePlaylist(id: number, current: string) {
  nav.dialog = {
    kind: "prompt", title: "Rename playlist", value: current, confirmLabel: "Rename",
    onok: (name) => api.updatePlaylist(id, { name: name.trim() }).catch(report) as unknown as void,
  };
}
export function deletePlaylist(id: number, name: string) {
  nav.dialog = {
    kind: "confirm", title: "Delete playlist", message: `Delete "${name}"? Your music files are not touched.`, confirmLabel: "Delete", danger: true,
    onok: async () => {
      try { await api.deletePlaylist(id); if (nav.view.kind === "playlist" && nav.view.id === id) nav.back(); } catch (e) { report(e); }
    },
  };
}
export async function addToPlaylist(id: number, ids: number[]) {
  const p = app.playlists.find((x) => x.id === id);
  if (!p) return;
  try { await api.updatePlaylist(id, { trackIds: [...p.trackIds, ...ids] }); } catch (e) { report(e); }
}
export async function setPlaylistTracks(id: number, ids: number[]) {
  try { await api.updatePlaylist(id, { trackIds: ids }); } catch (e) { report(e); }
}
