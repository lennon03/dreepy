import { describe, expect, test } from "bun:test";
import { liveCorrectionStep, liveTargetDb, LiveMeter, LIVE_MAX_DB } from "./liveCorrection";

describe("live correction", () => {
  test("target is the distance to the reference, clamped to +-6 dB, 0 without a reading", () => {
    expect(liveTargetDb(-24, -18)).toBe(6);
    expect(liveTargetDb(-30, -18)).toBe(LIVE_MAX_DB);
    expect(liveTargetDb(-10, -18)).toBe(-LIVE_MAX_DB);
    expect(liveTargetDb(-20, -18)).toBe(2);
    expect(liveTargetDb(-99, -18)).toBe(0);
  });
  test("a step moves toward the target no faster than the rate", () => {
    expect(liveCorrectionStep(0, -28, -18, 1, 0.5)).toBeCloseTo(0.5);
    expect(liveCorrectionStep(5.9, -28, -18, 1, 0.5)).toBeCloseTo(6);
    expect(liveCorrectionStep(1, -18, -18, 1, 0.5)).toBeCloseTo(0.5);
  });
  test("the meter reads a 1 kHz sine at -23 dBFS (both channels) as about -23 LUFS", () => {
    const sr = 48000, m = new LiveMeter(sr), a = Math.pow(10, -23 / 20);
    for (let b = 0; b < Math.ceil((sr * 3) / 128); b++) {
      const ch = new Float32Array(128);
      for (let i = 0; i < 128; i++) ch[i] = a * Math.sin((2 * Math.PI * 1000 * (b * 128 + i)) / sr);
      m.process([ch, ch]);
    }
    expect(m.lufs).toBeGreaterThan(-23.5);
    expect(m.lufs).toBeLessThan(-22.5);
  });
});
