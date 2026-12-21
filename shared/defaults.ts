import type { Gear, Settings, VolumeGroup, Filter, Marker } from "./types";

export const PLAYER_MIN_DB = -60;
/** Every launch starts at or below this, whatever was saved. The DAC sits at 100%. */
export const START_MAX_PLAYER_DB = 0; // the player starts at full volume: loudness is set by the preamp, the gear and the volume cap
export const REFERENCE_LUFS = -18;
/** Gear without exact specs: the level at the ear, in dB, when the system volume is at the warning. */
export const ESTIMATED_WARN_DB = 90;
/** Used only when a song could not be measured, so a song has no gain: assumed loudness and the gain applied (-10 - 8 = -18). */
export const FALLBACK_LOUDNESS = -10;
export const FALLBACK_GAIN_DB = -8;

/** Id of the built-in profile: always there, never changed (an edit is saved in a new profile). */
export const BUILTIN_ID = "app3";
/** The first profile: Apple's fitted powers for the AirPods Pro 3 (bass 1.41, treble 1.13). */
/** Name of the built-in profile. */
export const DEFAULT_PROFILE_NAME = "Roughly AirPods Pro 3";
export const DEFAULT_GROUPS: VolumeGroup[] = [
  { id: "bass", name: "Bass", curve: "power", power: 1.41, fullAtDb: 18, filters: [{ freq: 31, q: 0.36, gainDb: 9.7 }] },
  { id: "treble", name: "Treble", curve: "power", power: 1.13, fullAtDb: 18, filters: [{ freq: 9100, q: 1.5, gainDb: 6 }] },
];

export const DEFAULT_FIXED: Filter[] = [
  { freq: 450, q: 0.7, gainDb: 2 },
  { freq: 2600, q: 3, gainDb: -1 },
  { freq: 7000, q: 1.5, gainDb: -3 },
];

/** The quietest level you can barely hear: the graphs start here. A guess until measured. */
export const ZERO_MARKER: Marker = { id: "zero", name: "Absolute zero", db: 40 };

export const DEFAULT_MARKERS: Marker[] = [
  ZERO_MARKER,
  { id: "low", name: "Low", db: 54 },
  { id: "high", name: "High", db: 62 },
  { id: "max", name: "Dangerously high", db: 67 },
];

export const DEFAULT_GEAR: Gear = {
  kind: "iem",
  iemCurveId: "kasier",
  targetCurveId: "iem-df-tilt-0.4-bass-8",
  startingGainDb: 133.3, // Kasier (121 dB/Vrms) on a Dawn 2 (4.1 Vrms): 121 + 20 log10(4.1)
  estimated: false,
  maxFrom: "specs",
  sensitivityDb: 121,
  ampVrms: 4.1,
  flatAtDb: 80,
  flatAtMarker: "max",
  unknown: false,
  referenceDb: null,
  comfortDb: 80,
};

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  eqEnabled: true,
  fixedEnabled: true,
  volumeEqEnabled: true,
  profiles: [{ id: BUILTIN_ID, name: DEFAULT_PROFILE_NAME, groups: structuredClone(DEFAULT_GROUPS), fixedFilters: structuredClone(DEFAULT_FIXED) }],
  profileId: BUILTIN_ID,
  groups: structuredClone(DEFAULT_GROUPS),
  fixedFilters: structuredClone(DEFAULT_FIXED),
  earResults: [],
  abIds: [],
  gearProfiles: [{ id: "gear1", name: "My gear", gear: structuredClone(DEFAULT_GEAR), markers: structuredClone(DEFAULT_MARKERS), volumeWarnPercent: 60 }],
  gearProfileId: "gear1",
  markers: structuredClone(DEFAULT_MARKERS),
  levelUnit: "db",
  lowMarginDb: 0,
  volumeWarnPercent: 60,
  gear: structuredClone(DEFAULT_GEAR),
  preampDb: 0,
  playerVolumeDb: START_MAX_PLAYER_DB,
  spatialMode: "binaural-dreepy",
};
