import { describe, expect, test } from "bun:test";
import { LiveMeter, LiveTracker, LIVE_MAX_DB, LIVE_MIN_DB } from "./liveCorrection";
import { energyToLufs, lufsToEnergy, NO_READING } from "./loudness";

const REF = -18;
/** `sec` seconds at `lufs` (null = digital silence). */
const play = (t: LiveTracker, lufs: number | null, sec: number) => {
  for (let i = 0; i < Math.round(sec * 10); i++) t.push(lufs === null ? 0 : lufsToEnergy(lufs));
};

describe("live tracker", () => {
  test("no estimate and no correction before 3 s of the first track", () => {
    const t = new LiveTracker(REF);
    play(t, -8, 2.9);
    expect(t.lufs).toBe(NO_READING);
    expect(t.correctionDb).toBe(0);
  });
  test("a loud track is cut within seconds, past the old 6 dB", () => {
    const t = new LiveTracker(REF);
    play(t, -8, 10);
    expect(t.lufs).toBeCloseTo(-8, 1);
    expect(t.correctionDb).toBeCloseTo(-10, 1);
  });
  test("a quiet intro is not boosted up before the chorus", () => {
    const t = new LiveTracker(REF);
    play(t, -28, 20);
    expect(t.correctionDb).toBeLessThan(1);
    play(t, -10, 10);
    expect(t.correctionDb).toBeLessThan(-6);
  });
  test("a breakdown after 60 s keeps the gain", () => {
    const t = new LiveTracker(REF);
    play(t, -10, 90);
    const before = t.correctionDb;
    play(t, -24, 20);
    expect(Math.abs(t.correctionDb - before)).toBeLessThan(1);
  });
  test("small drifts of the estimate do not move the correction", () => {
    const t = new LiveTracker(REF);
    play(t, -10, 30);
    const before = t.correctionDb;
    play(t, -10.8, 25);
    expect(t.correctionDb).toBe(before);
  });
  test("silence moves nothing, and the next track starts from the previous one", () => {
    const t = new LiveTracker(REF);
    play(t, -8, 30);
    const before = t.correctionDb, lufs = t.lufs;
    play(t, null, 60);
    expect(t.held).toBe(true);
    expect(t.correctionDb).toBe(before);
    expect(t.lufs).toBe(lufs);
    play(t, -20, 0.1);
    expect(t.lufs).toBeGreaterThan(-9);
  });
  test("a loud track after a quiet one is cut within 5 s", () => {
    const t = new LiveTracker(REF);
    play(t, -18, 30);
    play(t, null, 2);
    play(t, -6, 5);
    expect(t.correctionDb).toBeLessThan(-5);
    play(t, -6, 25);
    expect(t.correctionDb).toBeLessThan(-9.5);
  });
  test("a loud part is forgotten after 5 minutes, without a gap", () => {
    const t = new LiveTracker(REF);
    play(t, -8, 30);
    play(t, -24, 270);
    expect(t.lufs).toBeGreaterThan(-12); // still within the last 5 minutes
    play(t, -24, 150);
    expect(t.lufs).toBeCloseTo(-24, 1);
    expect(t.correctionDb).toBeGreaterThan(LIVE_MAX_DB - 1.01);
  });
  test("the correction stays inside its range", () => {
    const loud = new LiveTracker(REF), quiet = new LiveTracker(REF);
    play(loud, 0, 30);
    play(quiet, -50, 600);
    expect(loud.correctionDb).toBeCloseTo(LIVE_MIN_DB, 5);
    expect(quiet.correctionDb).toBeLessThanOrEqual(LIVE_MAX_DB);
    expect(quiet.correctionDb).toBeGreaterThan(LIVE_MAX_DB - 1.01);
  });
});

describe("live meter", () => {
  test("reads a 1 kHz sine at -23 dBFS (both channels) as about -23 LUFS", () => {
    for (const sr of [44100, 48000]) {
      let last = 0;
      const m = new LiveMeter(sr, (e) => { last = e; }), a = Math.pow(10, -23 / 20);
      for (let b = 0; b < Math.ceil((sr * 3) / 128); b++) {
        const ch = new Float32Array(128);
        for (let i = 0; i < 128; i++) ch[i] = a * Math.sin((2 * Math.PI * 1000 * (b * 128 + i)) / sr);
        m.process([ch, ch]);
      }
      expect(energyToLufs(last)).toBeCloseTo(-23, 0);
    }
  });
});
