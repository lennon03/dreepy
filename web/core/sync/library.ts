// A device's own end of a sync: what its folder and library hold, and the playlist changes. The same code on the computer
// and on the phone.
import type { Playlist, Track } from "../../../shared/types";
import { api } from "..";
import { rescanFolder } from "../backend-web";
import { host } from "../host";
import type { DirHandle } from "../web/files";
import { idb } from "../web/idb";
import { fingerprint, listFiles } from "./files";
import { key, safePath } from "./paths";
import { LIKES, applyOp, type ListOp, type Manifest } from "./plan";

interface StoredTrack extends Track { folderId: number; path: string; unread?: boolean }

/** The library's folders that can be synced, and how many songs were added one by one (they belong to no folder). */
export async function syncFolders(): Promise<{ folders: { id: number; name: string; handle: DirHandle }[]; singles: number }> {
  await api.getFolders(); // the library is loaded
  const stored = await idb.all<{ id: number; path: string; handle?: DirHandle; single?: boolean }>("folders");
  const tracks = await idb.all<StoredTrack>("tracks");
  const alone = new Set(stored.filter((f) => f.single).map((f) => f.id));
  return {
    folders: stored.filter((f) => f.handle && !f.single).map((f) => ({ id: f.id, name: f.path, handle: host.reviveHandle(f.handle!) })),
    singles: tracks.filter((t) => alone.has(t.folderId)).length,
  };
}

async function folderOf(id: number) {
  const f = (await syncFolders()).folders.find((x) => x.id === id);
  if (!f) throw new Error("the folder is not in the library any more");
  return f;
}
const tracksOf = async (folderId: number) => (await idb.all<StoredTrack>("tracks")).filter((t) => t.folderId === folderId);

export async function localManifest(folderId: number, device: string, writable: boolean) {
  const folder = await folderOf(folderId);
  const { files, handles, bad } = await listFiles(folder.handle);
  const tracks = await tracksOf(folderId);
  const byPath = new Map(tracks.map((t) => [key(t.path), t])), byId = new Map(tracks.map((t) => [t.id, t.path]));
  for (const f of files) { const t = byPath.get(key(f.path)); if (t?.durationSec && !t.unread) f.sec = Math.round(t.durationSec); }
  const playlists = await api.getPlaylists();
  const songs = (p: Playlist) => p.trackIds.flatMap((id) => byId.get(id) ?? []);
  const manifest: Manifest = {
    device, folder: folder.name, writable, files,
    playlists: playlists.filter((p) => p.name !== LIKES).map((p) => ({ name: p.name, songs: songs(p) })),
    likes: playlists.filter((p) => p.name === LIKES).flatMap(songs),
  };
  return { manifest, handles, bad, handle: folder.handle };
}

/** Fingerprints of some files of a folder (by the paths of a manifest). */
export async function prints(handles: Awaited<ReturnType<typeof localManifest>>["handles"], paths: string[], onDone: (n: number) => void = () => {}): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [i, path] of paths.entries()) {
    const h = safePath(path) ? handles.get(key(path)) : undefined;
    if (h) try { out[path] = await fingerprint(h); } catch {} // unread: it counts as different, which only asks
    onDone(i + 1);
  }
  return out;
}

/** Reads new and changed files into the library, then changes the playlists. */
export async function applyLists(folderId: number, ops: ListOp[], rescan: boolean): Promise<void> {
  if (rescan) await rescanFolder(folderId);
  await api.refreshTracks();
  const tracks = await tracksOf(folderId);
  const byPath = new Map(tracks.map((t) => [key(t.path), t.id])), byId = new Map(tracks.map((t) => [t.id, t.path]));
  for (const op of ops) {
    const have = (await api.getPlaylists()).find((p) => key(p.name.trim()) === key(op.name.trim()));
    if (op.op === "create" && have) continue; // made meanwhile: it is not touched
    const p = have ?? (await api.createPlaylist(op.name));
    const trackIds = applyOp(p.trackIds, op, (id) => byId.get(id), (path) => byPath.get(key(path)));
    await api.updatePlaylist(p.id, { trackIds });
  }
}
