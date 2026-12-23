// The page's side of measuring the songs the browser decodes: the browser decodes (on its own thread), a worker does the
// sums (measure-job.ts). A decoded song is big (4 minutes of stereo are about 90 MB), so only a few are at hand at once:
// two while nothing plays, one while something does, and the song that is asked for goes before the others.
import type { LoudnessProfile } from "../../../shared/types";
import type { JobReply, JobRequest } from "./measure-job";
import { makeLanes } from "./measuring";

const PIECE_SEC = 10;

/** How many songs are decoded side by side. */
function lanes(): number {
  const n = navigator as Navigator & { deviceMemory?: number };
  if (n.mediaSession?.playbackState === "playing") return 1; // the song that plays comes first, and the battery
  return (n.hardwareConcurrency || 2) >= 4 && (n.deviceMemory ?? 8) > 4 ? 2 : 1;
}

/** The rate to decode in: the file's own where it is a usual one, as resampling takes longer than decoding. */
const decodeRate = (rate: number | undefined) => (rate && rate % 44100 === 0 ? 44100 : 48000);

const idle: Worker[] = [];
const queue = makeLanes(lanes, () => { for (const w of idle.splice(0)) w.terminate(); });

/** This song goes before the others from now on. */
export const measureSongFirst = (id: number) => queue.first(id);

export interface Loudness { lufs: number | null; profile?: LoudnessProfile; wave?: Uint8Array }

/** The song's loudness, and its true peak a little later, from one decode. */
export function measureSong(id: number, file: File, profile: boolean, wave = false): { loudness: Promise<Loudness>; peakDb: Promise<number | null> } {
  let give!: (l: Loudness) => void, fail!: (e: unknown) => void;
  const loudness = new Promise<Loudness>((resolve, reject) => { give = resolve; fail = reject; });
  const peakDb = queue.run(id, async () => {
    const { parseBlob } = await import("music-metadata");
    const rate = await parseBlob(file, { skipCovers: true }).then((md) => md.format.sampleRate, () => undefined);
    const audio = await new OfflineAudioContext(2, 1, decodeRate(rate)).decodeAudioData(await file.arrayBuffer());
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const worker = idle.pop() ?? new Worker("/measure-worker.js", { type: "module" });
    const ask = (m: JobRequest, move: Transferable[] = []) => new Promise<JobReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<JobReply>) => (data.type === "error" ? reject(new Error(data.error)) : resolve(data));
      worker.onerror = (e) => reject(new Error(e.message || "could not start the measuring worker"));
      worker.postMessage(m, move);
    });
    const run = async (want: "loudness" | "peak") => {
      await ask({ type: "start", sampleRate: audio.sampleRate, channels: channels.length, want, profile, wave });
      const piece = audio.sampleRate * PIECE_SEC;
      for (let at = 0; at < audio.length; at += piece) {
        const copy = channels.map((c) => c.slice(at, at + piece));
        await ask({ type: "pcm", channels: copy }, copy.map((c) => c.buffer));
      }
      return ask({ type: "end" });
    };
    try {
      const { lufs, profile: got, wave: levels } = (await run("loudness")) as Extract<JobReply, { type: "loudness" }>;
      give({ lufs, ...(got ? { profile: got } : {}), ...(levels ? { wave: levels } : {}) });
      const { peakDb } = (await run("peak")) as Extract<JobReply, { type: "peak" }>;
      idle.push(worker);
      return peakDb;
    } catch (e) {
      worker.terminate();
      throw e;
    }
  });
  // a failure before the loudness is known is the song's; one after it only costs the peak
  return { loudness, peakDb: peakDb.catch((e) => { fail(e); return null; }) };
}
