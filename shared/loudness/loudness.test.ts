import { describe, expect, test } from "bun:test";
import { analyze, zeroPhaseSmooth } from "./index";

/** A sine at peak level dBFS, `sec` long. */
function sine(freq: number, db: number, sec: number, sampleRate: number): Float32Array {
  const a = Math.pow(10, db / 20), out = new Float32Array(Math.round(sec * sampleRate));
  for (let i = 0; i < out.length; i++) out[i] = a * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  return out;
}

describe("loudness core", () => {
  test("1 kHz sine at -23 dBFS on both channels reads -23 LUFS at 44.1, 48 and 96 kHz", () => {
    for (const sr of [44100, 48000, 96000]) {
      const s = sine(1000, -23, 5, sr);
      const p = analyze([s, s], sr);
      expect(Math.abs(p.integratedLufs + 23)).toBeLessThanOrEqual(0.1);
    }
  });

  test("Silence Hold: after a loud part, silence keeps the sliding reading instead of dropping", () => {
    const sr = 48000, loud = sine(1000, -20, 5, sr), pcm = new Float32Array(loud.length + 15 * sr);
    pcm.set(loud);
    const p = analyze(pcm, sr);
    const last = p.frames.sliding.length - 1, loudAt = Math.round(4.5 / p.hopSec);
    expect(p.frames.held[last]).toBe(1);
    expect(Math.abs(p.frames.sliding[last] - p.frames.sliding[loudAt])).toBeLessThan(0.5);
    expect(p.frames.sliding[loudAt]).toBeGreaterThan(-30);
    expect(p.frames.momentary[last]).toBe(-99);
  });

  test("zero-phase smoothing starts moving before a step", () => {
    const step = 100, v = Array.from({ length: 200 }, (_, i) => (i < step ? -26 : -8));
    const s = zeroPhaseSmooth(v, 0.1, 1.5);
    expect(s[step - 5]).toBeGreaterThan(-26 + 0.5);
    expect(Math.min(...s)).toBeGreaterThanOrEqual(-26); // no overshoot
    expect(Math.max(...s)).toBeLessThanOrEqual(-8);
  });
});
