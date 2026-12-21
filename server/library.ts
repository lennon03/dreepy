import { readdir, stat } from "node:fs/promises";
import { realpathSync, statSync, existsSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { parseFile } from "music-metadata";
import { isGainCapped } from "../shared/math";
import { AUDIO_EXTENSIONS, COVER_EXTS, COVER_NAMES, RAW_EAC3_EXTENSIONS, eac3Metadata, tagsOf } from "../shared/tags";
import { PROFILE_VERSION } from "../shared/loudness";
import type { Folder, LoudnessProfile, ScanStatus, Track } from "../shared/types";
import { db } from "./db";

export const MIME: Record<string, string> = {
  flac: "audio/flac", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
  opus: "audio/ogg; codecs=opus", wav: "audio/wav", webm: "audio/webm", ec3: "audio/eac3", eac3: "audio/eac3",
};

let status: ScanStatus = { running: false, done: 0, total: 0, error: null };
let listener: (s: ScanStatus) => void = () => {};
export function onScanStatus(fn: (s: ScanStatus) => void) { listener = fn; }
export function getScanStatus(): ScanStatus { return status; }
function setStatus(s: Partial<ScanStatus>) {
  status = { ...status, ...s };
  listener(status);
}

// ---------- queries ----------
interface TrackRow {
  id: number; title: string; artist: string; album_artist: string; album: string;
  track_no: number | null; disc_no: number | null; year: number | null; genre: string | null;
  duration: number; track_gain: number | null; album_gain: number | null; has_art: number; format: string; added_at: number;
  track_peak: number | null; loudness: number | null; measured: number; spatial: number; spatial_render: Track["spatialRender"] | null;
}
const COLS = "id, title, artist, album_artist, album, track_no, disc_no, year, genre, duration, track_gain, album_gain, has_art, format, added_at, track_peak, loudness, measured, spatial, spatial_render";
const toTrack = (r: TrackRow): Track => ({
  id: r.id, title: r.title, artist: r.artist, albumArtist: r.album_artist, album: r.album,
  trackNo: r.track_no, discNo: r.disc_no, year: r.year, genre: r.genre, durationSec: r.duration,
  trackGainDb: r.track_gain, albumGainDb: r.album_gain, hasArt: r.has_art === 1, format: r.format, addedAt: r.added_at, loudnessLufs: r.loudness, capped: r.measured === 0 && isGainCapped(r.track_gain, r.track_peak),
  ...(r.spatial ? { spatial: true, ...(r.spatial_render ? { spatialRender: r.spatial_render } : {}) } : {}),
});
export const listTracks = (): Track[] => (db.query(`SELECT ${COLS} FROM tracks ORDER BY id`).all() as TrackRow[]).map(toTrack);
export const listFolders = (): Folder[] => db.query("SELECT id, path FROM folders ORDER BY id").all() as Folder[];

export function addFolder(path: string): Folder {
  const p = resolve(path);
  let st;
  try { st = statSync(p); } catch { throw new Error("folder not found"); }
  if (!st.isDirectory()) throw new Error("not a folder");
  const real = realpathSync.native(p);
  const existing = db.query("SELECT id, path FROM folders WHERE lower(path) = lower(?)").get(real) as Folder | null;
  const folder = existing ?? (db.query("INSERT INTO folders (path) VALUES (?) RETURNING id, path").get(real) as Folder);
  void startScan();
  return folder;
}

export function removeFolder(id: number): boolean {
  const r = db.query("DELETE FROM folders WHERE id = ?").run(id); // tracks cascade; files are never touched
  return r.changes > 0;
}

// ---------- audio / art path safety ----------
const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
function insideFolder(real: string): boolean {
  for (const f of listFolders()) {
    let root: string;
    try { root = realpathSync.native(f.path); } catch { continue; }
    const r = norm(root.endsWith(sep) ? root : root + sep);
    if (norm(real).startsWith(r)) return true;
  }
  return false;
}
/** The real path of the track's file, only if it still lies inside an added folder. */
export function resolveTrackFile(id: number): { path: string; format: string } | null {
  const row = db.query("SELECT path, format FROM tracks WHERE id = ?").get(id) as { path: string; format: string } | null;
  if (!row) return null;
  let real: string;
  try { real = realpathSync.native(row.path); } catch { return null; }
  if (!insideFolder(real)) return null;
  return { path: real, format: row.format };
}

function folderCover(dir: string): string | null {
  for (const n of COVER_NAMES) for (const e of COVER_EXTS) {
    const p = join(dir, `${n}.${e}`);
    if (existsSync(p)) return p;
  }
  return null;
}

export async function getArt(id: number): Promise<{ bytes: Uint8Array | null; file: string | null; type: string } | null> {
  const t = resolveTrackFile(id);
  if (!t) return null;
  try {
    const md = await parseFile(t.path, { skipPostHeaders: true });
    const pic = md.common.picture?.[0];
    if (pic) return { bytes: pic.data, file: null, type: pic.format || "image/jpeg" };
  } catch {}
  const cover = folderCover(dirname(t.path));
  if (!cover || !insideFolder(realpathSync.native(cover))) return null;
  const ext = extname(cover).slice(1).toLowerCase();
  return { bytes: null, file: cover, type: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg" };
}

// ---------- scanning ----------
interface Found { path: string; mtime: number; size: number }

async function walk(root: string, out: Found[], failedDirs: string[]): Promise<void> {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { failedDirs.push(root); return; }
  for (const e of entries) {
    const p = join(root, e.name);
    if (e.isDirectory()) await walk(p, out, failedDirs);
    else if (e.isFile() && AUDIO_EXTENSIONS.has(extname(e.name).slice(1).toLowerCase())) {
      try {
        const s = await stat(p);
        out.push({ path: p, mtime: Math.floor(s.mtimeMs), size: s.size });
      } catch {}
    }
  }
}

const UPSERT = `INSERT INTO tracks (folder_id, path, mtime, size, title, artist, album_artist, album, track_no, disc_no, year, genre, duration, track_gain, album_gain, has_art, format, added_at, track_peak, spatial)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(path) DO UPDATE SET folder_id=excluded.folder_id, mtime=excluded.mtime, size=excluded.size, title=excluded.title, artist=excluded.artist,
 album_artist=excluded.album_artist, album=excluded.album, track_no=excluded.track_no, disc_no=excluded.disc_no, year=excluded.year, genre=excluded.genre,
 duration=excluded.duration, track_gain=excluded.track_gain, album_gain=excluded.album_gain, has_art=excluded.has_art, format=excluded.format, track_peak=excluded.track_peak, spatial=excluded.spatial, loudness=NULL, measured=0, spatial_render=NULL, profile=NULL`;

async function indexFile(folderId: number, f: Found, coverDirs: Map<string, boolean>): Promise<void> {
  const ext = extname(f.path).slice(1).toLowerCase();
  const md = RAW_EAC3_EXTENSIONS.has(ext) ? eac3Metadata(new Uint8Array(await Bun.file(f.path).arrayBuffer())) : await parseFile(f.path, { duration: true });
  const t = tagsOf(md, basename(f.path, extname(f.path)), ext);
  const dir = dirname(f.path);
  let dirCover = coverDirs.get(dir);
  if (dirCover === undefined) { dirCover = folderCover(dir) !== null; coverDirs.set(dir, dirCover); }
  const hasArt = t.hasPicture || dirCover;
  db.query(UPSERT).run(
    folderId, f.path, f.mtime, f.size,
    t.title, t.artist, t.albumArtist, t.album, t.trackNo, t.discNo, t.year, t.genre,
    t.durationSec, t.trackGainDb, t.albumGainDb, hasArt ? 1 : 0, ext, Date.now(), t.trackPeak, t.spatial ? 1 : 0,
  );
}

/** Songs with no gain at all, which the app measures itself. */
export const unmeasuredTrackIds = (): number[] =>
  (db.query("SELECT id FROM tracks WHERE track_gain IS NULL ORDER BY id").all() as { id: number }[]).map((r) => r.id);

/** The gain and loudness of a song; null gain = none yet. undefined = unknown song. */
export function gainOf(id: number): { trackGainDb: number | null; loudnessLufs: number | null } | undefined {
  const r = db.query("SELECT track_gain, loudness FROM tracks WHERE id = ?").get(id) as { track_gain: number | null; loudness: number | null } | null;
  return r ? { trackGainDb: r.track_gain, loudnessLufs: r.loudness } : undefined;
}

/** Whether a song is spatial (E-AC-3, played as a rendered WAV), and how its gain was rendered. */
export function spatialOf(id: number): { spatial: boolean; render: NonNullable<Track["spatialRender"]> | null } {
  const r = db.query("SELECT spatial, spatial_render FROM tracks WHERE id = ?").get(id) as { spatial: number; spatial_render: Track["spatialRender"] | null } | null;
  return { spatial: r?.spatial === 1, render: r?.spatial_render ?? null };
}

/** Keeps a measured gain, only while the song still has none (a re-read file may have one now). `render`: how a spatial song was rendered. */
export const storeMeasured = (id: number, gain: number, loudness: number, render: Track["spatialRender"] | null = null): void => {
  db.query("UPDATE tracks SET track_gain = ?, loudness = ?, measured = 1, spatial_render = ? WHERE id = ? AND track_gain IS NULL").run(gain, loudness, render, id);
};

/** The cached loudness profile of a song, only if it is of the current analysis version. */
export function profileOf(id: number): LoudnessProfile | null {
  const r = db.query("SELECT profile FROM tracks WHERE id = ?").get(id) as { profile: string | null } | null;
  if (!r?.profile) return null;
  try { const p = JSON.parse(r.profile) as LoudnessProfile; return p.v === PROFILE_VERSION ? p : null; } catch { return null; }
}
export const storeProfile = (id: number, p: LoudnessProfile): void => { db.query("UPDATE tracks SET profile = ? WHERE id = ?").run(JSON.stringify(p), id); };

let scanning: Promise<void> | null = null;
let rescanRequested = false;

/** Background scan of every folder. If one is already running it will run once more afterwards. */
export function startScan(): Promise<void> {
  if (scanning) { rescanRequested = true; return scanning; }
  scanning = (async () => {
    do {
      rescanRequested = false;
      await runScan();
    } while (rescanRequested);
  })().finally(() => { scanning = null; });
  return scanning;
}

async function runScan(): Promise<void> {
  setStatus({ running: true, done: 0, total: 0, error: null });
  let lastEmit = 0;
  let firstError: string | null = null;
  try {
    const folders = listFolders();
    const plans: { folder: Folder; files: Found[]; failed: string[]; rootOk: boolean }[] = [];
    for (const folder of folders) {
      const files: Found[] = [];
      const failed: string[] = [];
      let rootOk = true;
      try { if (!(await stat(folder.path)).isDirectory()) rootOk = false; } catch { rootOk = false; }
      if (rootOk) await walk(folder.path, files, failed);
      if (failed.includes(folder.path)) rootOk = false;
      if (!rootOk && !firstError) firstError = `Folder not reachable: ${folder.path}`;
      plans.push({ folder, files, failed, rootOk });
    }
    const total = plans.reduce((n, p) => n + p.files.length, 0);
    setStatus({ total });
    let done = 0;
    for (const plan of plans) {
      if (!plan.rootOk) { done += plan.files.length; continue; } // keep its tracks while the root is unreachable
      const existing = new Map<string, { mtime: number; size: number }>();
      for (const r of db.query("SELECT path, mtime, size FROM tracks WHERE folder_id = ?").all(plan.folder.id) as { path: string; mtime: number; size: number }[]) existing.set(r.path, r);
      const coverDirs = new Map<string, boolean>();
      const seen = new Set<string>();
      for (const f of plan.files) {
        seen.add(f.path);
        const old = existing.get(f.path);
        if (!old || old.mtime !== f.mtime || old.size !== f.size) {
          try { await indexFile(plan.folder.id, f, coverDirs); }
          catch (e) { if (!firstError) firstError = `${basename(f.path)}: ${e instanceof Error ? e.message : String(e)}`; }
        }
        done++;
        const now = Date.now();
        if (now - lastEmit > 250) { lastEmit = now; setStatus({ done }); await Bun.sleep(0); }
      }
      // remove vanished files, except under directories we could not read
      const gone: string[] = [];
      for (const p of existing.keys()) {
        if (seen.has(p)) continue;
        if (plan.failed.some((d) => p.startsWith(d + sep))) continue;
        gone.push(p);
      }
      if (gone.length) db.transaction(() => { for (const p of gone) db.query("DELETE FROM tracks WHERE path = ?").run(p); })();
    }
    setStatus({ done: total });
  } catch (e) {
    firstError = e instanceof Error ? e.message : String(e);
  } finally {
    setStatus({ running: false, error: firstError });
  }
}
