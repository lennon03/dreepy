// Playback planning from a LoudnessProfile (pass 2 of the scan-ahead spec, kept simple): a gain timeline limited by
// maxDynamicSwingDb and true-peak headroom, a bass scale from the bass-to-mid timeline (spectral tilt), and the adaptive
// ISO 226 EQ of one moment (shelves + mud dip, bass scaled, boosts clamped). Pure numbers: the app's playback and a
// later offline renderer use the same code.
import type { Filter, LoudnessProfile } from "../types";
import { type LoudnessConfig } from "./config";
import { type IsoEqTable, isoEqAt } from "./fit";
import { NO_READING } from "./meter";
import { causalSmooth, zeroPhaseSmooth } from "./smooth";

export type PlanConfig = Pick<LoudnessConfig, "maxDynamicSwingDb" | "lookaheadSeconds" | "smoothingMode" | "attackMs" | "releaseMs" | "deadbandDb" | "ceilingDbtp" | "windowSeconds" | "spectralTiltEnabled" | "tiltLowDb" | "tiltHighDb" | "minBassScale">;

/** One value per profile frame. */
export interface LoudnessPlan {
  hopSec: number;
  /** The gain to apply on top of the song's static gain (0 outside maxDynamicSwingDb). */
  gainDb: number[];
  /** How much more gain the frame can take before its true peak passes the ceiling (looked at over the lookahead). */
  headroomDb: number[];
  /** The smoothed loudness plus the gain, relative to the song's integrated loudness: how far this moment sits from the average level. */
  levelDb: number[];
  /** 1 = full bass boost, down to minBassScale for bass-heavy passages (all 1 with spectral tilt off). */
  bassScale: number[];
}

const HEADROOM_MAX_DB = 24;

/** Holds the last reading through gaps (no reading), and takes the first one for a silent start. null when there is none. */
function fill(values: number[]): number[] | null {
  const first = values.findIndex((v) => v > NO_READING);
  if (first < 0) return null;
  let last = values[first];
  return values.map((v) => (v > NO_READING ? (last = v) : last));
}

/** Smallest value within +-radius frames. */
function erode(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    let m = Infinity;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) m = Math.min(m, values[j]);
    return m;
  });
}

const smooth = (values: number[], hopSec: number, cfg: PlanConfig) =>
  cfg.smoothingMode === "causal-asymmetric" ? causalSmooth(values, hopSec, cfg.attackMs, cfg.releaseMs, cfg.deadbandDb) : zeroPhaseSmooth(values, hopSec, cfg.lookaheadSeconds);

/** Bass scale for a bass-to-mid ratio: 1 below tiltLowDb, minBassScale above tiltHighDb, a smooth ramp between. */
export function bassScaleOf(bassToMidDb: number, cfg: Pick<PlanConfig, "tiltLowDb" | "tiltHighDb" | "minBassScale">): number {
  const u = Math.min(1, Math.max(0, (bassToMidDb - cfg.tiltLowDb) / Math.max(1e-6, cfg.tiltHighDb - cfg.tiltLowDb)));
  return 1 - (1 - cfg.minBassScale) * u * u * (3 - 2 * u);
}

/**
 * The plan of a song. Gain: pulls the smoothed sliding loudness towards the song's integrated loudness (quiet parts up,
 * loud parts down), at most maxDynamicSwingDb either way, and not past the true-peak headroom.
 */
export function planGain(p: LoudnessProfile, cfg: PlanConfig): LoudnessPlan {
  const hop = p.hopSec, n = p.frames.sliding.length;
  // a reading covers the window BEFORE its frame. The song is known, so take the one whose window is centred on the frame: with the
  // plain one the gain of a quiet part came seconds late and ran on into the loud part after it. Causal stays as it would be live.
  const ahead = cfg.smoothingMode === "causal-asymmetric" ? 0 : Math.round(cfg.windowSeconds / 2 / hop);
  const read = fill(p.frames.sliding), sliding = read && read.map((_, i) => read[Math.min(n - 1, i + ahead)]);
  const swing = Math.max(0, cfg.maxDynamicSwingDb);
  const radius = Math.round(cfg.lookaheadSeconds / hop);
  const headroomDb = erode(p.frames.peak.map((pk) => (pk > NO_READING ? Math.min(HEADROOM_MAX_DB, cfg.ceilingDbtp - pk) : HEADROOM_MAX_DB)), radius);
  const level = sliding ? smooth(sliding, hop, cfg) : null;
  const gainDb = Array.from({ length: n }, (_, i) => (level ? Math.max(-swing, Math.min(swing, p.integratedLufs - level[i], headroomDb[i])) : 0));
  const tilt = cfg.spectralTiltEnabled ? fill(p.frames.bassToMid) : null;
  const tiltSmooth = tilt ? zeroPhaseSmooth(tilt, hop, cfg.lookaheadSeconds) : null;
  return {
    hopSec: hop,
    gainDb,
    headroomDb,
    levelDb: gainDb.map((g, i) => (level ? level[i] - p.integratedLufs + g : 0)),
    bassScale: gainDb.map((_, i) => (tiltSmooth ? bassScaleOf(tiltSmooth[i], cfg) : 1)),
  };
}

/** A plan's value at a playback position, interpolated between frames. Frame i is the 400 ms block ending at (i + 1) * hop, so it is centred 0.2 s before that. */
export function planAt(values: number[], hopSec: number, timeSec: number): number {
  if (!values.length) return 0;
  const x = Math.min(values.length - 1, Math.max(0, (timeSec + 0.2) / hopSec - 1));
  const i = Math.floor(x);
  return values[i] + (values[Math.min(values.length - 1, i + 1)] - values[i]) * (x - i);
}

/**
 * The adaptive ISO 226 EQ for one moment: the table at `phon` (never above its reference, so nothing is cut below the
 * reference level), scaled by the compensation strength; bass boosts scaled by bassScale and clamped to maxBassBoostDb,
 * treble boosts clamped to maxTrebleBoostDb; plus the mud dip (a peaking cut, as deep as the bass boost is large).
 */
export function isoEqFor(table: IsoEqTable, phon: number, bassScale: number, cfg: Pick<LoudnessConfig, "compensationStrength" | "maxBassBoostDb" | "maxTrebleBoostDb" | "mudDipFreqHz" | "mudDipMaxDb">): Filter[] {
  const bands = isoEqAt(table, Math.min(phon, table.refPhon), cfg.compensationStrength).map((f) => {
    const g = f.gainDb, low = f.freq < 300;
    return { ...f, gainDb: g <= 0 ? g : low ? Math.min(g * bassScale, cfg.maxBassBoostDb) : Math.min(g, cfg.maxTrebleBoostDb) };
  });
  const bass = Math.max(0, ...bands.filter((f) => f.freq < 300).map((f) => f.gainDb));
  const dip = cfg.maxBassBoostDb > 0 ? cfg.mudDipMaxDb * Math.min(1, bass / cfg.maxBassBoostDb) : 0;
  return [...bands, { freq: cfg.mudDipFreqHz, q: 1, gainDb: Math.round(dip * 100) / 100 }];
}
