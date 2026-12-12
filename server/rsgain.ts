// Uses the user's rsgain to measure songs that have no gain (nothing is written to them),
// and, only when asked, to write ReplayGain tags into them. Each file is tagged as a copy, checked, and only then swapped in.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { parseFile } from "music-metadata";
import type { ReplayGainStatus } from "../shared/types";
import { bundledRsgain } from "./bundled-rsgain";
import { DATA_DIR } from "./config";
import { getSettings } from "./settings";
import { gainOf, gainTag, reindexTrack, resolveTrackFile, storeMeasured, unmeasuredTrackIds, untaggedTrackIds } from "./library";
import { parseRsgainTable } from "./rsgain-table";

const ARGS = ["custom", "-s", "i", "-l", "-18", "-c", "p", "-t", "-m", "0", "-q", "-O"];
// Only measure: "-s s" writes nothing. No clipping protection, the app has its own clip cut.
const MEASURE_ARGS = ["custom", "-s", "s", "-l", "-18", "-c", "n", "-t", "-q", "-O"];

/** The bundled one, else on PATH, next to the app or in Program Files. Never a path sent by the page. */
function findRsgain(): string | null {
  const exe = process.platform === "win32" ? "rsgain.exe" : "rsgain";
  const places = [join(dirname(process.execPath), exe), process.env.ProgramFiles ? join(process.env.ProgramFiles, "rsgain", exe) : ""];
  return process.env.SEV_RSGAIN || bundledRsgain() || Bun.which("rsgain") || places.find((p) => p && existsSync(p)) || null;
}

let playingId: number | null = null; // the last song the player asked for; automatic tagging leaves it alone
export const notePlaying = (id: number): void => { playingId = id; };
const tagFailed = new Set<number>(); // failed this session: automatic tagging does not try them again

let status = { running: false, done: 0, total: 0, failed: [] as string[] };
let cancel = false;

export function replayGainStatus(): ReplayGainStatus {
  return { ...status, available: findRsgain() !== null, untagged: untaggedTrackIds().length };
}
export function cancelTagging(): void { cancel = true; }

/** Runs rsgain on one file in `work` and returns the first row of its table (null if there is none). */
async function runRsgain(rsgain: string, args: string[], file: string, work: string): Promise<ReturnType<typeof parseRsgainTable>> {
  const table = join(work, "replaygain.csv");
  rmSync(table, { force: true });
  const proc = Bun.spawn([rsgain, ...args, file], { cwd: work, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true, timeout: 300_000 }); // a stuck run must not hold up playback for good
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  if ((await proc.exited) !== 0) throw new Error(err.trim().split("\n").pop() || "rsgain failed");
  return parseRsgainTable(out || (existsSync(table) ? readFileSync(table, "utf8") : ""));
}

async function tagOne(rsgain: string, id: number, work: string): Promise<void> {
  const track = resolveTrackFile(id);
  if (!track) return;
  const before = await parseFile(track.path, { duration: true });
  if (gainTag(before) !== null) { await reindexTrack(id, null); return; } // tagged since the last scan: leave it
  const original = statSync(track.path);
  const copy = join(work, "song" + extname(track.path));
  const staged = track.path + ".sevtmp"; // not an audio extension, so a scan ignores it
  try {
    copyFileSync(track.path, copy);
    const row = await runRsgain(rsgain, ARGS, copy, work);

    const after = await parseFile(copy, { duration: true });
    if (gainTag(after) === null) throw new Error("no gain tag was written");
    const kept = (m: typeof before) => JSON.stringify([m.common.title, m.common.artist, m.common.album, m.common.trackNumber, m.common.picture?.length ?? 0]);
    if (kept(after) !== kept(before)) throw new Error("other tags changed");
    if (Math.abs((after.format.duration ?? 0) - (before.format.duration ?? 0)) > 0.5) throw new Error("the length changed");
    const now = statSync(track.path);
    if (now.mtimeMs !== original.mtimeMs || now.size !== original.size) throw new Error("the file changed while it was being tagged");

    copyFileSync(copy, staged);
    renameSync(staged, track.path);
    await reindexTrack(id, row?.loudness ?? null);
  } finally {
    rmSync(copy, { force: true });
    rmSync(staged, { force: true });
  }
}

/** Tags by itself when the setting is on (after a measuring pass, or when it was just switched on). */
export function autoTag(): void {
  if (!getSettings().writeTags) return;
  try { startTagging(null, true); } catch {}
}

/** Starts tagging in the background. `skipId` is the song that is loaded in the player. */
export function startTagging(skipId: number | null, auto = false): ReplayGainStatus {
  const rsgain = findRsgain();
  if (!rsgain) throw new Error("rsgain was not found; put it on your PATH or next to the app");
  if (status.running) { cancel = false; return replayGainStatus(); } // also when switched off and on again quickly
  const ids = untaggedTrackIds().filter((id) => id !== skipId && !(auto && tagFailed.has(id)));
  const work = join(DATA_DIR, "tag-tmp");
  mkdirSync(work, { recursive: true });
  status = { running: true, done: 0, total: ids.length, failed: [] };
  cancel = false;
  void (async () => {
    for (const id of ids) {
      if (cancel) break;
      if (id === playingId || id === skipId) { status.done++; continue; } // never swap the file being played; a later pass gets it
      try { await tagOne(rsgain, id, work); }
      catch (e) {
        tagFailed.add(id);
        const name = resolveTrackFile(id)?.path ?? `track ${id}`;
        status.failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
      status.done++;
    }
    status.running = false;
  })();
  return replayGainStatus();
}

// ---------- measuring songs without a gain ----------
export const rsgainAvailable = (): boolean => findRsgain() !== null;
export interface Measured { trackGainDb: number | null; loudnessLufs: number | null }
const inflight = new Map<number, Promise<Measured>>(); // one run per song, shared by every caller
const failedIds = new Set<number>(); // not tried again by the background pass this session

async function measureNow(id: number): Promise<Measured> {
  const rsgain = findRsgain();
  if (!rsgain) throw new Error("rsgain was not found; put it on your PATH or next to the app");
  const track = resolveTrackFile(id);
  if (!track) throw new Error("song not found");
  const root = join(DATA_DIR, "measure-tmp");
  mkdirSync(root, { recursive: true });
  const work = mkdtempSync(join(root, "m-")); // own folder, so runs side by side do not share a table
  try {
    const row = await runRsgain(rsgain, MEASURE_ARGS, track.path, work);
    if (!row) throw new Error("the loudness could not be measured");
    const r2 = (x: number) => Math.round(x * 100) / 100;
    storeMeasured(id, r2(row.gain), r2(row.loudness)); // does nothing if the file got a gain meanwhile
    return gainOf(id) ?? { trackGainDb: r2(row.gain), loudnessLufs: r2(row.loudness) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The gain of a song, measured first if it has none. Songs that already have one return at once. */
export function measureTrack(id: number): Promise<Measured> {
  const known = gainOf(id);
  if (known && known.trackGainDb !== null) return Promise.resolve(known);
  let p = inflight.get(id);
  if (!p) {
    p = measureNow(id).catch((e) => { failedIds.add(id); throw e; }).finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

// One background pass at a time, one song at a time. A new scan (or a newer pass) stops the old one.
let pass = 0;
/** Call with true when a scan starts and false when it ends: a finished scan starts a pass over every song without a gain. */
export function scanChanged(scanning: boolean): void {
  const mine = ++pass;
  if (scanning || !rsgainAvailable()) return;
  void (async () => {
    for (const id of unmeasuredTrackIds()) {
      while (status.running && mine === pass) await Bun.sleep(1000); // wait while tagging
      if (mine !== pass) return;
      if (failedIds.has(id)) continue;
      try { await measureTrack(id); } catch {} // already noted as failed
    }
    if (mine === pass) autoTag();
  })().catch(() => {});
}
