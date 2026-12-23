import { expect, test } from "bun:test";
import { parseBlob } from "music-metadata";
import { readTags, steadyWithoutHeader } from "./readtags";

/** MPEG-1 Layer III, 44.1 kHz stereo, one bitrate (its index in the header), padded as an encoder pads; all zeros inside. */
const frames = (index: number, n: number) => {
  const size = (144 * [0, 32, 40, 48, 56, 64, 80, 96, 112, 128][index]! * 1000) / 44100;
  const out = new Uint8Array(Math.floor(size * n));
  for (let i = 0; i < n; i++) out.set([0xff, 0xfb, (index << 4) | (Math.floor(size * (i + 1)) - Math.floor(size * i) > size ? 2 : 0), 0x00], Math.floor(size * i));
  return out;
};
const file = (...parts: Uint8Array[]) => new File(parts as BlobPart[], "a.mp3", { type: "audio/mpeg" });

test("a constant bitrate MP3 without a header is timed from its size, as a full count would", async () => {
  const f = file(frames(9, 2000));
  expect(await steadyWithoutHeader(f)).toBe(true);
  const full = (await parseBlob(f, { duration: true })).format.duration!;
  expect(Math.abs((await readTags(f, "mp3")).format.duration! - full)).toBeLessThan(0.03);
});

test("a variable one that starts steady is still counted whole", async () => {
  const f = file(frames(1, 400), frames(9, 1600)); // silence at 32 kbit/s first
  expect(await steadyWithoutHeader(f)).toBe(false);
  expect((await readTags(f, "mp3")).format.duration!).toBeCloseTo((await parseBlob(f, { duration: true })).format.duration!, 3);
});

test("a file with an Info header is left to the parser", async () => {
  const bytes = frames(9, 100);
  bytes.set(new TextEncoder().encode("Info"), 36);
  expect(await steadyWithoutHeader(file(bytes))).toBe(false);
});

test("what is no MP3 inside changes nothing", async () => {
  expect(await steadyWithoutHeader(file(new Uint8Array(100_000)))).toBe(false);
});
