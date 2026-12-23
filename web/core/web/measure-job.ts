// What the measuring worker does with a decoded song (web/core/web/measure-worker.ts): its PCM arrives in pieces and gives
// the loudness, and the loudness lab's profile too when asked, both from one decode. Pure, so it is unit-tested.
import { LoudnessAnalyzer, LoudnessMeter, TruePeak } from "../../../shared/loudness";
import type { LoudnessProfile } from "../../../shared/types";
import { asHeard, peakDbOf } from "./measuring";
import { waveWriter } from "./wave";

export type JobRequest =
  | { type: "start"; sampleRate: number; channels: number; want: "loudness" | "peak"; profile?: boolean; wave?: boolean }
  | { type: "pcm"; channels: Float32Array[] }
  | { type: "end" };
/** "more" asks for the next piece, so a second copy of the song never piles up. */
export type JobReply =
  | { type: "more" }
  | { type: "loudness"; lufs: number | null; profile?: LoudnessProfile; wave?: Uint8Array }
  | { type: "peak"; peakDb: number | null }
  | { type: "error"; error: string };

/**
 * The true peak of the song's channels. Of 5.1 also of the stereo mix the browser plays on two speakers (L + 0.707 (C + Ls)),
 * which can be higher than any channel.
 */
function peakMeter(channels: number) {
  const own = Array.from({ length: channels }, () => new TruePeak());
  const mixed = channels === 6 ? [new TruePeak(), new TruePeak()] : [];
  return {
    push(data: Float32Array[]) {
      own.forEach((p, c) => p.run(data[c]!, 0, data[c]!.length));
      mixed.forEach((p, side) => {
        const [front, c, back] = [data[side]!, data[2]!, data[4 + side]!], mix = new Float32Array(front.length);
        for (let i = 0; i < mix.length; i++) mix[i] = front[i]! + Math.SQRT1_2 * (c[i]! + back[i]!);
        p.run(mix, 0, mix.length);
      });
    },
    db: () => peakDbOf(Math.max(...[...own, ...mixed].map((p) => p.peak))),
  };
}

/**
 * One song at a time, either its loudness or its peak: they are two runs over the same PCM, so that the gain is known
 * without waiting for the peak, which takes longer.
 */
export function measureJob(): (m: JobRequest) => JobReply {
  let meter: LoudnessMeter | null = null, analyzer: LoudnessAnalyzer | null = null, peaks: ReturnType<typeof peakMeter> | null = null;
  let levels: ReturnType<typeof waveWriter> | null = null; // the seek bars'
  return (m) => {
    if (m.type === "start") {
      const channels = Math.max(2, m.channels); // a mono song counts as both ears
      const loudness = m.want === "loudness";
      peaks = loudness ? null : peakMeter(m.channels);
      meter = loudness ? new LoudnessMeter(m.sampleRate, channels) : null;
      analyzer = loudness && m.profile ? new LoudnessAnalyzer(m.sampleRate, channels) : null;
      levels = loudness && m.wave ? waveWriter(m.sampleRate) : null;
      return { type: "more" };
    }
    if (m.type === "pcm") {
      if (peaks) peaks.push(m.channels);
      else {
        const heard = asHeard(m.channels);
        meter!.push(heard);
        analyzer?.pushPlanar(heard);
        levels?.push(heard);
      }
      return { type: "more" };
    }
    const done: JobReply = peaks ? { type: "peak", peakDb: peaks.db() } : { type: "loudness", lufs: meter!.lufs(), ...(analyzer ? { profile: analyzer.finish() } : {}), ...(levels ? { wave: levels.finish() } : {}) };
    meter = analyzer = peaks = levels = null;
    return done;
  };
}
