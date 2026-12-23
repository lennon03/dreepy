import { expect, test } from "bun:test";
import { formatOf } from "./format";

test("a song's format for the DAC", () => {
  expect(formatOf({ sampleRate: 96000, bitsPerSample: 24, lossless: true, numberOfChannels: 2, codec: "FLAC" })).toEqual({ rate: 96000, bits: 24, channels: 2 });
  expect(formatOf({ sampleRate: 44100, lossless: false, codec: "MPEG 1 Layer 3" })).toEqual({ rate: 44100, bits: 0, channels: 2 });
  expect(formatOf({ sampleRate: 44100, lossless: false, codec: "Opus" })).toEqual({ rate: 48000, bits: 0, channels: 2 });
  expect(formatOf({ sampleRate: 48000, bitsPerSample: 32, lossless: true, codec: "IEEE_FLOAT" })!.bits).toBe(0);
  expect(formatOf({})).toBeNull();
});
