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
  private frame: Float64Array; // one sample per channel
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
    this.frame = new Float64Array(channels);
  }

  /** One sample per channel, in this.frame. */
  private tick() {
    const s = this.sums, f = this.frame;
    let mono = 0;
    for (let c = 0; c < this.channels; c++) {
      const x = f[c], w = this.weights[c];
      const k = this.kw[c].step(x), i = this.iso[c].step(x);
      s[0] += w * k * k;
      s[1] += w * i * i;
      this.peaks[c].push(x);
      mono += x;
    }
    mono /= this.channels;
    const lo = this.low.step(mono), mi = this.mid.step(mono), si = this.sib.step(mono);
    s[2] += lo * lo; s[3] += mi * mi; s[4] += si * si;
    if (++this.n === this.hopLen) this.endHop();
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
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < this.channels; c++) this.frame[c] = data[c][i];
      this.tick();
    }
  }

  /** Interleaved PCM (L R L R ...); a mono stream is the one-channel case. */
  pushInterleaved(data: Float32Array) {
    const ch = this.channels;
    for (let i = 0; i + ch <= data.length; i += ch) {
      for (let c = 0; c < ch; c++) this.frame[c] = data[i + c];
      this.tick();
    }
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
