// Gain modes: High, Mid, Low or a custom gain. The gain is one value, the EQ preamp (settings.preampDb); a mode only sets it.
// The reference: with the player at 100% (0 dB) and a song at the reference loudness, High is LOUD_DB at the ear,
// Mid and Low are 10 and 20 dB below. "Make it loud" (calibrateLoud) sets that scale from the gain the user found loud.
// Pure functions on settings, for the web version now and the desktop app later.
import { REFERENCE_LUFS } from "./defaults";
import { calibrate } from "./gear";
import { computeLevel } from "./math";
import type { Settings } from "./types";

/** The level of High at 100%: the user's "loud". */
export const LOUD_DB = 90;
/** The gain range offered (the preamp is valid from -30 to 30; above about 0 the clip cut takes it back). */
export const GAIN_MIN_DB = -30;
export const GAIN_MAX_DB = 6;

export type GainMode = "high" | "mid" | "low" | "custom";
export const GAIN_MODES: readonly { id: Exclude<GainMode, "custom">; label: string; belowDb: number }[] = [
  { id: "high", label: "High", belowDb: 0 },
  { id: "mid", label: "Mid", belowDb: 10 },
  { id: "low", label: "Low", belowDb: 20 },
];

const r1 = (x: number) => Math.round(x * 10) / 10;
const clampGain = (x: number) => Math.min(GAIN_MAX_DB, Math.max(GAIN_MIN_DB, x));

/** The level at the ear of a song at the reference loudness, with the player at 100% and the gain as it is (no cap). */
export function loudLevelDb(s: Settings, systemDb = 0): number {
  return computeLevel({
    settings: { ...s, playerVolumeDb: 0 }, windowsVolumeDb: systemDb, noCap: true, sampleRate: 48000,
    track: { trackGainDb: 0, loudnessLufs: REFERENCE_LUFS },
  }).levelDb;
}

/** Desktop sets this: the modes are then plain preamp steps (High 0 dB, Mid -10, Low -20), not tied to "Make it loud". */
export const gainScale = { fixed: false };

/** The gain of a mode, in the range offered. */
export function modeGainDb(s: Settings, mode: Exclude<GainMode, "custom">, systemDb = 0): number {
  if (gainScale.fixed) return -GAIN_MODES.find((m) => m.id === mode)!.belowDb;
  const below = GAIN_MODES.find((m) => m.id === mode)!.belowDb;
  return clampGain(r1(s.preampDb + LOUD_DB - below - loudLevelDb(s, systemDb)));
}

/** The mode the gain is at now; "custom" when it is at none of them. */
export function gainModeOf(s: Settings, systemDb = 0): GainMode {
  return GAIN_MODES.find((m) => Math.abs(modeGainDb(s, m.id, systemDb) - s.preampDb) < 0.05)?.id ?? "custom";
}

export function setGainMode(s: Settings, mode: Exclude<GainMode, "custom">, systemDb = 0) {
  s.preampDb = modeGainDb(s, mode, systemDb);
}

export function setGain(s: Settings, db: number) {
  s.preampDb = clampGain(r1(db));
}

/** "Make it loud": the gain now is the user's loud. The level scale is set so it is LOUD_DB at 100% (the loudest marker, the cap, moves there), so it becomes High. Flat at follows that loudest marker: no boost from the loud level up. */
export function calibrateLoud(s: Settings, systemDb = 0) {
  s.gear.comfortDb = LOUD_DB;
  calibrate(s, loudLevelDb(s, systemDb));
  const cap = s.markers.reduce<(typeof s.markers)[number] | undefined>((a, m) => (!a || m.db > a.db ? m : a), undefined);
  if (cap) s.gear.flatAtMarker = cap.id;
}
