// Measures the loudness of songs that have no gain (nothing is ever written to a music file).
// Decoding runs in a short child process (`--measure`, see decode-measure.ts): a whole song takes hundreds of MB,
// and a decoder can hang on a bad file, so the child is killed after a time limit.
import { extname } from "node:path";
import type { ReplayGainStatus } from "../shared/types";
import { db } from "./db";
import { embedded } from "./embedded.gen";
import { gainOf, getScanStatus, resolveTrackFile, storeMeasured, unmeasuredTrackIds } from "./library";

export interface Measured { trackGainDb: number | null; loudnessLufs: number | null }

const children = new Set<{ kill(): void }>();
process.on("exit", () => { for (const c of children) try { c.kill(); } catch {} }); // never leave a decoder running

/** Time allowed for one file. A long Opus-in-WebM file makes its decoder hang for ever, so .webm gets less. */
const limitMs = (path: string, durationSec: number) => (extname(path).toLowerCase() === ".webm" ? 20_000 : 60_000 + durationSec * 100);

async function measureFile(path: string, limit: number): Promise<{ gain: number; lufs: number }> {
  const self = embedded ? [process.execPath] : [process.execPath, Bun.main];
  const proc = Bun.spawn([...self, "--measure", path], { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
  children.add(proc);
  let late = false;
  const timer = setTimeout(() => { late = true; proc.kill(); }, limit);
  try {
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const code = await proc.exited;
    if (late) throw new Error("took too long to measure");
    if (code !== 0) throw new Error(err.trim().split("\n").pop() || "could not be measured");
    const r = JSON.parse(out.trim().split("\n").pop() ?? "") as { gain?: unknown; lufs?: unknown };
    if (typeof r.gain !== "number" || typeof r.lufs !== "number" || !Number.isFinite(r.gain) || !Number.isFinite(r.lufs)) throw new Error("could not be measured");
    return { gain: r.gain, lufs: r.lufs };
  } finally {
    clearTimeout(timer);
    children.delete(proc);
  }
}

const inflight = new Map<number, Promise<Measured>>(); // one run per song, shared by every caller

async function measureNow(id: number): Promise<Measured> {
  const track = resolveTrackFile(id);
  if (!track) throw new Error("song not found");
  const dur = db.query("SELECT duration FROM tracks WHERE id = ?").get(id) as { duration: number } | null;
  const r = await measureFile(track.path, limitMs(track.path, dur?.duration ?? 0));
  const r2 = (x: number) => Math.round(x * 100) / 100;
  storeMeasured(id, r2(r.gain), r2(r.lufs)); // does nothing if the file got a gain meanwhile
  return gainOf(id) ?? { trackGainDb: r2(r.gain), loudnessLufs: r2(r.lufs) };
}

/** The gain of a song, measured first if it has none. Songs that already have one return at once. */
export function measureTrack(id: number): Promise<Measured> {
  const known = gainOf(id);
  if (known && known.trackGainDb !== null) return Promise.resolve(known);
  let p = inflight.get(id);
  if (!p) {
    p = measureNow(id).finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

// ---------- "Measure all songs" ----------
let status = { running: false, done: 0, total: 0, failed: [] as string[] };
let cancel = false;

export function replayGainStatus(): ReplayGainStatus {
  return { ...status, missing: unmeasuredTrackIds().length };
}
export function cancelMeasuring(): void { cancel = true; }

/** Measures every song without a gain, one at a time, in the background. */
export function startMeasuring(): ReplayGainStatus {
  if (status.running) return replayGainStatus();
  if (getScanStatus().running) throw new Error("a library scan is running");
  const ids = unmeasuredTrackIds();
  status = { running: true, done: 0, total: ids.length, failed: [] };
  cancel = false;
  void (async () => {
    for (const id of ids) {
      if (cancel) break;
      try { await measureTrack(id); }
      catch (e) { status.failed.push(`${resolveTrackFile(id)?.path ?? `track ${id}`}: ${e instanceof Error ? e.message : String(e)}`); }
      status.done++;
    }
    status.running = false;
  })();
  return replayGainStatus();
}
