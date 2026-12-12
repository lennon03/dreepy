import type { Playlist } from "../shared/types";
import { db } from "./db";

function trackIds(id: number): number[] {
  return (db.query("SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY pos").all(id) as { track_id: number }[]).map((r) => r.track_id);
}
export function listPlaylists(): Playlist[] {
  return (db.query("SELECT id, name FROM playlists ORDER BY id").all() as { id: number; name: string }[]).map((p) => ({ ...p, trackIds: trackIds(p.id) }));
}
export function getPlaylist(id: number): Playlist | null {
  const p = db.query("SELECT id, name FROM playlists WHERE id = ?").get(id) as { id: number; name: string } | null;
  return p ? { ...p, trackIds: trackIds(id) } : null;
}
export function createPlaylist(name: string): Playlist {
  const p = db.query("INSERT INTO playlists (name) VALUES (?) RETURNING id, name").get(name) as { id: number; name: string };
  return { ...p, trackIds: [] };
}
export function updatePlaylist(id: number, patch: { name?: string; trackIds?: number[] }): Playlist | null {
  if (!getPlaylist(id)) return null;
  db.transaction(() => {
    if (patch.name !== undefined) db.query("UPDATE playlists SET name = ? WHERE id = ?").run(patch.name, id);
    if (patch.trackIds) {
      db.query("DELETE FROM playlist_tracks WHERE playlist_id = ?").run(id);
      const ins = db.query("INSERT INTO playlist_tracks (playlist_id, pos, track_id) SELECT ?, ?, id FROM tracks WHERE id = ?");
      let pos = 0;
      for (const t of patch.trackIds) if (ins.run(id, pos, t).changes > 0) pos++; // unknown track ids are skipped
    }
  })();
  return getPlaylist(id);
}
export function deletePlaylist(id: number): boolean {
  return db.query("DELETE FROM playlists WHERE id = ?").run(id).changes > 0;
}
