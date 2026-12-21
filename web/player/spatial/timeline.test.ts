import { expect, test } from "bun:test";
import { FRAME_BYTES, HOP } from "../../../shared/spatial/levels";
import { Objects, readyAhead, Song } from "./timeline";

const AU = 1536;
const song = () => {
  const s = new Song(AU * 100, 48000, 100);
  for (let a = 0; a < 100; a++) s.units[a] = new Float64Array(0);
  s.units[0] = new Float64Array([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1]);
  s.units[10] = new Float64Array([0, 10 * AU, 4800, 1, 0, 0, 1]); // a glide of 0.1 s
  s.units[40] = new Float64Array([1, 40 * AU + 100, 0, 0.5, 0.5, 0, 1]); // a jump
  s.units[60] = new Float64Array([0, 60 * AU, 0, 1, 0, 0, 0]); // off
  return s;
};

test("frames are found by time, and unknown ones say so", () => {
  const s = song();
  s.addFrames(10, new Uint8Array(FRAME_BYTES * 5).fill(200));
  expect(s.frameAt((12 * HOP) / 48000)).toBe(12 * FRAME_BYTES);
  expect(s.frameAt((15 * HOP) / 48000)).toBe(-1);
  expect(s.frameAt(1e9)).toBe(-1);
  s.addFrames(s.have.length - 1, new Uint8Array(FRAME_BYTES * 9)); // past the end: cut
  expect(s.frameAt(1e9)).toBe((s.have.length - 1) * FRAME_BYTES);
});

test("the scale is the loudest second of a speaker, and only rises", () => {
  const s = song(), loud = new Uint8Array(FRAME_BYTES * 64).fill(0);
  for (let f = 0; f < 64; f++) loud[f * FRAME_BYTES] = 200; // -20 dB
  s.addFrames(0, loud);
  expect(10 * Math.log10(s.loudest)).toBeCloseTo(-20, 1);
  const was = s.loudest;
  s.addFrames(64, new Uint8Array(FRAME_BYTES * 64));
  expect(s.loudest).toBe(was);
});

test("objects glide along the ramp and jump without one", () => {
  const s = song(), o = new Objects();
  o.seek(s, 9 * AU);
  expect([...o.at.slice(0, 6)]).toEqual([0, 0, 0, 1, 1, 1]);
  expect([o.visible(0), o.visible(1), o.visible(2)]).toEqual([true, true, false]);
  o.seek(s, 10 * AU + 2400);
  expect(o.at[0]).toBeCloseTo(0.5, 5);
  expect(o.speed[0]).toBeGreaterThan(1);
  expect(o.jumped[0]).toBe(0);
  o.seek(s, 11 * AU + 4800);
  expect(o.at[0]).toBe(1);
  for (let a = 13; a <= 41; a++) o.seek(s, a * AU);
  expect(o.jumped[1]).toBe(1);
  expect(o.speed[1]).toBe(0);
  expect(o.at[3]).toBe(0.5);
  for (let a = 42; a <= 61; a++) o.seek(s, a * AU);
  expect(o.visible(0)).toBe(false);
});

test("a seek lands where playing would have", () => {
  const s = song(), a = new Objects(), b = new Objects();
  for (let i = 0; i <= 50 * AU; i += 500) a.seek(s, i);
  a.seek(s, 50 * AU);
  b.seek(s, 90 * AU);
  b.seek(s, 50 * AU);
  expect([...b.at]).toEqual([...a.at]);
  b.seek(s, 10 * AU + 2400);
  expect(b.at[0]).toBeCloseTo(0.5, 5);
});

test("unknown stretches keep the last place", () => {
  const s = song(), o = new Objects();
  s.units[30] = undefined;
  o.seek(s, 29 * AU);
  o.seek(s, 35 * AU);
  expect(o.at[0]).toBe(1);
});

test("the sound ready is that of the stretch being played", () => {
  const el = (ranges: [number, number][], currentTime: number) => ({ currentTime, duration: 100, buffered: { length: ranges.length, start: (i: number) => ranges[i]![0], end: (i: number) => ranges[i]![1] } });
  expect(readyAhead(el([[0, 20], [60, 65]], 62))).toBe(3);
  expect(readyAhead(el([[0, 20], [60, 65]], 15))).toBe(5);
  expect(readyAhead(el([[0, 20]], 40))).toBe(0);
  expect(readyAhead(el([[50, 99.8]], 98))).toBe(Infinity);
});
