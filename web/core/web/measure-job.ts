// What the measuring worker does with a decoded song (web/core/web/measure-worker.ts): its PCM arrives in pieces and gives
// the loudness, and the loudness lab's profile too when asked, both from one decode. Pure, so it is unit-tested.
import { LoudnessAnalyzer, LoudnessMeter, TruePeak } from "../../../shared/loudness";
import type { LoudnessProfile } from "../../../shared/types";
import { asHeard, peakDbOf } from "./measuring";

export type JobRequest =
  | { type: "start"; sampleRate: number; channels: number; profile: boolean }
  | { type: "pcm"; channels: Float32Array[] }
  | { type: "end" };
/** "more" asks for the next piece, so a second copy of the song never piles up. */
export type JobReply = { type: "more" } | { type: "done"; lufs: number | null; peakDb: number | null; profile?: LoudnessProfile } | { type: "error"; error: string };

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

export function measureJob(): (m: JobRequest) => JobReply {
  let peaks: ReturnType<typeof peakMeter> | null = null;
  let meter: LoudnessMeter | null = null, analyzer: LoudnessAnalyzer | null = null;
  return (m) => {
    if (m.type === "start") {
      const channels = Math.max(2, m.channels); // a mono song counts as both ears
      peaks = peakMeter(m.channels);
      meter = new LoudnessMeter(m.sampleRate, channels);
      analyzer = m.profile ? new LoudnessAnalyzer(m.sampleRate, channels) : null;
      return { type: "more" };
    }
    if (m.type === "pcm") {
      const heard = asHeard(m.channels);
      meter!.push(heard);
      analyzer?.pushPlanar(heard);
      peaks!.push(m.channels);
      return { type: "more" };
    }
    const done: JobReply = { type: "done", lufs: meter!.lufs(), peakDb: peaks!.db(), ...(analyzer ? { profile: analyzer.finish() } : {}) };
    meter = analyzer = peaks = null;
    return done;
  };
}
