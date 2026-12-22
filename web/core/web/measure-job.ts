// What the measuring worker does with a decoded song (web/core/web/measure-worker.ts): its PCM arrives in pieces and gives
// the loudness, and the loudness lab's profile too when asked, both from one decode. Pure, so it is unit-tested.
import { LoudnessAnalyzer, LoudnessMeter } from "../../../shared/loudness";
import type { LoudnessProfile } from "../../../shared/types";
import { asHeard } from "./measuring";

export type JobRequest =
  | { type: "start"; sampleRate: number; channels: number; profile: boolean }
  | { type: "pcm"; channels: Float32Array[] }
  | { type: "end" };
/** "more" asks for the next piece, so a second copy of the song never piles up. */
export type JobReply = { type: "more" } | { type: "done"; lufs: number | null; profile?: LoudnessProfile } | { type: "error"; error: string };

export function measureJob(): (m: JobRequest) => JobReply {
  let meter: LoudnessMeter | null = null, analyzer: LoudnessAnalyzer | null = null;
  return (m) => {
    if (m.type === "start") {
      const channels = Math.max(2, m.channels); // a mono song counts as both ears
      meter = new LoudnessMeter(m.sampleRate, channels);
      analyzer = m.profile ? new LoudnessAnalyzer(m.sampleRate, channels) : null;
      return { type: "more" };
    }
    if (m.type === "pcm") {
      const heard = asHeard(m.channels);
      meter!.push(heard);
      analyzer?.pushPlanar(heard);
      return { type: "more" };
    }
    const done: JobReply = { type: "done", lufs: meter!.lufs(), ...(analyzer ? { profile: analyzer.finish() } : {}) };
    meter = analyzer = null;
    return done;
  };
}
