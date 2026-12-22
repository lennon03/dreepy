import { describe, expect, test } from "bun:test";
import replaygain from "@audio/loudness-replaygain";
import { LoudnessAnalyzer } from "../../../shared/loudness";
import { asHeard } from "./measuring";

const sr = 48000;
const sine = Float32Array.from({ length: sr * 2 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 1000 * i) / sr));

describe("mono songs", () => {
  test("are measured like the same sound on both channels", () => {
    const stereo = replaygain([sine, sine], { fs: sr })!;
    expect(replaygain([sine], { fs: sr })!.lufs).toBeCloseTo(stereo.lufs - 3.01, 1); // why asHeard is needed
    expect(replaygain(asHeard([sine]), { fs: sr })).toEqual(stereo);
  });
  test("in the loudness lab too", () => {
    const of = (channels: Float32Array[]) => { const a = new LoudnessAnalyzer(sr, channels.length); a.pushPlanar(channels); return a.finish(); };
    expect(of(asHeard([sine]))).toEqual(of([sine, sine]));
  });
  test("more channels are left as they are", () => {
    const two = [sine, sine.slice()];
    expect(asHeard(two)).toBe(two);
  });
});
