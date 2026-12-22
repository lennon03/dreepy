import { describe, expect, test } from "bun:test";
import { analyze, integratedLoudness } from "../../../shared/loudness";
import { measureJob, type JobReply } from "./measure-job";
import { knownPeakDb, measuredPeakDb, TAG_PEAK_MARGIN_DB, makeLanes } from "./measuring";

const tone = (n: number, a: number) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(i / 7));

test("a song sent in pieces gives its loudness and, when asked, its profile; a mono one as both ears", () => {
  const x = tone(48000 * 3, 0.3), job = measureJob();
  for (const profile of [true, false]) {
    job({ type: "start", sampleRate: 48000, channels: 1, want: "loudness", profile });
    for (let at = 0; at < x.length; at += 50000) expect(job({ type: "pcm", channels: [x.slice(at, at + 50000)] }).type).toBe("more");
    const done = job({ type: "end" }) as Extract<JobReply, { type: "loudness" }>;
    expect(done.lufs).toBeCloseTo(integratedLoudness([x, x], 48000)!, 9);
    expect(done.profile).toEqual(profile ? analyze([x, x], 48000) : undefined);
  }
});

test("the true peak: between the samples, above 0 dBFS, and of 5.1 mixed to two speakers too", () => {
  const peak = (channels: Float32Array[]) => {
    const job = measureJob();
    job({ type: "start", sampleRate: 48000, channels: channels.length, want: "peak" });
    job({ type: "pcm", channels });
    return (job({ type: "end" }) as Extract<JobReply, { type: "peak" }>).peakDb;
  };
  // a quarter of the rate, sampled at 45 degrees: the samples are at 0 dBFS, the wave 3 dB higher
  const between = Float32Array.from({ length: 48000 }, (_, i) => Math.SQRT2 * Math.sin((Math.PI / 2) * i + Math.PI / 4));
  expect(peak([between])!).toBeGreaterThan(2.8);
  expect(peak([between])!).toBeLessThan(3.3);
  const flat = new Float32Array(48000).fill(0.5), none = new Float32Array(48000);
  expect(peak([flat, none, flat, none, flat, none])!).toBeCloseTo(peak([flat, none])! + 20 * Math.log10(1 + Math.SQRT2), 1);
  expect(peak([none, none])).toBeNull();
});

test("a measured peak is taken as it is: kept, or the profile's for at most two channels", () => {
  const t = { measured: true, trackGainDb: -6, trackPeak: null, channels: 2 };
  expect(measuredPeakDb({ ...t, peakDb: 1.2 })).toBe(1.2);
  expect(measuredPeakDb({ ...t, profile: { maxTruePeakDb: -0.4 } })).toBe(-0.35); // rounded to 0.1 dB
  // the profile has no 5.1 mix, and may be of another render than an Atmos song's gain
  for (const no of [{ channels: 6 }, { channels: undefined }, { spatial: true }]) expect(measuredPeakDb({ ...t, ...no, profile: { maxTruePeakDb: -0.4 } })).toBeNull();
});

test("a tag's peak gets a margin for what lies between the samples, and counts for at most two channels", () => {
  const tagged = { measured: false, trackGainDb: -6, trackPeak: 0.5, channels: 2 };
  expect(knownPeakDb(tagged)).toBeCloseTo(-6.02 + 3, 2);
  expect(knownPeakDb({ ...tagged, channels: 1 })).toBeCloseTo(-6.02 + 3, 2);
  expect(measuredPeakDb(tagged)).toBeNull(); // so it is still measured
  expect(knownPeakDb({ ...tagged, peakDb: -5 })).toBe(-5);
  for (const no of [{ channels: 6 }, { channels: undefined }, { measured: true }, { spatial: true }, { trackGainDb: null }, { trackPeak: null }]) expect(knownPeakDb({ ...tagged, ...no })).toBeNull();
});

test("the margin covers the worst a tone at a quarter of the sample rate can do, and mono peaks the same on both ears", () => {
  const peak = (channels: Float32Array[]) => {
    const job = measureJob();
    job({ type: "start", sampleRate: 48000, channels: channels.length, want: "peak" });
    job({ type: "pcm", channels });
    return (job({ type: "end" }) as Extract<JobReply, { type: "peak" }>).peakDb!;
  };
  const x = Float32Array.from({ length: 4000 }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4));
  const sample = 20 * Math.log10(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  expect(peak([x]) - sample).toBeGreaterThan(2.8);
  expect(peak([x]) - sample).toBeLessThanOrEqual(TAG_PEAK_MARGIN_DB + 0.15); // (the meter's filter reads this tone 0.12 dB high)
  expect(peak([x, x.slice()])).toBe(peak([x]));
});

describe("songs side by side", () => {
  const turn = () => new Promise((r) => setTimeout(r));
  function bench() {
    const started: number[] = [], done: (() => void)[] = [];
    let limit = 2, rested = 0;
    const lanes = makeLanes(() => limit, () => rested++);
    const add = (id: number) => void lanes.run(id, () => { started.push(id); return new Promise<void>((r) => done.push(r)); });
    return { lanes, add, started, done, set: (n: number) => { limit = n; }, rested: () => rested };
  }

  test("only as many as the limit says, and rest when nothing is left", async () => {
    const b = bench();
    [1, 2, 3, 4].forEach(b.add);
    expect(b.started).toEqual([1, 2]);
    b.set(1); // something plays now
    b.done[0]!(); await turn();
    expect(b.started).toEqual([1, 2]);
    b.done[1]!(); await turn();
    expect(b.started).toEqual([1, 2, 3]);
    b.done[2]!(); await turn(); b.done[3]!(); await turn();
    expect(b.rested()).toBe(1);
  });

  test("the song asked for goes first and does not wait", () => {
    const b = bench();
    b.set(1);
    [1, 2, 3].forEach(b.add);
    b.lanes.first(3);
    expect(b.started).toEqual([1, 3]);
  });
});
