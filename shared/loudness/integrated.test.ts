import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, integratedLoudness, LoudnessMeter } from "./index";

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** `parts` of [seconds, peak]: noise with a low tone in it, so both filter stages have something to do. */
function signal(sr: number, parts: [number, number][], seed = 1): Float32Array {
  const out = new Float32Array(parts.reduce((n, [s]) => n + Math.round(s * sr), 0)), noise = rng(seed);
  let at = 0;
  for (const [sec, a] of parts) for (const end = at + Math.round(sec * sr); at < end; at++) out[at] = a * (0.6 * noise() + 0.4 * Math.sin((2 * Math.PI * 90 * at) / sr));
  return out;
}

/** BS.1770-4 as the standard writes it, with its own table of 48 kHz coefficients: every block summed on its own. */
function standard(channels: Float32Array[], weights: number[]): number {
  const stages = [
    [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
    [1, -2, 1, -1.99004745483398, 0.99007225036621],
  ];
  const filtered = channels.map((x) => stages.reduce((v: ArrayLike<number>, [b0, b1, b2, a1, a2]) => {
    const y = new Float64Array(v.length);
    for (let i = 0; i < v.length; i++) y[i] = b0! * v[i]! + b1! * (v[i - 1] ?? 0) + b2! * (v[i - 2] ?? 0) - a1! * (y[i - 1] ?? 0) - a2! * (y[i - 2] ?? 0);
    return y;
  }, x));
  const blocks: number[] = [];
  for (let at = 0; at + 19200 <= channels[0]!.length; at += 4800) {
    blocks.push(filtered.reduce((sum, y, c) => { let q = 0; for (let i = at; i < at + 19200; i++) q += y[i]! * y[i]!; return sum + (weights[c]! * q) / 19200; }, 0));
  }
  const lk = (z: number) => -0.691 + 10 * Math.log10(z), mean = (b: number[]) => b.reduce((s, z) => s + z, 0) / b.length;
  const loud = blocks.filter((z) => lk(z) > -70);
  return lk(mean(loud.filter((z) => lk(z) > lk(mean(loud)) - 10)));
}

describe("integrated loudness", () => {
  const cases: [string, Float32Array[], number[]][] = [
    ["stereo", [signal(48000, [[6, 0.4]]), signal(48000, [[6, 0.2]], 2)], [1, 1]],
    ["gated: quiet and silent parts", [signal(48000, [[4, 0.5], [4, 0.02], [3, 0], [2, 0.3]]), signal(48000, [[4, 0.5], [4, 0.02], [3, 0], [2, 0.3]], 3)], [1, 1]],
    ["very quiet", [signal(48000, [[5, 0.001]]), signal(48000, [[5, 0.001]], 4)], [1, 1]],
    ["5.1: the LFE left out, the surrounds louder", [1, 2, 3, 4, 5, 6].map((s) => signal(48000, [[5, s === 4 ? 0.9 : 0.05 * s]], s)), [1, 1, 1, 0, 1.41, 1.41]],
  ];
  test.each(cases)("is BS.1770-4: %s", (_name, channels, weights) => {
    expect(Math.abs(integratedLoudness(channels, 48000)! - standard(channels, weights))).toBeLessThan(0.005);
  });

  test("pieces of any length give what the whole gives, and the lab's analysis agrees", () => {
    const ch = [signal(44100, [[5, 0.4], [3, 0.01], [4, 0.2]]), signal(44100, [[12, 0.3]], 5)], whole = integratedLoudness(ch, 44100)!;
    const m = new LoudnessMeter(44100, 2);
    for (let at = 0; at < ch[0]!.length; at += 7001) m.push(ch.map((c) => c.subarray(at, at + 7001)));
    expect(m.lufs()).toBeCloseTo(whole, 9);
    expect(Math.abs(analyze(ch, 44100).integratedLufs - whole)).toBeLessThan(0.06);
  });

  test("silence and less than a block have no loudness", () => {
    expect(integratedLoudness([new Float32Array(48000)], 48000)).toBeNull();
    expect(integratedLoudness([signal(48000, [[0.39, 0.5]])], 48000)).toBeNull();
  });
});

// against ffmpeg's ebur128, on real AAC and ALAC m4a files that it makes and decodes; skipped without ffmpeg
describe.skipIf(!Bun.which("ffmpeg"))("integrated loudness of m4a files", () => {
  const run = (args: string[]) => {
    const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-y", ...args]);
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    return p.stdout;
  };

  test.each([["aac", 44100, 2], ["aac", 48000, 2], ["alac", 44100, 2], ["aac", 44100, 1], ["aac", 48000, 6]])("%s at %i Hz, %i channels", (codec, sr, channels) => {
    const dir = mkdtempSync(join(tmpdir(), "dreepy-loudness-"));
    try {
      const file = join(dir, "a.m4a"), layout = channels === 6 ? "5.1" : channels === 2 ? "stereo" : "mono";
      const pan = Array.from({ length: channels }, (_, c) => `c${c}=${(1 - c * 0.12).toFixed(2)}*c0`).join("|");
      run(["-f", "lavfi", "-i", `anoisesrc=color=pink:r=${sr}:a=0.3:d=8:seed=2,volume=enable='between(t,3,5)':volume=0.02,pan=${layout}|${pan}`, "-c:a", codec, file]);
      const pcm = new Float32Array(run(["-i", file, "-f", "f32le", "-"]).slice().buffer);
      const planar = Array.from({ length: channels }, (_, c) => Float32Array.from({ length: pcm.length / channels }, (_, i) => pcm[i * channels + c]!));
      const out = run(["-i", file, "-af", "ebur128=metadata=1:dualmono=true,ametadata=print:key=lavfi.r128.I:file=-", "-f", "null", "-"]).toString();
      const reference = Number(out.trim().split("lavfi.r128.I=").pop());
      const got = integratedLoudness(channels === 1 ? [planar[0]!, planar[0]!] : planar, sr)!;
      expect(Math.abs(got - reference)).toBeLessThan(0.05);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);
});
