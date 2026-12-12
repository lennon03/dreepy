import type { Settings, VolumeGroup, PresetId, Filter } from "./types";

export const PLAYER_MIN_DB = -60;
/** Every launch starts at or below this, whatever was saved. The DAC sits at 100%. */
export const START_MAX_PLAYER_DB = -40;
export const REFERENCE_LUFS = -18;

export const PRESETS: Record<Exclude<PresetId, "custom">, { name: string; note: string; groups: VolumeGroup[] }> = {
  "airpods-pro-3": {
    name: "AirPods Pro 3",
    note: "Apple's fitted powers: bass 1.41, treble 1.13",
    groups: [
      { id: "bass", name: "Bass", curve: "power", power: 1.41, fullAtDb: 18, filters: [{ freq: 31, q: 0.36, gainDb: 9.7 }] },
      { id: "treble", name: "Treble", curve: "power", power: 1.13, fullAtDb: 18, filters: [{ freq: 9100, q: 1.5, gainDb: 6 }] },
    ],
  },
  "iso226-2003": {
    name: "Hearing standard",
    note: "ISO 226:2003, 80 phon reference",
    groups: [
      { id: "bass", name: "Bass", curve: "steady", power: 1, fullAtDb: 30, filters: [{ freq: 20, q: 0.52, gainDb: 12.8 }, { freq: 89, q: 0.32, gainDb: 7.2 }] },
      { id: "upper-mids", name: "Upper mids", curve: "steady", power: 1, fullAtDb: 30, filters: [{ freq: 3749, q: 0.3, gainDb: -1.4 }] },
      { id: "treble", name: "Treble", curve: "steady", power: 1, fullAtDb: 30, filters: [{ freq: 12359, q: 1.44, gainDb: 5.3 }] },
    ],
  },
};

export const DEFAULT_FIXED: Filter[] = [
  { freq: 450, q: 0.7, gainDb: 2 },
  { freq: 2600, q: 3, gainDb: -1 },
  { freq: 7000, q: 1.5, gainDb: -3 },
];

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  eqEnabled: true,
  fixedEnabled: true,
  volumeEqEnabled: true,
  preset: "airpods-pro-3",
  groups: structuredClone(PRESETS["airpods-pro-3"].groups),
  fixedFilters: structuredClone(DEFAULT_FIXED),
  setByEar: null,
  hearingRange: null,
  levelUnit: "percent",
  gear: {
    iemCurveId: "kasier",
    targetCurveId: "iem-df-tilt-0.4-bass-8",
    sensitivityDb: 121,
    dacVrms: 4.1,
    dacVolumeDb: 0,
    flatAtDb: 80,
    trimDb: 0,
  },
  replayGainMode: "track",
  preampDb: 0,
  untaggedLoudnessDb: -10,
  untaggedGainDb: -8, // -10 - 8 = -18, the same total as a tagged song
  playerVolumeDb: START_MAX_PLAYER_DB,
};
