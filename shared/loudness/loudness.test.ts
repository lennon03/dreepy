import { describe, expect, test } from "bun:test";
import { activeLab, analyze, bassScaleOf, DEFAULT_LOUDNESS_LAB, FILE_DEFAULTS, planGain, zeroPhaseSmooth } from "./index";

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

describe("playback plan", () => {
  const profile = (sliding: number[], peak: number[]) => ({
    v: 1, hopSec: 0.1, sampleRate: 48000, durationSec: sliding.length / 10, integratedLufs: -14, isoLufs: -14, isoPhon: 68, maxTruePeakDb: Math.max(...peak), meanBassToMidDb: 0,
    frames: { momentary: sliding, sliding, bassToMid: sliding.map(() => 0), sibToMid: sliding.map(() => 0), peak, held: sliding.map(() => 0) },
  });
  const cfg = { ...FILE_DEFAULTS, lookaheadSeconds: 0.5 };

  test("the gain levels towards the average, at most maxDynamicSwingDb, and not past the peak headroom", () => {
    const n = 300, sliding = Array.from({ length: n }, (_, i) => (i < 150 ? -24 : -14)), peak = Array.from({ length: n }, () => -12);
    const quiet = planGain(profile(sliding, peak), cfg);
    expect(Math.max(...quiet.gainDb)).toBeLessThanOrEqual(cfg.maxDynamicSwingDb + 1e-9);
    expect(quiet.gainDb[10]).toBeCloseTo(cfg.maxDynamicSwingDb, 3);
    const hot = planGain(profile(sliding, peak.map(() => -2)), cfg); // ceiling -1 dBTP, peaks at -2: 1 dB of room
    expect(Math.max(...hot.gainDb)).toBeLessThanOrEqual(1 + 1e-9);
  });

  test("bass scale falls from 1 to minBassScale as the bass-to-mid ratio rises", () => {
    expect(bassScaleOf(-6, cfg)).toBe(1);
    expect(bassScaleOf(12, cfg)).toBeCloseTo(cfg.minBassScale, 6);
  });
});

test("activeLab: off is off, and the effect switches count", () => {
  const lab = { ...DEFAULT_LOUDNESS_LAB, mode: "hybrid" as const };
  expect(activeLab({ loudnessLab: { ...lab, mode: "off" }, eqEnabled: true, volumeEqEnabled: true })).toBeUndefined();
  expect(activeLab({ loudnessLab: lab, eqEnabled: false, volumeEqEnabled: true })).toBeUndefined();
  expect(activeLab({ loudnessLab: lab, eqEnabled: true, volumeEqEnabled: false })?.mode).toBe("dynamic");
  expect(activeLab({ loudnessLab: lab, eqEnabled: true, volumeEqEnabled: true })?.mode).toBe("hybrid");
});

test("the gain of a quiet part stays inside it: up after it starts, back down before the loud part returns", () => {
  const sr = 8000, x = new Float32Array(sr * 60);
  for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * 500 * i) / sr) * (i >= 20 * sr && i < 40 * sr ? 0.05 : 0.3);
  const g = planGain(analyze(x, sr), FILE_DEFAULTS).gainDb;
  expect(g[300]).toBeCloseTo(FILE_DEFAULTS.maxDynamicSwingDb, 1); // 30 s
  expect(Math.abs(g[150]!)).toBeLessThan(0.5);
  expect(Math.abs(g[401]!)).toBeLessThan(0.5); // the loud part starts at 40 s
});
