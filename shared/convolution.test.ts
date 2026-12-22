import { expect, test } from "bun:test";
import { irPeakDb, irWav, parseConvolution, parseIrUpload, trimIr, wavOk, wavRate } from "./convolution";

const ID = "0123456789abcdef";
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

test("a response: mono becomes two channels, the silent end goes, the level is the same at every rate", () => {
  const ir = new Float32Array(48000); ir[0] = 0.5; ir[99] = 0.25; ir[20000] = 1e-7;
  const [l, r] = trimIr([ir], 48000, 96000);
  expect([l!.length, r!.length, l![0], l![99]]).toEqual([100, 100, 1, 0.5]);
  expect(trimIr([new Float32Array(48000 * 5).fill(0.1)], 48000, 48000)[0]!.length).toBe(48000 * 3);
  expect(irPeakDb([Float32Array.of(2), Float32Array.of(0), Float32Array.of(0), Float32Array.of(1)])).toBe(6);
  expect(irPeakDb([Float32Array.of(0.1), Float32Array.of(0.1)])).toBe(0);
});

test("the WAV and its check", () => {
  const ch = [0, 1, 2, 3].map((x) => Float32Array.of(x, -x)), w = irWav(ch, 44100);
  expect(wavOk(w, 44100)).toBe(true);
  expect(wavRate(w.buffer, 1)).toBe(44100);
  expect(wavRate(new ArrayBuffer(50), 7)).toBe(7);
  expect([wavOk(w, 48000), wavOk(w.slice(0, -4), 44100), wavOk(irWav([ch[0]!], 44100), 44100)]).toEqual([false, false, false]);
  expect(parseIrUpload({ id: ID, rate: 44100, data: b64(w) })).toMatchObject({ id: ID, rate: 44100 });
  for (const bad of [{ id: "../../x", rate: 44100, data: b64(w) }, { id: ID, rate: 1, data: b64(w) }, { id: ID, rate: 44100, data: "%" }, { id: ID, rate: 44100, data: "AAAA" }, null])
    expect(typeof parseIrUpload(bad)).toBe("string");
});

test("what may be chosen", () => {
  const c = { id: ID, name: "Room", channels: 4, peakDb: 3, on: true };
  expect(parseConvolution(c)).toEqual(c);
  for (const bad of [null, { ...c, id: ID + "\n" }, { ...c, channels: 3 }, { ...c, peakDb: -1 }, { ...c, peakDb: NaN }, { ...c, on: 1 }]) expect(parseConvolution(bad)).toBeNull();
});
