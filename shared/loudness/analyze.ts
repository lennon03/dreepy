// Scan-ahead analysis of a song (pass 1 of the scan-ahead spec): PCM in, a compact LoudnessProfile out.
// Streaming: push PCM in chunks of any size (the decoder's), then finish(). Per 100 ms hop it keeps a few sums;
// everything else (blocks, gates, timeline) is worked out at the end from those.
import type { LoudnessProfile } from "../types";
import { Cascade, type Coefs, pass } from "./biquad";
import { FILE_DEFAULTS, type LoudnessConfig } from "./config";
import { type Iso226Table } from "./iso226";
import { isoWeighting } from "./isoweight";
import { channelWeights, kWeighting } from "./kweight";
import { energyToLufs, gate, NO_READING, SlidingGate, tenth } from "./meter";
import { TruePeak } from "./truepeak";

/** Bump when the analysis changes, so cached profiles are measured again. */
export const PROFILE_VERSION = 1;
/** One frame per hop; a block is BLOCK_HOPS hops (400 ms, 75% overlap). */
export const HOP_SEC = 0.1;
const BLOCK_HOPS = 4;
/** Band ratios beyond this are clamped (one band all but silent). */
const RATIO_LIMIT_DB = 60;

export interface AnalyzeOptions {
  /** Defaults: FILE_DEFAULTS (shared/loudness/config.ts). Used: windowSeconds, absGateLufs, relGateOffsetLu, silenceHoldEnabled, referencePhon, listeningOffsetDb. */
  config?: Partial<LoudnessConfig>;
  /** The listening level of the ISO 226 weighting; default referencePhon + listeningOffsetDb. */
  isoPhon?: number;
  /** A user's ISO 226:2023 Table 1 (parseIso226Table); default the built-in approximation. */
  isoTable?: Iso226Table | null;
}

/** A band detector: 2nd order high pass and low pass in a row (the specs' "2nd-order detectors"). */
const band = (lo: number, hi: number, sr: number): Coefs[] => [pass("hp", lo, sr), pass("lp", hi, sr)];

/** What is kept of one hop: its length and sums. A song can be analysed in parts (each with a short run-in) and put together from these. */
export interface Hop { n: number; k: number; iso: number; low: number; mid: number; sib: number; peak: number }

export class LoudnessAnalyzer {
  private cfg: LoudnessConfig;
  private isoPhon: number;
  private isoGain: number;
  private weights: number[];
  private kw: Cascade[];
  private iso: Cascade[];
  private peaks: TruePeak[];
  private low: Cascade;
  private mid: Cascade;
  private sib: Cascade;
  private hopLen: number;
  private work: Float64Array; // one hop of one signal, filtered in place
  private mono: Float64Array; // the channels' mean, for the bands
  // the running hop
  private n = 0;
  private sums = new Float64Array(5); // K, ISO, low, mid, sibilance
  // finished hops
  private hops: Hop[] = [];
  private total = 0;

  constructor(readonly sampleRate: number, readonly channels: number, opts: AnalyzeOptions = {}) {
    this.cfg = { ...FILE_DEFAULTS, ...opts.config };
    this.isoPhon = opts.isoPhon ?? this.cfg.referencePhon + this.cfg.listeningOffsetDb;
    const weighting = isoWeighting(this.isoPhon, sampleRate, opts.isoTable);
    this.isoGain = weighting.energyGain;
    this.weights = channelWeights(channels);
    const k = kWeighting(sampleRate);
    this.kw = this.weights.map(() => new Cascade(k));
    this.iso = this.weights.map(() => new Cascade(weighting.coefs));
    this.peaks = this.weights.map(() => new TruePeak());
    // the specs' bands: low 30-120 Hz, mid 300 Hz-3 kHz, sibilance 4.5-8 kHz (on the channels' mean)
    this.low = new Cascade(band(30, 120, sampleRate));
    this.mid = new Cascade(band(300, 3000, sampleRate));
    this.sib = new Cascade(band(4500, 8000, sampleRate));
    this.hopLen = Math.round(sampleRate * HOP_SEC);
    this.work = new Float64Array(this.hopLen);
    this.mono = new Float64Array(this.hopLen);
  }

  private endHop() {
    if (this.n === 0) return;
    const s = this.sums;
    this.hops.push({ n: this.n, k: s[0], iso: s[1], low: s[2], mid: s[3], sib: s[4], peak: Math.max(...this.peaks.map((p) => p.take())) });
    this.total += this.n;
    this.n = 0;
    s.fill(0);
  }

  /** Planar PCM: one array per channel, all the same length. */
  pushPlanar(data: Float32Array[]) {
    const len = data[0]?.length ?? 0;
    for (let at = 0; at < len;) {
      const n = Math.min(len - at, this.hopLen - this.n);
      this.block(data, at, n);
      at += n;
      if (this.n === this.hopLen) this.endHop();
    }
  }

  /** Interleaved PCM (L R L R ...); a mono stream is the one-channel case. */
  pushInterleaved(data: Float32Array) {
    const ch = this.channels, len = Math.floor(data.length / ch);
    if (ch === 1) return this.pushPlanar([data]);
    const planar = Array.from({ length: ch }, () => new Float32Array(len));
    for (let c = 0; c < ch; c++) for (let i = 0, p = planar[c]!; i < len; i++) p[i] = data[i * ch + c]!;
    this.pushPlanar(planar);
  }

  /** Adds n samples from `at`, all of the running hop. Each filter runs over them in one loop. */
  private block(data: Float32Array[], at: number, n: number) {
    const s = this.sums, { work, mono } = this;
    mono.fill(0, 0, n);
    const squares = (w: number, sum: number) => {
      for (let i = 0; i < n; i++) { const y = work[i]!; sum += w * y * y; }
      return sum;
    };
    for (let c = 0; c < this.channels; c++) {
      const x = data[c]!, w = this.weights[c]!;
      for (let i = 0; i < n; i++) { const v = x[at + i]!; work[i] = v; mono[i] = mono[i]! + v; }
      this.kw[c]!.run(work, n);
      s[0] = squares(w, s[0]!);
      for (let i = 0; i < n; i++) work[i] = x[at + i]!;
      this.iso[c]!.run(work, n);
      s[1] = squares(w, s[1]!);
      this.peaks[c]!.run(x, at, n);
    }
    for (let i = 0; i < n; i++) mono[i] = mono[i]! / this.channels;
    [this.low, this.mid, this.sib].forEach((f, b) => {
      work.set(mono.subarray(0, n));
      f.run(work, n);
      s[2 + b] = squares(1, s[2 + b]!);
    });
    this.n += n;
  }

  /** Ends the stream and gives its hops without the first `skip` (a part's run-in). */
  takeHops(skip = 0): Hop[] {
    this.endHop();
    return this.hops.splice(0).slice(skip);
  }

  /** The hops of a part that comes next. Whole hops only, except in the last part. */
  addHops(hops: Hop[]): void {
    for (const h of hops) { this.hops.push(h); this.total += h.n; }
  }

  /** Integrated loudness (LUFS), not rounded; NO_READING for silence. */
  integrated(): number {
    this.endHop();
    const h = this.hops, k = h.map((_, i) => {
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - BLOCK_HOPS + 1); j <= i; j++) { sum += h[j].k; n += h[j].n; }
      return n ? sum / n : 0;
    });
    return gate(k, this.cfg.absGateLufs, this.cfg.relGateOffsetLu, Math.min(BLOCK_HOPS - 1, Math.max(0, h.length - 1))).lufs;
  }

  /** Ends the stream (a last, shorter hop counts too) and builds the profile. */
  finish(): LoudnessProfile {
    this.endHop();
    const cfg = this.cfg, hops = this.hops, H = hops.length;
    // the 400 ms block ending with each hop (the first three are shorter): mean squares per measure
    const block = (key: "k" | "iso" | "low" | "mid" | "sib") => hops.map((_, i) => {
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - BLOCK_HOPS + 1); j <= i; j++) { sum += hops[j][key]; n += hops[j].n; }
      return n ? sum / n : 0;
    });
    const k = block("k"), iso = block("iso").map((e) => e * this.isoGain), low = block("low"), mid = block("mid"), sib = block("sib");

    // integrated: only full blocks (all of them for audio shorter than one block)
    const from = Math.min(BLOCK_HOPS - 1, Math.max(0, H - 1));
    const integrated = gate(k, cfg.absGateLufs, cfg.relGateOffsetLu, from);
    const isoLufs = gate(iso, cfg.absGateLufs, cfg.relGateOffsetLu, from).lufs;
    let lowSum = 0, midSum = 0;
    for (let i = from; i < H; i++) if (k[i] > integrated.threshold) { lowSum += low[i]; midSum += mid[i]; }

    // sliding timeline with Silence Hold
    const slide = new SlidingGate(cfg.windowSeconds / HOP_SEC, cfg.absGateLufs, cfg.relGateOffsetLu, cfg.silenceHoldEnabled);
    const sliding: number[] = [], held: number[] = [];
    for (let i = 0; i < H; i++) {
      sliding.push(tenth(slide.push(k[i])));
      held.push(slide.held ? 1 : 0);
    }
    // a file is known ahead: a silent intro takes the first reading (held), rather than no reading
    const first = sliding.findIndex((v) => v > NO_READING);
    if (cfg.silenceHoldEnabled && first > 0) for (let i = 0; i < first; i++) { sliding[i] = sliding[first]; held[i] = 1; }

    const audible = (i: number) => energyToLufs(k[i]) > cfg.absGateLufs;
    const ratio = (a: number, b: number) => tenth(Math.max(-RATIO_LIMIT_DB, Math.min(RATIO_LIMIT_DB, 10 * Math.log10((a + 1e-20) / (b + 1e-20)))));
    const peakDb = (p: number) => tenth(20 * Math.log10(p));
    return {
      v: PROFILE_VERSION,
      hopSec: HOP_SEC,
      sampleRate: this.sampleRate,
      durationSec: Math.round((this.total / this.sampleRate) * 1000) / 1000,
      integratedLufs: tenth(integrated.lufs),
      isoLufs: tenth(isoLufs),
      isoPhon: tenth(this.isoPhon),
      maxTruePeakDb: peakDb(hops.reduce((m, h) => Math.max(m, h.peak), 0)),
      meanBassToMidDb: midSum > 0 ? ratio(lowSum, midSum) : NO_READING,
      frames: {
        momentary: k.map((e) => tenth(energyToLufs(e))),
        sliding,
        bassToMid: k.map((_, i) => (audible(i) ? ratio(low[i], mid[i]) : NO_READING)),
        sibToMid: k.map((_, i) => (audible(i) ? ratio(sib[i], mid[i]) : NO_READING)),
        peak: hops.map((h) => peakDb(h.peak)),
        held,
      },
    };
  }
}

/** PCM for analyze(): one array per channel (planar), or one array that is mono or interleaved (give `channels`). */
export type Pcm = Float32Array | Float32Array[];

/** Analyzes a whole song at once. For interleaved PCM pass the channel count in `channels`. */
export function analyze(pcm: Pcm, sampleRate: number, opts: AnalyzeOptions & { channels?: number } = {}): LoudnessProfile {
  const planar = Array.isArray(pcm);
  const a = new LoudnessAnalyzer(sampleRate, planar ? pcm.length : Math.max(1, opts.channels ?? 1), opts);
  if (planar) a.pushPlanar(pcm);
  else a.pushInterleaved(pcm);
  return a.finish();
}
