// Measures the loudness of songs that have no gain (nothing is ever written to a music file).
// Decoding runs in a short child process (`--measure`, see decode-measure.ts): a whole song takes hundreds of MB,
// and a decoder can hang on a bad file, so the child is killed after a time limit.
import { extname } from "node:path";
import { PROFILE_VERSION } from "../shared/loudness";
import type { LoudnessProfile, ReplayGainStatus, Track } from "../shared/types";
import { db } from "./db";
import { embedded } from "./embedded.gen";
import { gainOf, getScanStatus, profileOf, resolveTrackFile, storeMeasured, storeProfile, unmeasuredTrackIds } from "./library";

export interface Measured { trackGainDb: number | null; loudnessLufs: number | null }

const children = new Set<{ kill(): void }>();
process.on("exit", () => { for (const c of children) try { c.kill(); } catch {} }); // never leave a decoder running

/** Time allowed for one file. A long Opus-in-WebM file makes its decoder hang for ever, so .webm gets less. E-AC-3 (OpenJOC, binaural) runs at only 2 to 4 times real time, and may first download its head model. */
const limitMs = (path: string, durationSec: number, spatial = false) =>
  spatial ? 90_000 + durationSec * 1000 : extname(path).toLowerCase() === ".webm" ? 20_000 : 60_000 + durationSec * 100;

async function measureFile(path: string, limit: number, withProfile = false): Promise<{ gain: number; lufs: number; profile?: LoudnessProfile; render?: Track["spatialRender"] }> {
  const self = embedded ? [process.execPath] : [process.execPath, Bun.main];
  const proc = Bun.spawn([...self, "--measure", path, ...(withProfile ? ["--profile"] : [])], { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
  children.add(proc);
  let late = false;
  const timer = setTimeout(() => { late = true; proc.kill(); }, limit);
  try {
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const code = await proc.exited;
    if (late) throw new Error("took too long to measure");
    if (code !== 0) throw new Error(err.trim().split("\n").pop() || "could not be measured");
    const r = JSON.parse(out.trim().split("\n").pop() ?? "") as { gain?: unknown; lufs?: unknown; profile?: LoudnessProfile; render?: Track["spatialRender"] };
    if (typeof r.gain !== "number" || typeof r.lufs !== "number" || !Number.isFinite(r.gain) || !Number.isFinite(r.lufs)) throw new Error("could not be measured");
    if (withProfile && r.profile?.v !== PROFILE_VERSION) throw new Error("could not be analysed");
    return { gain: r.gain, lufs: r.lufs, profile: r.profile, render: r.render === "binaural-ku100" || r.render === "binaural-kemar" || r.render === "stereo" ? r.render : undefined };
  } finally {
    clearTimeout(timer);
    children.delete(proc);
  }
}

const inflight = new Map<number, Promise<Measured>>(); // one run per song, shared by every caller

async function measureNow(id: number): Promise<Measured> {
  const track = resolveTrackFile(id);
  if (!track) throw new Error("song not found");
  const dur = db.query("SELECT duration, spatial FROM tracks WHERE id = ?").get(id) as { duration: number; spatial: number } | null;
  const r = await measureFile(track.path, limitMs(track.path, dur?.duration ?? 0, dur?.spatial === 1));
  const r2 = (x: number) => Math.round(x * 100) / 100;
  storeMeasured(id, r2(r.gain), r2(r.lufs), r.render); // does nothing if the file got a gain meanwhile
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

// ---------- the loudness lab's profile ----------
const profiling = new Map<number, Promise<LoudnessProfile>>();

/**
 * The scan-ahead profile of a song (shared/loudness), cached in the library next to its gain and loudness. Asked for only
 * while the loudness lab is on (the analysis adds a few seconds per song), so a library never used with it costs nothing.
 * A cache entry of an older PROFILE_VERSION is analysed again. The same pass also keeps the gain if the song has none.
 */
export function trackProfile(id: number): Promise<LoudnessProfile> {
  const known = profileOf(id);
  if (known) return Promise.resolve(known);
  let p = profiling.get(id);
  if (!p) {
    p = (async () => {
      const track = resolveTrackFile(id);
      if (!track) throw new Error("song not found");
      const dur = db.query("SELECT duration, spatial FROM tracks WHERE id = ?").get(id) as { duration: number; spatial: number } | null;
      const r = await measureFile(track.path, limitMs(track.path, dur?.duration ?? 0, dur?.spatial === 1) * 2, true);
      const r2 = (x: number) => Math.round(x * 100) / 100;
      storeMeasured(id, r2(r.gain), r2(r.lufs), r.render); // does nothing if the song has a gain
      storeProfile(id, r.profile!);
      return r.profile!;
    })().finally(() => profiling.delete(id));
    profiling.set(id, p);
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
