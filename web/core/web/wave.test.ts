import { expect, test } from "bun:test";
import { barsOf, flacFrame, waveOfFile, waveOfProfile, waveWriter, WHOLE_MAX_SEC, type Decode } from "./wave";

const tone = (sec: number, amp: number) => Float32Array.from({ length: 8000 * sec }, (_, i) => (i % 2 ? amp : -amp));

test("one level per half second, whatever the pieces", () => {
  const w = waveWriter(8000);
  const a = tone(1, 1), b = tone(1, 0.1);
  w.push([a.subarray(0, 3000)]); w.push([a.subarray(3000)]); w.push([b]);
  expect([...w.finish()]).toEqual([240, 240, 160, 160]); // 0 dB and -20 dB
});

test("bars: the loudest is full, silence is the floor", () => {
  const bars = barsOf(Uint8Array.from([240, 240, 160, 0]), 4);
  expect(bars[0]).toBe(1);
  expect(bars[2]).toBeGreaterThan(0.05);
  expect(bars[2]).toBeLessThan(0.3);
  expect(bars[3]).toBe(0.06);
  expect(barsOf(Uint8Array.from([200]), 3)).toEqual([1, 1, 1]);
});

test("from a profile", () => {
  expect([...waveOfProfile({ hopSec: 0.1, frames: { momentary: [...Array(5).fill(-20), ...Array(5).fill(-99)] } } as never)]).toEqual([160, 0]);
});

test("a WAV is decoded in pieces on whole samples", async () => {
  const data = 10_000, file = new Uint8Array(44 + data), v = new DataView(file.buffer);
  file.set(new TextEncoder().encode("RIFF")); file.set(new TextEncoder().encode("WAVEfmt "), 8); file.set(new TextEncoder().encode("data"), 36);
  v.setUint32(16, 16, true); v.setUint16(32, 4, true); v.setUint32(40, data, true);
  const sizes: number[] = [];
  const decode: Decode = async (b) => { sizes.push(new DataView(b).getUint32(40, true)); return { channels: [tone(1, 1)], rate: 8000 }; };
  const got = await waveOfFile(new Blob([file]), "wav", 1, decode, 4001);
  expect(sizes).toEqual([4000, 4000, 2000]);
  expect(got!.length).toBe(6);
});

test("a long MP3 is not decoded", async () => {
  expect(await waveOfFile(new Blob(["x"]), "mp3", WHOLE_MAX_SEC + 1, async () => { throw new Error("decoded"); })).toBeNull();
});

test("noise is no FLAC frame", () => {
  expect(flacFrame(Uint8Array.from([0xff, 0xf8, 0x00, 0, 0, 0, 0, 0]), 0)).toBe(false);
  expect(flacFrame(Uint8Array.from([0xff, 0xf8, 0xc9, 0x18, 0x00, 0xc2, 0, 0]), 0)).toBe(true); // ffmpeg's first frame: 4096 samples, 44.1 kHz
});
