// Settings of the adaptive ISO 226 loudness core (docs/specs/*handoff_spec.txt, section 5), with the spec defaults.
// One config for both users: the app's scan-ahead playback (FILE_DEFAULTS) and the Chrome extension (LIVE_DEFAULTS).
// Pure data, no I/O. Values the code does not use yet are marked TODO where they are read.
import type { LoudnessLab, Settings } from "../types";

export type GainStrategy = "static-loudness-gain" | "predictive-dynamic-gain" | "hybrid-gain-plus-adaptive-eq";
export type SmoothingMode = "zero-phase-bidirectional" | "predictive-attack-ramp" | "causal-asymmetric";
export type EqTopology = "parametric-musical-3band" | "parametric-iso-fitted-6band" | "fir-linear-phase" | "fir-minimum-phase" | "none";
export type TrebleGuardMode = "raw-iso" | "air-shifted" | "sibilance-aware";
export type PeakProtection = "prevent-clipping" | "allow-limiting";
export type MeteringStrategy = "sliding-gated-lufs" | "hybrid-dual-window" | "simple-weighted-rms";
export type LevelMode = "digital-calibrated" | "extension-master-volume" | "dom-media-sync";

export interface LoudnessConfig {
  // gain
  gainStrategy: GainStrategy;
  targetLufs: number; // -24..-8
  peakProtection: PeakProtection;
  maxDynamicSwingDb: number; // 0..12
  // metering
  meteringStrategy: MeteringStrategy;
  windowSeconds: number; // 3..30
  absGateLufs: number; // -70..-45
  relGateOffsetLu: number; // -15..-6
  silenceHoldEnabled: boolean;
  // smoothing
  smoothingMode: SmoothingMode;
  lookaheadSeconds: number; // 0.2..5
  attackMs: number; // 100..2000
  releaseMs: number; // 500..8000
  deadbandDb: number; // 0..1.5
  // ISO 226
  compensationStrength: number; // 0..1.25 (the spec's 0..125 %)
  referencePhon: number; // 70..90
  referenceLufs: number; // -24..-8, the extension's digital-calibrated mapping
  listeningOffsetDb: number; // -40..+10
  levelMode: LevelMode;
  extensionVolumeDb: number; // extension-master-volume
  // EQ
  eqTopology: EqTopology;
  maxBassBoostDb: number; // 0..15
  maxTrebleBoostDb: number; // 0..8
  // bass cleanup
  subSonicHpfHz: number; // 0 = off, 20..40
  mudDipFreqHz: number; // 140..260
  mudDipMaxDb: number; // -4..0
  spectralTiltEnabled: boolean;
  tiltLowDb: number; // -6..+2
  tiltHighDb: number; // +2..+12
  minBassScale: number; // 0..1
  dynamicBassCeilingEnabled: boolean; // TODO: split-band LR4 compressor, not built
  // treble and output
  trebleGuardMode: TrebleGuardMode;
  ceilingDbtp: number; // -3..-0.1
}

/** The scan-ahead spec's defaults (music files). */
export const FILE_DEFAULTS: LoudnessConfig = {
  gainStrategy: "hybrid-gain-plus-adaptive-eq",
  targetLufs: -14,
  peakProtection: "allow-limiting",
  maxDynamicSwingDb: 3.5,
  meteringStrategy: "sliding-gated-lufs",
  windowSeconds: 10,
  absGateLufs: -70,
  relGateOffsetLu: -10,
  silenceHoldEnabled: true,
  smoothingMode: "zero-phase-bidirectional",
  lookaheadSeconds: 1.5,
  attackMs: 500,
  releaseMs: 2500,
  deadbandDb: 0.3,
  compensationStrength: 0.85,
  referencePhon: 80,
  referenceLufs: -14,
  listeningOffsetDb: -12,
  levelMode: "digital-calibrated",
  extensionVolumeDb: 0,
  eqTopology: "parametric-iso-fitted-6band",
  maxBassBoostDb: 10,
  maxTrebleBoostDb: 4.5,
  subSonicHpfHz: 28,
  mudDipFreqHz: 200,
  mudDipMaxDb: -2,
  spectralTiltEnabled: true,
  tiltLowDb: -2,
  tiltHighDb: 6,
  minBassScale: 0.35,
  dynamicBassCeilingEnabled: false,
  trebleGuardMode: "air-shifted",
  ceilingDbtp: -1,
};

/** The extension spec's defaults (live streams): a higher noise gate and the 3-band EQ. */
export const LIVE_DEFAULTS: LoudnessConfig = { ...FILE_DEFAULTS, absGateLufs: -60, eqTopology: "parametric-musical-3band" };

/** The extension's built-in presets (its spec, section 5), as changes to LIVE_DEFAULTS. */
export const LIVE_PRESETS: Record<string, { name: string; patch: Partial<LoudnessConfig> }> = {
  speech: { name: "Livestream speech", patch: { eqTopology: "parametric-musical-3band", absGateLufs: -58, mudDipMaxDb: -2.5, spectralTiltEnabled: true, trebleGuardMode: "air-shifted", compensationStrength: 0.8 } },
  music: { name: "Balanced music / anti-boom", patch: { minBassScale: 0.3, windowSeconds: 12, compensationStrength: 0.85 } }, // spec: 6-band + bass ceiling (not in the worklet yet)
  night: { name: "Late-night whisper", patch: { listeningOffsetDb: -24, maxBassBoostDb: 12, releaseMs: 3500 } },
  reference: { name: "ISO 226 reference", patch: { mudDipMaxDb: 0, spectralTiltEnabled: false, trebleGuardMode: "raw-iso", compensationStrength: 1 } },
};

// ---------- The app's setting (Settings.loudnessLab) ----------
export const LAB_MODES = ["off", "iso-static", "dynamic", "hybrid"] as const;
export const LAB_SMOOTHING = ["zero-phase", "predictive-attack", "causal"] as const;
export const LAB_TOPOLOGIES = ["musical-3band", "iso-fitted-6band"] as const;

export const DEFAULT_LOUDNESS_LAB: LoudnessLab = {
  mode: "off",
  strength: FILE_DEFAULTS.compensationStrength,
  maxSwingDb: FILE_DEFAULTS.maxDynamicSwingDb,
  smoothing: "zero-phase",
  lookaheadSec: FILE_DEFAULTS.lookaheadSeconds,
  eqTopology: "musical-3band",
  spectralTilt: true,
  minBassScale: FILE_DEFAULTS.minBassScale,
};

/** A saved loudnessLab made safe: anything that is not an object, or has no valid mode, is off (undefined); bad or missing values take the defaults, numbers are clamped. */
export function cleanLab(x: unknown): LoudnessLab | undefined {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return undefined;
  const o = x as Record<string, unknown>, d = DEFAULT_LOUDNESS_LAB;
  if (!(LAB_MODES as readonly unknown[]).includes(o.mode)) return undefined;
  const num = (v: unknown, fallback: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  const pick = <T extends string>(v: unknown, all: readonly T[], fallback: T): T => ((all as readonly unknown[]).includes(v) ? (v as T) : fallback);
  return {
    mode: o.mode as LoudnessLab["mode"],
    strength: num(o.strength, d.strength, 0, 1.25),
    maxSwingDb: num(o.maxSwingDb, d.maxSwingDb, 0, 12),
    smoothing: pick(o.smoothing, LAB_SMOOTHING, d.smoothing),
    lookaheadSec: num(o.lookaheadSec, d.lookaheadSec, 0.2, 5),
    eqTopology: pick(o.eqTopology, LAB_TOPOLOGIES, d.eqTopology),
    spectralTilt: typeof o.spectralTilt === "boolean" ? o.spectralTilt : d.spectralTilt,
    minBassScale: num(o.minBassScale, d.minBassScale, 0, 1),
  };
}

/**
 * The lab as it applies now, or undefined when it does nothing: its mode is off, or `eqEnabled` is (only settings not yet cleaned).
 * Hybrid's EQ stands in for the volume boost, so with the volume boost off only its gain is left (dynamic).
 */
export function activeLab(s: Pick<Settings, "loudnessLab" | "eqEnabled" | "volumeEqEnabled">): LoudnessLab | undefined {
  const lab = cleanLab(s.loudnessLab);
  if (!lab || lab.mode === "off" || !s.eqEnabled) return undefined;
  return lab.mode === "hybrid" && !s.volumeEqEnabled ? { ...lab, mode: "dynamic" } : lab;
}

/** The app's few settings as a full core config. */
export function labConfig(lab: LoudnessLab | undefined): LoudnessConfig {
  const l = { ...DEFAULT_LOUDNESS_LAB, ...(lab ?? {}) };
  const smoothing: Record<LoudnessLab["smoothing"], SmoothingMode> = { "zero-phase": "zero-phase-bidirectional", "predictive-attack": "predictive-attack-ramp", causal: "causal-asymmetric" };
  return {
    ...FILE_DEFAULTS,
    compensationStrength: l.strength,
    maxDynamicSwingDb: l.maxSwingDb,
    smoothingMode: smoothing[l.smoothing] ?? "zero-phase-bidirectional",
    lookaheadSeconds: l.lookaheadSec,
    eqTopology: l.eqTopology === "iso-fitted-6band" ? "parametric-iso-fitted-6band" : "parametric-musical-3band",
    spectralTiltEnabled: l.spectralTilt,
    minBassScale: l.minBassScale,
  };
}
