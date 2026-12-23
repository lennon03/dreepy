// Web backend (PWA, no server): the library and playlists in IndexedDB, settings in localStorage, music read from
// files the user picked, loudness measured in the page. Same behaviour as the server routes, kept simple.
import { BUILTIN_CURVES, curveId, parseCurve } from "../../shared/curves";
import { REFERENCE_LUFS } from "../../shared/defaults";
import { PROFILE_VERSION } from "../../shared/loudness";
import { activeLab } from "../../shared/loudness/config";
import type { Solo, SpatialRender } from "../../shared/openjoc";
import { needsSpatialGain } from "../../shared/spatial/config";
import { isGainCapped } from "../../shared/math";
import { tagsOf } from "../../shared/tags";
import { readTags } from "./web/readtags";
import { MIN_THUMB_BYTES, THUMB_SIZES, makeQueue, parseThumbKey, pickSize, thumbKey } from "./web/thumbs";
import { helperGlobal, helperOutput, helperPutVolume, startHelper } from "./helper.svelte";
import type { CurveData, CurveInfo, Folder, LoudnessProfile, Playlist, ReplayGainStatus, ScanStatus, ServerMessage, Settings, Track } from "../../shared/types";
import type { Backend, GainResult } from "./backend";
import { allowed, dirOf, ext, limit, pickDirectory, pickSongs, read, walk, type DirHandle, type FileHandle, type Found } from "./web/files";
import { idb } from "./web/idb";
import { host, type QuickIndex, type ScanReport } from "./host";
import { failureMemory, knownPeakDb, measuredPeakDb } from "./web/measuring";
import { waveOfFile, waveOfProfile } from "./web/wave";
import { measureSong, measureSongFirst } from "./web/measure-client";
import { besideSong, insideSong, LYRIC_EXTS, searchLrclib } from "./web/lyrics";
import { parseLyrics, type Lyrics } from "../../shared/lyrics";
import { spatialMeasurer } from "./web/spatial-client";
import { onSpatialChange, setSpatialMode, targetRender, turns } from "./web/spatial-mode";
import { answerWorker, handOver, spatialUrl } from "./web/spatial-sw";

interface WebFolder extends Folder { handle?: DirHandle; single?: boolean } // single: the songs picked one by one
interface WebTrack extends Track {
  folderId: number; path: string; size: number; mtime: number;
  art: string | null; // key in the art store
  handle?: FileHandle; trackPeak: number | null; measured: boolean; channels?: number;
  unread?: boolean; // the host's quick tags only: the file is read before the song is played or measured
  unreadable?: boolean; // and it could not be: a launch does not try again by itself (a scan or a press of play does)
  coverDue?: boolean; // read on demand, without a picture of its own: the next scan looks for a cover beside it
  webLyrics?: string; // the text lrclib.net gave, kept with the song
  webMiss?: number; // when it had none: asked again after a week
  profile?: LoudnessProfile; // the loudness lab's analysis, kept with the song; a changed file is a new record without it
  wave?: Uint8Array; // the seek bars' levels (web/wave.ts)
  artFile?: FileHandle; // host.coverUrl: the folder's cover file
}
interface WebCurve { id: string; name: string; kind: "iem" | "target"; text: string }

const SETTINGS_KEY = "dreepy:settings";
const SINGLE_NAME = "Single songs";

// ---------- what is loaded ----------
const folders = new Map<number, WebFolder>();
const tracks = new Map<number, WebTrack>();
const playlists = new Map<number, Playlist>();
const art = new Map<string, Blob>();
const artUrls = new Map<string, string>();
/** Object URLs of the thumbnails made or read so far, by thumbKey. */
const thumbUrls = new Map<string, string>();
const thumbQueue = makeQueue<string>(2);
/** Songs that were listed with quick tags: the page may still hold those, so askAccess hands it the record. */
const quickIds = new Set<number>();
/** Files picked during this visit (the <input> fallback): the browser does not keep them across a reload. */
const picked = new Map<number, File>();
/** The song's own lyrics (file or tags), looked up once while the app is open; a scan forgets them. */
const ownLyrics = new Map<number, Lyrics | null>();
const ASK_AGAIN_MS = 7 * 24 * 3600_000;
/** Lyrics files of such a folder, by folder id and path without extension. */
const pickedLyrics = new Map<string, File>();
const stem = (path: string) => path.replace(/\.[^.]+$/, "");

let loading: Promise<void> | null = null;
const load = () => (loading ??= (async () => {
  const [f, t, p, all] = await Promise.all([idb.all<WebFolder>("folders"), idb.all<WebTrack>("tracks"), idb.all<Playlist>("playlists"), idb.keys("art")]);
  // the host draws embedded pictures itself: none of those kept by an older version is read in
  if (host.coverUrl) for (const x of t) if (x.handle && x.art?.startsWith("album:")) x.art = HOSTED;
  const used = new Set(t.map((x) => x.art)), keys = host.coverUrl ? all.filter((k) => used.has(String(k))) : all;
  for (const x of f) { if (x.handle) x.handle = host.reviveHandle(x.handle); folders.set(x.id, x); }
  for (const x of t) { if (x.handle) x.handle = host.reviveHandle(x.handle); tracks.set(x.id, x); if (x.unread) quickIds.add(x.id); }
  for (const x of p) playlists.set(x.id, x);
  await Promise.all(keys.map(async (k) => { const b = await idb.get<Blob>("art", k); if (b) art.set(String(k), b); }));
  finishReading();
})());

/** Songs a scan did not get to read before the app was closed. */
function finishReading() {
  for (const f of folders.values()) {
    if (!f.handle || ![...tracks.values()].some((t) => t.folderId === f.id && ((t.unread && !t.unreadable) || t.coverDue))) continue;
    // nothing is dropped here: only a scan the user asked for does that
    void runScan(async () => { if (await allowed(f.handle!, false)) await scanTree(f, false); });
  }
}

const publicFolder = (f: WebFolder): Folder => ({ id: f.id, path: f.path });
/** The folder a song is in, from the added folder's own name. */
function dirName(t: WebTrack): string {
  const root = folders.get(t.folderId)?.path ?? "", sub = dirOf(t.path).replace(/\/$/, "");
  return sub ? `${root}/${sub}` : root;
}
const publicTrack = (t: WebTrack): Track => ({
  id: t.id, title: t.title, artist: t.artist, albumArtist: t.albumArtist, album: t.album, trackNo: t.trackNo, discNo: t.discNo,
  year: t.year, genre: t.genre, composer: t.composer, dir: dirName(t), plays: t.plays, playedAt: t.playedAt, durationSec: t.durationSec, trackGainDb: t.trackGainDb, albumGainDb: t.albumGainDb, hasArt: t.art !== null,
  format: t.format, addedAt: t.addedAt, peakDb: knownPeakDb(t), loudnessLufs: t.loudnessLufs ?? null, capped: !t.measured && isGainCapped(t.trackGainDb, t.trackPeak),
  ...(t.spatial ? { spatial: true, ...(t.spatialRender ? { spatialRender: t.spatialRender } : {}) } : {}),
});

// ---------- pushed messages ----------
let push: (m: ServerMessage) => void = () => {};
let scanStatus: ScanStatus = { running: false, done: 0, total: 0, error: null };
function setScan(s: Partial<ScanStatus>) { scanStatus = { ...scanStatus, ...s }; push({ type: "scan", status: scanStatus }); }

// ---------- scanning ----------
/** How many files a scan reads at once: as the web reader takes them, and as the host's (which queues them itself). */
const AHEAD = 4, HOST_AHEAD = 32;
const webSlot = limit(AHEAD);
type Read = { file: File; md: Awaited<ReturnType<typeof readTags>> | null; by?: "native" | "web" }; // md null: unchanged
/** The art key of a cover the host makes (host.coverUrl). */
const HOSTED = "host";
const hosted = (t: WebTrack) => !!host.coverUrl && !!t.handle && t.art === HOSTED;

const same = (t: WebTrack, file: File) => !t.unread && t.size === file.size && t.mtime === file.lastModified;

/** The reading half of a scan, which runs beside others: nothing is stored here. */
async function readSong(f: Found, was: WebTrack | undefined, ask = false): Promise<Read> {
  // a record from before E-AC-3 support (no `spatial`) of a song without a gain is read again once
  const stale = was && was.spatial === undefined && was.trackGainDb === null && (was.format === "m4a" || was.format === "webm");
  // the app reads a record from before composers again on a scan that was asked for (its gain and measures stay)
  const old = ask && !!host.readTags && !!was && !was.unread && was.composer === undefined;
  const { size = 0, mtime = 0 } = (f.handle ?? {}) as { size?: number; mtime?: number };
  if (host.readTags && f.handle && size > 0) {
    const file = { size, lastModified: mtime } as File; // only these are kept of it
    if (was && !stale && !old && same(was, file)) return { file, md: null };
    const md = await host.readTags(f.handle, ext(f.path)).catch(() => null);
    if (md) return { file, md, by: "native" };
  }
  const got = async (): Promise<Read> => {
    const file = await (f.handle?.peek?.() ?? read(f));
    if (was && !stale && !old && same(was, file)) return { file, md: null };
    return { file, md: await readTags(file, ext(f.path)), by: "web" };
  };
  return host.readTags ? webSlot(got) : got(); // a scan of many at once reads few of them the slow way side by side
}

/** Stores what was read. `covers` null: the folder's cover files are not known (a song read on demand). */
async function keepSong(folder: WebFolder, f: Found, { file, md }: Read, was: WebTrack | undefined, covers: Map<string, Found> | null): Promise<void> {
  const now = was && (tracks.get(was.id) ?? was); // it may have been read or measured while this file was
  let t: WebTrack;
  if (now && (!md || same(now, file))) {
    t = { ...now, handle: f.handle };
    if (md) t.composer = md.common.composers?.[0] ?? null;
    const found = host.coverUrl && f.handle && covers ? covers.get(dirOf(f.path))?.handle : undefined;
    if (found) Object.assign(t, { artFile: found, art: HOSTED, hasArt: true, coverDue: undefined });
    if (t.coverDue && covers) { t.art = await storeArt(folder, f.path, t.albumArtist, t.album, undefined, covers); t.hasArt = t.art !== null; delete t.coverDue; }
  } else {
    const tags = tagsOf(md!, f.path.slice(f.path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, ""), ext(f.path));
    const pic = md!.common.picture?.[0];
    const byHost = !!host.coverUrl && !!f.handle;
    const artFile = byHost ? (covers ? covers.get(dirOf(f.path))?.handle : now?.artFile) : undefined;
    const key = byHost ? (pic || artFile ? HOSTED : null) : await storeArt(folder, f.path, tags.albumArtist, tags.album, pic, covers ?? new Map());
    const rec = {
      folderId: folder.id, path: f.path, size: file.size, mtime: file.lastModified, title: tags.title, artist: tags.artist,
      albumArtist: tags.albumArtist, album: tags.album, trackNo: tags.trackNo, discNo: tags.discNo, year: tags.year, genre: tags.genre, composer: tags.composer,
      ...(now?.plays ? { plays: now.plays, playedAt: now.playedAt } : {}),
      durationSec: tags.durationSec, spatial: tags.spatial, trackGainDb: tags.trackGainDb, albumGainDb: tags.albumGainDb, trackPeak: tags.trackPeak, channels: tags.channels,
      hasArt: key !== null, art: key, format: ext(f.path), addedAt: now?.addedAt ?? Date.now(), loudnessLufs: null, measured: false, handle: f.handle,
      ...(!covers && !pic && !key ? { coverDue: true } : {}), ...(artFile ? { artFile } : {}),
    };
    t = (now ? { ...rec, id: now.id } : rec) as WebTrack; // a new record gets its id from the store
    if (now) for (const k of [`${now.id}`, `${now.id}:${targetRender()}`]) unmeasurable.delete(k); // a changed file is tried again
  }
  if (!f.handle) delete t.handle;
  t.id = Number(await idb.put("tracks", t));
  tracks.set(t.id, t);
  if (f.file) picked.set(t.id, f.file);
}

const reading = new Map<number, Promise<void>>();
/** A song listed with quick tags has its file read before it is played or measured: a ReplayGain tag or Atmos is only in there. */
function ensureRead(id: number): Promise<void> {
  const t = tracks.get(id), folder = t && folders.get(t.folderId);
  if (!t?.unread || !folder) return Promise.resolve();
  let p = reading.get(id);
  if (!p) {
    const f = { path: t.path, handle: t.handle };
    p = readSong(f, t).then((got) => (tracks.get(id)?.unread ? keepSong(folder, f, got, t, null) : undefined)).finally(() => reading.delete(id));
    reading.set(id, p);
  }
  return p;
}

/** The pushed status has no "more songs": the page reads the library again when a scan stops. */
const showSoFar = () => { setScan({ running: false }); setScan({ running: true }); };

const stemName = (path: string) => stem(path.slice(path.lastIndexOf("/") + 1));

/**
 * Lists new songs at once, before any file is read: by their names, then with what the host's index knows of them. The scan then
 * reads them like any other.
 */
async function addQuick(folder: WebFolder, found: Found[], covers: Map<string, Found>, old: Map<string, WebTrack>, ask: boolean, report: ScanReport): Promise<boolean> {
  const fresh = found.filter((f) => f.handle && !old.has(f.path));
  if (!folder.handle || !host.quickTags || !fresh.length) return false;
  const since = performance.now();
  const records = fresh.map((f) => ({
    folderId: folder.id, path: f.path, size: 0, mtime: 0, title: stemName(f.path), artist: "Unknown Artist", albumArtist: "Unknown Artist", album: "Unknown Album",
    trackNo: null, discNo: null, year: null, genre: null, durationSec: 0, trackGainDb: null, albumGainDb: null, trackPeak: null,
    // whether it has a picture is not known yet: the host is asked, and says so
    hasArt: !!host.coverUrl, art: host.coverUrl ? HOSTED : null, artFile: host.coverUrl ? covers.get(dirOf(f.path))?.handle : undefined,
    format: ext(f.path), addedAt: Date.now(), loudnessLufs: null, measured: false, handle: f.handle, unread: true,
  }) as unknown as WebTrack);
  const ids = await idb.addAll("tracks", records);
  for (const [i, t] of records.entries()) { t.id = Number(ids[i]); tracks.set(t.id, t); quickIds.add(t.id); old.set(t.path, t); }
  showSoFar();
  report.ms.rows = performance.now() - since;
  const asked = performance.now();
  const index = await host.quickTags(folder.handle, fresh, ask).catch((): QuickIndex => ({ tags: new Map(), state: "failed", rows: 0 }));
  report.ms.index = performance.now() - asked;
  report.index = { state: index.state, rows: index.rows, matched: index.tags.size };
  const better: WebTrack[] = [];
  for (const t of records) {
    const q = index.tags.get(t.path);
    if (!q || tracks.get(t.id) !== t) continue; // read meanwhile: the file knows better
    const artist = q.artist || q.albumArtist || "Unknown Artist";
    Object.assign(t, {
      title: q.title || t.title, artist, albumArtist: q.albumArtist || artist, album: q.album || t.album, trackNo: q.trackNo ?? null,
      discNo: q.discNo ?? null, year: q.year ?? null, durationSec: q.durationSec ?? 0,
    });
    better.push(t);
  }
  if (better.length) { await idb.putRecords("tracks", better); showSoFar(); }
  return true;
}

/** Reads the tags of new or changed songs. `complete`: the list is the whole folder, so songs not in it are dropped. `ask`: the user is there. */
async function scanFolder(folder: WebFolder, found: Found[], covers: Map<string, Found>, complete: boolean, ask = false, listMs = 0): Promise<void> {
  const since = performance.now();
  const old = new Map([...tracks.values()].filter((t) => t.folderId === folder.id).map((t) => [t.path, t]));
  setScan({ total: scanStatus.total + found.length });
  const report: ScanReport = {
    folder: folder.path, found: found.length, fresh: found.filter((f) => !old.has(f.path)).length, unchanged: 0, native: 0, web: 0, failed: [], index: null,
    ms: { list: listMs, rows: 0, index: 0, read: 0, total: 0 },
  };
  const quick = await addQuick(folder, found, covers, old, ask, report);
  const started = performance.now();
  let shown = started;
  // several files are read at once, and stored one by one in the order of the list
  const pending: { f: Found; was: WebTrack | undefined; got: Promise<Read | { error: unknown }> }[] = [];
  const storeNext = async () => {
    const { f, was, got } = pending.shift()!;
    try {
      const r = await got;
      if ("error" in r) throw r.error;
      await keepSong(folder, f, r, was, covers);
      if (r.by) report[r.by]++; else report.unchanged++;
    } catch (e) {
      if (was) old.set(f.path, was);
      if (was?.unread && tracks.get(was.id) === was) { was.unreadable = true; await idb.put("tracks", was); }
      const said = `${f.path}: ${e instanceof Error ? e.message : String(e)}`;
      report.failed.push(said);
      if (!scanStatus.error) setScan({ error: said });
    }
    setScan({ done: scanStatus.done + 1 });
    if (quick && performance.now() - shown > 2000) { showSoFar(); shown = performance.now(); } // their tags, a batch at a time
  };
  const ahead = host.readTags ? HOST_AHEAD : AHEAD;
  for (const f of found) {
    const was = old.get(f.path);
    old.delete(f.path);
    pending.push({ f, was, got: readSong(f, was, ask).catch((error: unknown) => ({ error })) });
    if (pending.length >= ahead) await storeNext();
  }
  while (pending.length) await storeNext();
  if (complete) for (const t of old.values()) await dropTrack(t.id);
  report.ms.read = performance.now() - started;
  report.ms.total = listMs + performance.now() - since;
  host.scanned?.(report);
}

/** A remembered folder's scan: what is in it, then their tags. */
async function scanTree(folder: WebFolder, complete: boolean, ask = false): Promise<void> {
  const since = performance.now();
  const list = await walk(folder.handle!);
  await scanFolder(folder, list.files, list.covers, complete, ask, performance.now() - since);
}

/** The cover of a song: its own picture (kept once per album), else a cover file in its folder. Returns the art key. */
async function storeArt(folder: WebFolder, path: string, albumArtist: string, album: string, pic: { data: Uint8Array; format: string } | undefined, covers: Map<string, Found>): Promise<string | null> {
  let key: string, blob: () => Promise<Blob>;
  if (pic) { key = `album:${albumArtist}\u0000${album}`; blob = async () => new Blob([pic.data.slice()], { type: pic.format || "image/jpeg" }); }
  else {
    const cover = covers.get(dirOf(path));
    if (!cover) return null;
    key = `dir:${folder.id}:${dirOf(path)}`;
    blob = async () => { const f = await read(cover); return new Blob([await f.arrayBuffer()], { type: f.type || "image/jpeg" }); };
  }
  if (!art.has(key)) { const b = await blob(); art.set(key, b); await idb.put("art", b, key); }
  return key;
}

/** Forgets a cover's object URLs and its thumbnails. */
async function dropThumbs(artKey: string) {
  const own = artUrls.get(artKey);
  if (own) { URL.revokeObjectURL(own); artUrls.delete(artKey); }
  for (const size of THUMB_SIZES) {
    const k = thumbKey(artKey, size), u = thumbUrls.get(k);
    if (u) { URL.revokeObjectURL(u); thumbUrls.delete(k); }
    await idb.del("thumbs", k);
  }
}

/** The thumbnail from the store, else made from the cover (decoded straight to the small size, saved as WebP) and stored. Null: show the cover itself. */
async function makeThumb(artKey: string, blob: Blob, size: number): Promise<string> {
  const k = thumbKey(artKey, size);
  const have = thumbUrls.get(k);
  if (have) return have;
  let out = await idb.get<Blob>("thumbs", k).catch(() => undefined);
  if (!out) {
    const bmp = await createImageBitmap(blob, { resizeWidth: size, resizeQuality: "high" });
    try {
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d")!.drawImage(bmp, 0, 0);
      out = await c.convertToBlob({ type: "image/webp", quality: 0.85 });
      if (out.type !== "image/webp") out = await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }); // no WebP encoder
    } finally { bmp.close(); }
    idb.put("thumbs", out, k).catch(() => {}); // not saved: made again next time
  }
  if (!art.has(artKey)) return ""; // the cover was dropped meanwhile
  const url = URL.createObjectURL(out);
  thumbUrls.set(k, url);
  return url;
}

async function dropTrack(id: number) {
  tracks.delete(id);
  picked.delete(id);
  await idb.del("tracks", id);
}

let scanning: Promise<void> = Promise.resolve();
/** Runs scans one after another, with progress pushed like the server's. */
function runScan(job: () => Promise<void>): Promise<void> {
  scanning = scanning.then(async () => {
    setScan({ running: true, done: 0, total: 0, error: null });
    ownLyrics.clear(); // files may have changed
    try { await job(); } catch (e) { setScan({ error: e instanceof Error ? e.message : String(e) }); }
    // covers no song uses any more
    const used = new Set([...tracks.values()].map((t) => t.art));
    for (const k of [...art.keys()]) if (!used.has(k)) { art.delete(k); await dropThumbs(k); await idb.del("art", k); }
    for (const k of await idb.keys("thumbs")) { const p = parseThumbKey(String(k)); if (!p || !art.has(p.artKey)) await idb.del("thumbs", k); } // none left over
    setScan({ running: false });
  });
  return scanning;
}

/** Reads one remembered folder again (a sync put files into it). No prompt: access to it is there already. */
export async function rescanFolder(id: number): Promise<void> {
  await load();
  const f = folders.get(id);
  if (!f?.handle) return;
  await runScan(() => scanTree(f, true));
}

async function addFolder(f: Omit<WebFolder, "id">): Promise<WebFolder> {
  const folder = { ...f, id: 0 } as WebFolder;
  delete (folder as Partial<WebFolder>).id;
  folder.id = Number(await idb.put("folders", folder));
  folders.set(folder.id, folder);
  return folder;
}

// ---------- reading a song ----------
/** The song is fine, but the browser does not let the page read it now: the player stays on it instead of trying the next one. */
const noAccess = (message: string) => Object.assign(new Error(message), { name: "NoAccess" });
/** The file of a song. Asks for access to its remembered folder when `ask` (needs a click). */
async function fileOf(id: number, ask: boolean): Promise<File> {
  const got = picked.get(id);
  if (got) return got;
  const t = tracks.get(id);
  const folder = t ? folders.get(t.folderId) : undefined;
  if (!t || !folder) throw new Error("song not found");
  if (t.handle && folder.handle) {
    // asking outside a click throws: that is no access too, not a broken song
    if (!(await allowed(folder.handle, ask).catch(() => false))) throw noAccess(host.app ? `Dreepy cannot read "${folder.path}" any more. Add the folder again in Library settings.` : `Dreepy needs access to "${folder.path}" again. Press play once more and allow it.`);
    return t.handle.getFile();
  }
  throw noAccess(host.app ? "Add this song again in Library settings: single songs are forgotten when the app closes." : `Pick "${folder.path}" again in Library settings: this browser forgets picked files when the page reloads.`);
}

/** A song without a gain, or an Atmos song whose gain is not of the render that plays now: it has to be measured (again). */
const needsGain = (t: WebTrack): boolean => (t.spatial ? needsSpatialGain(t, targetRender()) : t.trackGainDb === null);

onSpatialChange(() => spatialMeasurer.keepOnly(targetRender())); // another head model: measures for the old one are of no use

const inflight = new Map<string, Promise<GainResult>>(); // by song, and by render for an Atmos one
const unmeasurable = failureMemory(); // by the same key
const r2 = (x: number) => Math.round(x * 100) / 100;
const hasProfile = (t: WebTrack) => t.profile?.v === PROFILE_VERSION;

const resultOf = (t: WebTrack): GainResult => ({ trackGainDb: t.trackGainDb, loudnessLufs: t.loudnessLufs ?? null, peakDb: knownPeakDb(t), ...(t.spatialRender ? { spatialRender: t.spatialRender } : {}) });

/** Saves what a measure found, on the record as it is now. A gain that is there stays. */
async function keep(id: number, gain: GainResult | null, profile?: LoudnessProfile, wave?: Uint8Array): Promise<void> {
  const now = tracks.get(id);
  if (!now) return;
  const { peakDb = null, ...rest } = gain ?? { trackGainDb: null, loudnessLufs: null };
  if (gain && needsGain(now)) Object.assign(now, { ...rest, ...(peakDb === null ? {} : { peakDb }), measured: true });
  else if (peakDb !== null && now.spatialRender === gain?.spatialRender) now.peakDb = peakDb; // (no render for a song that is not Atmos)
  else if (!profile && !wave) return;
  if (profile) now.profile = profile;
  if (wave) now.wave = wave;
  await idb.put("tracks", now);
}

const peaking = new Map<number, Promise<void>>(); // peaks still being worked out, after their song's gain

/** Measures a song the browser decodes. The loudness comes first; its peak is saved when it follows. */
function decoded(t: WebTrack, file: File, profile: boolean) {
  const { loudness, peakDb } = measureSong(t.id, file, profile, host.app && host.seekLevels()); // (the app's seek bars: no second decode)
  const saved = peakDb.then(async (db) => {
    const now = tracks.get(t.id);
    if (!now || db === null) return;
    now.peakDb = db;
    await idb.put("tracks", now);
  }).catch(() => {}).finally(() => { if (peaking.get(t.id) === saved) peaking.delete(t.id); });
  peaking.set(t.id, saved);
  return loudness;
}
const gainOf = (lufs: number) => ({ trackGainDb: r2(REFERENCE_LUFS - lufs), loudnessLufs: r2(lufs) });

/** A song the browser decodes: its gain, and the lab's profile with it when `profile` is set, from one decode. */
async function measureDecoded(t: WebTrack, file: File, profile: boolean): Promise<GainResult> {
  const got = await decoded(t, file, profile && !hasProfile(t));
  const gain = got.lufs === null ? null : gainOf(got.lufs);
  await keep(t.id, gain, got.profile, got.wave);
  if (!gain) throw new Error("the song is silent");
  return gain;
}

/** An Atmos song (OpenJOC decodes it) is measured in workers, in the render that will play. */
async function measureSpatial(t: WebTrack, file: File): Promise<GainResult> {
  const r = await spatialMeasurer.measure(t.id, file, targetRender(), t.title);
  const gain = { trackGainDb: r2(r.gain), loudnessLufs: r2(r.lufs), peakDb: r.peakDb, spatialRender: r.render };
  await keep(t.id, gain, r.profile);
  return gain;
}

/** `peak`: a song with a gain but no measured peak (measured before peaks were kept, or gain from tags) is measured for it. */
function measureTrack(id: number, peak = false): Promise<GainResult> {
  const t = tracks.get(id);
  if (!t) return Promise.reject(new Error("song not found"));
  if (t.unread) return ensureRead(id).then(() => measureTrack(id, peak));
  if (!needsGain(t) && !(peak && measuredPeakDb(t) === null)) return Promise.resolve(resultOf(t));
  const key = t.spatial ? `${id}:${targetRender()}` : String(id);
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      const file = await fileOf(id, false);
      const got = await unmeasurable.run(key, () => (t.spatial ? measureSpatial(t, file) : measureDecoded(t, file, labOn)));
      const now = tracks.get(id);
      return now && !needsGain(now) ? resultOf(now) : got;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

const profiling = new Map<number, Promise<LoudnessProfile>>();
/** The loudness lab's profile of a song (shared/loudness), analysed when it has none; kept with the song. */
function trackProfile(id: number): Promise<LoudnessProfile> {
  const t = tracks.get(id);
  if (!t) return Promise.reject(new Error("song not found"));
  if (t.unread) return ensureRead(id).then(() => trackProfile(id));
  if (hasProfile(t)) return Promise.resolve(t.profile!);
  let p = profiling.get(id);
  if (!p) {
    p = (async () => {
      await inflight.get(String(id))?.catch(() => {}); // the gain's measure may bring the profile along
      const done = tracks.get(id) ?? t;
      if (hasProfile(done)) return done.profile!;
      const file = await fileOf(id, false);
      if (t.spatial) {
        const { profile } = await spatialMeasurer.measure(id, file, targetRender(), t.title); // (the gain's own measure, when that is on its way)
        await keep(id, null, profile);
        return profile;
      }
      const got = await decoded(done, file, true);
      await keep(id, got.lufs === null ? null : gainOf(got.lufs), got.profile);
      return got.profile!;
    })().finally(() => profiling.delete(id));
    profiling.set(id, p);
  }
  return p;
}

const noWave = new Set<number>();
let waveTurn: Promise<unknown> = Promise.resolve(); // one decode at a time
/** The seek bars' levels, kept with the song. null: they cannot be had (an Atmos song not measured yet, a file too big or unreadable). */
function trackWave(id: number): Promise<Uint8Array | null> {
  if (!host.seekLevels()) return Promise.resolve(null);
  const run = waveTurn.then(async () => {
    await ensureRead(id);
    const t = tracks.get(id);
    if (!t || t.wave) return t?.wave ?? null;
    if (noWave.has(id) || (t.spatial && !t.profile)) return null; // not remembered for Atmos: its measure may still come
    const byHost = !t.spatial && t.handle && host.waveform ? await host.waveform(t.handle, t.durationSec).catch(() => null) : null;
    const wave = byHost ?? (t.spatial ? waveOfProfile(t.profile!) : await waveOfFile(await (t.handle?.peek?.() ?? fileOf(id, false)), t.format, t.durationSec).catch((e) => {
      if ((e as Error)?.name === "NoAccess") throw e;
      return null;
    }));
    if (!wave) { noWave.add(id); return null; }
    const now = tracks.get(id);
    if (now) { now.wave = wave; await idb.put("tracks", now); }
    return wave;
  });
  waveTurn = run.catch(() => {});
  return run.catch(() => null);
}

let measuring = { running: false, done: 0, total: 0, failed: [] as string[] };
let cancel = false;
const rgStatus = (): ReplayGainStatus => ({ ...measuring, failed: [...measuring.failed], missing: [...tracks.values()].filter(needsGain).length });

// ---------- curves ----------
const curveCache = new Map<string, [number, number][]>();
async function builtinPoints(id: string, rel: string) {
  let pts = curveCache.get(id);
  if (!pts) {
    const res = await fetch(`/data/${rel}`);
    if (!res.ok) throw new Error(`could not load curve ${id}`);
    pts = parseCurve(await res.text());
    curveCache.set(id, pts);
  }
  return pts;
}

let audioUrl: string | null = null;
let settingsText: string | null = null; // the stored settings as this window last read or wrote them
/** Settings another window of the app saved are passed on. Not when they are gone or damaged: this window's own are better then. */
function lookAtSettings() {
  try {
    const now = localStorage.getItem(SETTINGS_KEY);
    if (now === null || now === settingsText) return;
    settingsText = now;
    push({ type: "settings", settings: JSON.parse(now) });
  } catch {}
}

// a restarted service worker asks for the file of the song it was rendering
const played = new Map<number, { render: SpatialRender; solo: Solo | null; turn?: boolean }>(); // how each song was last handed over
answerWorker(async (id) => {
  await load();
  const t = tracks.get(id);
  return t?.spatial ? { file: await fileOf(id, false), ...(played.get(id) ?? { render: targetRender(), solo: null }) } : null;
});

/** What the backend reads from the settings: how Atmos songs play, and whether the loudness lab is on. */
let labOn = false; // then a song's profile comes from the same decode as its gain
function noteSettings(s: Partial<Settings> | null) {
  setSpatialMode(s?.spatialMode);
  labOn = !!s && !!activeLab(s as Settings);
}

export const webBackend: Backend = {
  async getSettings() {
    let s: Partial<Settings> | null | undefined = null;
    try {
      settingsText = localStorage.getItem(SETTINGS_KEY);
      s = JSON.parse(settingsText ?? "null");
      if (settingsText !== null && (typeof s !== "object" || s === null || Array.isArray(s))) throw new Error("not settings");
    } catch {
      if (settingsText !== null) { // damaged: moved to a key of its own, or the next save would be the end of it
        try { localStorage.setItem(`${SETTINGS_KEY}.damaged.${Date.now()}`, settingsText); localStorage.removeItem(SETTINGS_KEY); } catch {}
        s = undefined;
      }
    }
    noteSettings(s ?? null);
    return s;
  },
  async putSettings(s) {
    const text = JSON.stringify(s);
    localStorage.setItem(SETTINGS_KEY, text);
    settingsText = text;
    noteSettings(s);
    return s;
  },

  getFolders: async () => { await load(); return [...folders.values()].map(publicFolder); },
  async pickFolder() {
    await load();
    const got = await pickDirectory();
    if (!got) return null;
    let folder: WebFolder | undefined;
    for (const f of folders.values()) {
      if (f.single) continue;
      if (got.handle && f.handle ? await got.handle.isSameEntry(f.handle) : f.path === got.name && !got.handle === !f.handle) { folder = f; break; }
    }
    folder ??= await addFolder({ path: got.name, ...(got.handle ? { handle: got.handle } : {}) });
    const f = folder;
    for (const e of [...LYRIC_EXTS].reverse()) for (const l of got.lyrics ?? []) if (ext(l.path) === e && l.file) pickedLyrics.set(`${f.id}:${stem(l.path)}`, l.file); // .lrc wins
    void runScan(() => (got.handle ? scanTree(f, true, true) : scanFolder(f, got.files ?? [], got.covers, true, true)));
    return publicFolder(f);
  },
  async pickFiles() {
    await load();
    const songs = await pickSongs();
    if (!songs?.length) return null;
    const folder = [...folders.values()].find((f) => f.single) ?? (await addFolder({ path: SINGLE_NAME, single: true }));
    void runScan(() => scanFolder(folder, songs, new Map(), false));
    return publicFolder(folder);
  },
  async removeFolder(id) {
    await load();
    await scanning;
    for (const t of [...tracks.values()]) if (t.folderId === id) await dropTrack(t.id);
    const handle = folders.get(id)?.handle;
    folders.delete(id);
    await idb.del("folders", id);
    if (handle) host.releaseFolder(handle);
    for (const p of playlists.values()) {
      const ids = p.trackIds.filter((x) => tracks.has(x));
      if (ids.length !== p.trackIds.length) { p.trackIds = ids; await idb.put("playlists", p); }
    }
    await runScan(async () => {}); // drops covers no song uses
  },
  async scan() {
    await load();
    const remembered = [...folders.values()].filter((f) => f.handle);
    const ok = await Promise.all(remembered.map((f) => allowed(f.handle!, true))); // asks now, inside the click
    void runScan(async () => {
      for (const [i, f] of remembered.entries()) {
        if (!ok[i]) { setScan({ error: `No access to "${f.path}"` }); continue; }
        await scanTree(f, true, true);
      }
      const forgotten = [...folders.values()].find((f) => !f.handle && [...tracks.values()].some((t) => t.folderId === f.id && !picked.has(t.id)));
      if (forgotten && !scanStatus.error) setScan({ error: host.app ? "Single songs are forgotten when the app closes. Add them again to play them." : `Pick "${forgotten.path}" again to read it: this browser forgets picked files when the page reloads.` });
    });
  },

  replayGain: async () => { await load(); return rgStatus(); },
  async measureAll() {
    await load();
    if (measuring.running) return rgStatus();
    if (scanStatus.running) throw new Error("a library scan is running");
    const ids = [...tracks.values()].filter(needsGain).map((t) => t.id);
    measuring = { running: true, done: 0, total: ids.length, failed: [] };
    cancel = false;
    unmeasurable.clear(); // asked for by hand: what failed before is tried again
    const needed = new Set(ids.map((id) => folders.get(tracks.get(id)!.folderId)?.handle));
    await Promise.all([...needed].map((h) => h && allowed(h, true).catch(() => false))); // asks now, inside the click
    let at = 0;
    const lane = async () => {
      while (!cancel && at < ids.length) {
        const id = ids[at++]!;
        try { await measureTrack(id); }
        catch (e) { measuring.failed.push(`${tracks.get(id)?.path ?? `track ${id}`}: ${e instanceof Error ? e.message : String(e)}`); }
        measuring.done++;
      }
    };
    // two at once; how many of them are really decoded side by side is up to measure-client.ts
    void Promise.all([lane(), lane()]).then(() => { measuring.running = false; });
    return rgStatus();
  },
  async stopMeasuring() { cancel = true; return rgStatus(); },

  getTracks: async () => { await load(); return [...tracks.values()].map(publicTrack); },
  async askAccess(id) {
    await load();
    await fileOf(id, true); // first: it may prompt, inside the click
    await ensureRead(id);
    const t = tracks.get(id);
    return t && quickIds.has(id) ? publicTrack(t) : undefined;
  },
  trackGain: async (id) => { await load(); return measureTrack(id); },
  channels: async (id) => {
    await load();
    const t = tracks.get(id);
    // not saved: knownPeakDb would start to trust the tag's peak of an old record, which changes its level
    if (t?.channels !== undefined) return t.channels;
    const { parseBlob } = await import("music-metadata");
    return (await parseBlob(await fileOf(id, false), { skipCovers: true })).format.numberOfChannels;
  },
  trackPeak: async (id) => {
    await load();
    if (!peaking.has(id)) await measureTrack(id, true);
    await peaking.get(id);
    const t = tracks.get(id);
    return t ? knownPeakDb(t) : null;
  },
  measureFirst: (id) => { measureSongFirst(id); spatialMeasurer.first(id); },
  onMeasuring: (f) => { spatialMeasurer.onProgress = f; },
  loudnessProfile: async (id) => { await load(); return trackProfile(id); },
  waveform: async (id) => { await load(); return trackWave(id); },
  songFile: async (id) => { await load(); return fileOf(id, false); },
  async audioSrc(id, render, solo = null) {
    await load();
    const file = await fileOf(id, true);
    await ensureRead(id);
    const t = tracks.get(id);
    // a peak from the tags is an estimate with a margin: the song that plays is measured in the background
    if (t && !t.spatial && !needsGain(t) && measuredPeakDb(t) === null && knownPeakDb(t) !== null) void measureTrack(id, true).catch(() => {});
    if (t?.spatial) { // an Atmos song is rendered by the service worker, which is given the file first
      const want = render ?? targetRender();
      const turn = await turns(want);
      played.set(id, { render: want, solo, turn });
      await handOver(id, file, want, solo, turn);
      return spatialUrl(id, want, solo, turn);
    }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(file);
    return audioUrl;
  },
  async lyrics(id, web) {
    await load();
    const t = tracks.get(id), folder = t && folders.get(t.folderId);
    if (!t || !folder) return null;
    let local = ownLyrics.get(id);
    if (local === undefined) {
      const open = !folder.handle || (await allowed(folder.handle, false)); // without access yet, nothing is remembered
      const beside = pickedLyrics.get(`${folder.id}:${stem(t.path)}`);
      local = (beside ? parseLyrics(await beside.text(), "file") : null)
        ?? (folder.handle && open ? await besideSong(folder.handle, t.path) : null)
        ?? (await fileOf(id, false).then((f) => insideSong(f, t.path)).catch(() => null)); // no access yet, or tags that cannot be read
      if (open) ownLyrics.set(id, local);
    }
    if (local?.synced || !web) return local;
    if (t.webLyrics === undefined) {
      if (Date.now() - (t.webMiss ?? 0) < ASK_AGAIN_MS) return local;
      let text: string | null;
      try { text = await searchLrclib(t); }
      catch (e) { if (local) return local; throw new Error("Could not reach lrclib.net", { cause: e }); }
      const now = tracks.get(id) ?? t;
      const keep = async () => { if (tracks.has(id)) await idb.put("tracks", now); };
      if (text === null) { now.webMiss = Date.now(); await keep(); return local; }
      now.webLyrics = t.webLyrics = text;
      await keep();
    }
    const found = parseLyrics(t.webLyrics, "web");
    return local && !found?.synced ? local : found;
  },
  async played(id) {
    await load();
    const t = tracks.get(id);
    if (!t) return null;
    t.plays = (t.plays ?? 0) + 1;
    t.playedAt = Date.now();
    await idb.put("tracks", t);
    return { plays: t.plays, playedAt: t.playedAt };
  },
  artUrl(id, size) {
    const t = tracks.get(id);
    if (t && hosted(t)) return host.coverUrl!(t.handle!, t.artFile, pickSize(size, devicePixelRatio));
    const key = tracks.get(id)?.art;
    const blob = key ? art.get(key) : undefined;
    if (!key || !blob) return "";
    let url = artUrls.get(key);
    if (!url) { url = URL.createObjectURL(blob); artUrls.set(key, url); }
    return url;
  },

  artThumb(id, size, retry) {
    const t = tracks.get(id);
    if (t && hosted(t)) return webBackend.artUrl(id, size);
    const key = tracks.get(id)?.art, blob = key ? art.get(key) : undefined;
    if (!key || !blob) return "";
    if (retry || blob.size < MIN_THUMB_BYTES || typeof OffscreenCanvas === "undefined") return webBackend.artUrl(id, size);
    return thumbUrls.get(thumbKey(key, pickSize(size, devicePixelRatio))) ?? "";
  },
  artThumbLoad(id, size) {
    const key = tracks.get(id)?.art, blob = key ? art.get(key) : undefined;
    if (!key || !blob || blob.size < MIN_THUMB_BYTES || typeof OffscreenCanvas === "undefined") return null;
    const want = pickSize(size, devicePixelRatio), k = thumbKey(key, want);
    if (thumbUrls.has(k)) return null;
    // a cover that cannot be decoded here is shown as it is (the img's own error handling takes over)
    const job = thumbQueue.add(k, () => makeThumb(key, blob, want).catch(() => webBackend.artUrl(id, size)));
    return job;
  },

  getPlaylists: async () => { await load(); return [...playlists.values()]; },
  async createPlaylist(name) {
    await load();
    const p = { name, trackIds: [] } as unknown as Playlist;
    p.id = Number(await idb.put("playlists", p));
    playlists.set(p.id, p);
    return p;
  },
  async updatePlaylist(id, patch) {
    await load();
    const p = playlists.get(id);
    if (!p) throw new Error("playlist not found");
    if (patch.name !== undefined) p.name = patch.name;
    if (patch.trackIds) p.trackIds = patch.trackIds.filter((x) => tracks.has(x)); // unknown songs are skipped
    await idb.put("playlists", p);
    return p;
  },
  async deletePlaylist(id) { await load(); playlists.delete(id); await idb.del("playlists", id); },

  async getCurves() {
    const custom = await idb.all<WebCurve>("curves");
    return [...BUILTIN_CURVES.map((b) => ({ id: b.id, name: b.name, kind: b.kind, builtIn: true })), ...custom.map((c) => ({ id: c.id, name: c.name, kind: c.kind, builtIn: false }))];
  },
  async getCurve(id): Promise<CurveData> {
    const b = BUILTIN_CURVES.find((x) => x.id === id);
    if (b) return { id, name: b.name, kind: b.kind, builtIn: true, points: await builtinPoints(id, b.rel) };
    const c = await idb.get<WebCurve>("curves", id);
    if (!c) throw new Error("curve not found");
    return { id, name: c.name, kind: c.kind, builtIn: false, points: parseCurve(c.text) };
  },
  async importCurve(name, kind, text): Promise<CurveInfo> {
    if (parseCurve(text).length < 2) throw new Error("no curve data found: need lines that start with a frequency and a level");
    const taken = new Set((await idb.keys("curves")).map(String));
    const id = curveId(name, (x) => taken.has(x));
    await idb.put("curves", { id, name, kind, text } satisfies WebCurve);
    push({ type: "curves" });
    return { id, name, kind, builtIn: false };
  },

  // Only through the volume helper (web/core/helper.svelte.ts); without it the player volume is set instead (web/eq/util.ts setListeningLevel).
  setSystemVolumeScalar: (scalar) => helperPutVolume({ scalar }),
  setSystemVolume: (db) => helperPutVolume({ db }),
  globalOutput: () => helperOutput(),
  globalGet: () => helperGlobal("GET", "/api/global"),
  globalSet: (patch) => helperGlobal("PUT", "/api/global", patch),
  globalIr: (file) => helperGlobal("PUT", "/api/global/convolution", file),
  globalTable: (table) => helperGlobal("PUT", "/api/global/table", table),

  listen(on) {
    push = on;
    window.addEventListener("storage", (e) => { if (e.key === SETTINGS_KEY) lookAtSettings(); });
    addEventListener("pageshow", lookAtSettings); // a page the browser had put to sleep heard nothing
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") lookAtSettings(); });
    on({ type: "scan", status: scanStatus });
    startHelper(on);
    host.listen(on);
  },
};
