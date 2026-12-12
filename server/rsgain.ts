// Writes ReplayGain tags with the user's rsgain, only into songs that have none.
// Each file is tagged as a copy, checked, and only then swapped in.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { parseFile } from "music-metadata";
import type { ReplayGainStatus } from "../shared/types";
import { bundledRsgain } from "./bundled-rsgain";
import { DATA_DIR } from "./config";
import { gainTag, reindexTrack, resolveTrackFile, untaggedTrackIds } from "./library";
import { parseRsgainTable } from "./rsgain-table";

const ARGS = ["custom", "-s", "i", "-l", "-18", "-c", "p", "-t", "-m", "0", "-q", "-O"];

/** The bundled one, else on PATH, next to the app or in Program Files. Never a path sent by the page. */
function findRsgain(): string | null {
  const exe = process.platform === "win32" ? "rsgain.exe" : "rsgain";
  const places = [join(dirname(process.execPath), exe), process.env.ProgramFiles ? join(process.env.ProgramFiles, "rsgain", exe) : ""];
  return process.env.SEV_RSGAIN || bundledRsgain() || Bun.which("rsgain") || places.find((p) => p && existsSync(p)) || null;
}

let status = { running: false, done: 0, total: 0, failed: [] as string[] };
let cancel = false;

export function replayGainStatus(): ReplayGainStatus {
  return { ...status, available: findRsgain() !== null, untagged: untaggedTrackIds().length };
}
export function cancelTagging(): void { cancel = true; }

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
    const table = join(work, "replaygain.csv");
    rmSync(table, { force: true });
    const proc = Bun.spawn([rsgain, ...ARGS, copy], { cwd: work, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    if ((await proc.exited) !== 0) throw new Error(err.trim().split("\n").pop() || "rsgain failed");

    const after = await parseFile(copy, { duration: true });
    if (gainTag(after) === null) throw new Error("no gain tag was written");
    const kept = (m: typeof before) => JSON.stringify([m.common.title, m.common.artist, m.common.album, m.common.trackNumber, m.common.picture?.length ?? 0]);
    if (kept(after) !== kept(before)) throw new Error("other tags changed");
    if (Math.abs((after.format.duration ?? 0) - (before.format.duration ?? 0)) > 0.5) throw new Error("the length changed");
    const now = statSync(track.path);
    if (now.mtimeMs !== original.mtimeMs || now.size !== original.size) throw new Error("the file changed while it was being tagged");

    copyFileSync(copy, staged);
    renameSync(staged, track.path);
    const row = parseRsgainTable(out || (existsSync(table) ? readFileSync(table, "utf8") : ""));
    await reindexTrack(id, row?.loudness ?? null);
  } finally {
    rmSync(copy, { force: true });
    rmSync(staged, { force: true });
  }
}

/** Starts tagging in the background. `skipId` is the song that is loaded in the player. */
export function startTagging(skipId: number | null): ReplayGainStatus {
  const rsgain = findRsgain();
  if (!rsgain) throw new Error("rsgain was not found; put it on your PATH or next to the app");
  if (status.running) return replayGainStatus();
  const ids = untaggedTrackIds().filter((id) => id !== skipId);
  const work = join(DATA_DIR, "tag-tmp");
  mkdirSync(work, { recursive: true });
  status = { running: true, done: 0, total: ids.length, failed: [] };
  cancel = false;
  void (async () => {
    for (const id of ids) {
      if (cancel) break;
      try { await tagOne(rsgain, id, work); }
      catch (e) {
        const name = resolveTrackFile(id)?.path ?? `track ${id}`;
        status.failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
      status.done++;
    }
    status.running = false;
  })();
  return replayGainStatus();
}
