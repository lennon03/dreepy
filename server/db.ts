import { Database } from "bun:sqlite";
import { join } from "node:path";
import { DATA_DIR } from "./config";

export const db = new Database(join(DATA_DIR, "library.sqlite"), { create: true });
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS folders (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  path TEXT NOT NULL UNIQUE,
  mtime INTEGER NOT NULL,
  size INTEGER NOT NULL,
  title TEXT NOT NULL, artist TEXT NOT NULL, album_artist TEXT NOT NULL, album TEXT NOT NULL,
  track_no INTEGER, disc_no INTEGER, year INTEGER, genre TEXT,
  duration REAL NOT NULL,
  track_gain REAL, album_gain REAL,
  has_art INTEGER NOT NULL DEFAULT 0,
  format TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tracks_folder ON tracks(folder_id);
CREATE TABLE IF NOT EXISTS playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS playlist_tracks (
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  PRIMARY KEY (playlist_id, pos)
);
CREATE TABLE IF NOT EXISTS curves (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL);
`);

// Added later: the peak (to spot capped gain) and the loudness the app measured.
const columns = () => (db.query("PRAGMA table_info(tracks)").all() as { name: string }[]).map((c) => c.name);
if (!columns().includes("track_peak")) {
  db.exec("ALTER TABLE tracks ADD COLUMN track_peak REAL; ALTER TABLE tracks ADD COLUMN loudness REAL; UPDATE tracks SET mtime = 0;"); // re-read every file once
}
// Added later: the loudness lab's scan-ahead profile of a song (JSON of shared/types LoudnessProfile; NULL = none yet). A re-read file clears it.
if (!columns().includes("profile")) db.exec("ALTER TABLE tracks ADD COLUMN profile TEXT");
// Added later: 1 = the gain was measured by the app (not read from a tag). A re-read file starts at 0 again.
if (!columns().includes("measured")) db.exec("ALTER TABLE tracks ADD COLUMN measured INTEGER NOT NULL DEFAULT 0");
// Added later: 1 = the file is E-AC-3 (decoded by OpenJOC); spatial_render = how its measured gain was rendered ("binaural-ku100", "binaural-kemar" or "stereo").
if (!columns().includes("spatial")) db.exec("ALTER TABLE tracks ADD COLUMN spatial INTEGER NOT NULL DEFAULT 0; ALTER TABLE tracks ADD COLUMN spatial_render TEXT; UPDATE tracks SET mtime = 0 WHERE track_gain IS NULL AND format IN ('m4a','webm');"); // songs with no gain in containers that may hold E-AC-3 are read again once
