// The measuring worker for Atmos songs (built to /spatial-worker.js, a module worker): decoding through OpenJOC and the
// ReplayGain / loudness profile run here, off the page's thread. One message in ({ type: "measure", file, render, profile }), one reply out.
import { LoudnessAnalyzer } from "../../../shared/loudness";
import { measureMessage, type MeasureRequest } from "./spatial-measure";
import { decodeSpatial } from "./spatial";

const scope = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown): void };
scope.onmessage = async (e) => {
  const m = e.data as MeasureRequest;
  if (!m || m.type !== "measure") return;
  scope.postMessage(await measureMessage(m, {
    decode: decodeSpatial,
    async replaygain(channels, fs) {
      const { default: replaygain } = await import("@audio/loudness-replaygain");
      return replaygain(channels, { fs }) ?? null;
    },
    analyzer: (rate, channels) => new LoudnessAnalyzer(rate, channels),
  }));
};
