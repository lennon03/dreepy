// Shared contract between server, audio core, player UI and EQ page. See ARCHITECTURE.md.
// Every level and gain is in dB unless the name says otherwise.

import type { GlobalStatus } from "./global";
import type { SpatialRender } from "./openjoc";

// ---------- Library ----------
export interface Track {
  id: number;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  trackNo: number | null;
  discNo: number | null;
  year: number | null;
  genre: string | null;
  durationSec: number;
  /** Normalised to the -18 LUFS reference (R128 tags already converted). null = no tag. */
  trackGainDb: number | null;
  albumGainDb: number | null;
  hasArt: boolean;
  format: string; // "flac", "mp3", ...
  addedAt: number; // epoch ms
  /** undefined: not read yet (a song scanned before composers were). */
  composer?: string | null;
  /** The folder it is in, from the added folder's name. */
  dir?: string;
  plays?: number;
  playedAt?: number; // epoch ms
  /**
   * The song's true peak (4x oversampled) in dBFS, null when not known; above 0 for some lossy songs. From the tags
   * where the gain is from the tags. For an Atmos song it is the peak of the render in `spatialRender`.
   */
  peakDb?: number | null;
  /** Measured loudness, known only for songs the app measured. */
  loudnessLufs?: number | null;
  /** Clipping protection held this song's gain back, so it plays below the reference. */
  capped?: boolean;
  /** The file is E-AC-3 (Atmos), so it is decoded by OpenJOC. */
  spatial?: boolean;
  /** How the gain of a spatial song was measured: binaural with a head model, or the stereo downmix. */
  spatialRender?: SpatialRender;
}
export interface ReplayGainStatus {
  missing: number; // songs without a track gain
  running: boolean; done: number; total: number;
  failed: string[];
}
export interface Folder { id: number; path: string }
export interface Playlist { id: number; name: string; trackIds: number[] }
export interface ScanStatus { running: boolean; done: number; total: number; error: string | null }

// ---------- System volume (named for Windows, the first platform; used for all) ----------
export interface WindowsVolume {
  /** false when the volume could not be read: assume db = 0 (the loudest case, so no boost). */
  available: boolean;
  db: number;
  scalar: number; // 0..1
  muted: boolean;
  minDb: number;
  maxDb: number;
}

// ---------- EQ ----------
/** RBJ filter: peaking, or a low / high shelf with Q ("LSQ" / "HSQ"). No type means peaking. */
export type FilterType = "lsq" | "hsq";
export interface Filter { freq: number; q: number; gainDb: number; type?: FilterType; enabled?: boolean } // enabled: false = bypassed
/** gainDb is the gain at full boost. */
/** The boost curve types; all but the first three after RawAccel's acceleration styles (shared/boostcurves.ts). */
export type CurveKind = "power" | "steady" | "fast" | "linear" | "classic" | "natural" | "synchronous" | "jump" | "lut";
/** A curve's own values, u being the share of the way from flat to Full at (shared/boostcurves.ts). The exponent is stored in `power`. */
export interface CurveParams {
  exponent?: number; offset?: number; outOffset?: number; decay?: number; center?: number; gamma?: number; smooth?: number; threshold?: number;
  lut?: [u: number, factor: number][]; // look up table
}
export interface VolumeGroup {
  id: string; // "bass", "treble", "upper-mids", or a generated id
  name: string;
  curve: CurveKind;
  power: number; // the exponent of "power" and "classic", and kept when another curve is picked
  params?: CurveParams; // the other values of the curve, when they are not the defaults
  fullAtDb: number; // dB below flat where the boost is full; the fallback for the two below
  fullAtLevelDb?: number; // the boost is full at this level (below flat), typed by the user
  fullAtMarker?: string; // the boost is full at this marker (below flat)
  filters: Filter[];
  enabled?: boolean; // false = the whole group is off
}

/** One point of a Set by ear result: the level at the ear (the marker's) and the boost chosen per group id, in dB of the group's largest filter. */
export interface EarPoint { levelDb: number; marker?: string; name: string; boosts: Record<string, number> }
/** A saved Set by ear result: 2 to 20 points, quietest first. `names` are the group names at the time, so a result still reads when the group is gone. */
export interface EarResult { id: string; name?: string; at: number; song: string; names: Record<string, string>; points: EarPoint[] }

export type GearKind = "iem" | "headphones" | "speakers";
export interface Gear {
  kind: GearKind; // what the user listens on; only changes how the app names it
  iemCurveId: string;
  targetCurveId: string;
  startingGainDb: number; // the most the gear can reach: max theoretical level in dB SPL (sensitivity + amp output at full volume)
  estimated?: boolean; // the exact sensitivity and amp output are not known: 90 dB at the system volume warning
  maxFrom?: "specs" | "db"; // how the max level is set: from the sensitivity and amp output, or typed in as dB
  sensitivityDb?: number; // dB/Vrms, for maxFrom "specs"
  ampVrms?: number; // the amp's output at full volume, Vrms, for maxFrom "specs"
  flatAtDb: number; // the custom value
  flatAtMarker?: string; // id of a marker; absent or unknown = flatAtDb
  unknown: boolean; // the starting gain is not known: referenceDb stands for it, once set up
  referenceDb: number | null; // the level the gear adds in that mode; null = not set up yet
  comfortDb: number; // the level of the user's loudest comfortable volume, an assumption (50..110)
  /** Set once the user said what loud is (shared/loud.ts): what it takes to go back, and the system volume it was said at. */
  loud?: { systemDb: number | null; gainDb: number; shiftDb: number; borrowed?: boolean };
  /** Estimated only because the system volume is not read: the exact specs come back when it is (shared/mode.ts syncGear). */
  exactLater?: boolean;
}

/** A level at the ear the user marked, measured with their own music or the test song. */
export interface Marker { id: string; name: string; db: number }
/** What a profile holds: the sound, and the headphones it is for with their level estimate, markers, limit and "your loud". */
export interface ProfileContent {
  groups: VolumeGroup[];
  fixedFilters: Filter[];
  gear: Gear;
  markers: Marker[];
  volumeWarnPercent: number;
  preampDb: number;
  boostAmount?: number;
  volumeEqEnabled: boolean;
  fixedEnabled: boolean;
}
export interface Profile extends ProfileContent { id: string; name: string }
export type LevelUnit = "percent" | "db";

export interface Settings {
  version: 1;
  eqEnabled: boolean; // no switch any more: always true (cleanSettings). The extension's math still reads it
  roomOff?: boolean; // the room file has yet to be switched off, once
  fixedEnabled: boolean;
  volumeEqEnabled: boolean;
  /** The share of the groups' boost while the Magic finder's change comes in, 0..1. Never kept (cleanSettings). */
  boostEase?: number;
  /** An older version's one knob over all volume groups: their boost times this. 1 once folded into the gains (foldAmount). */
  boostAmount?: number;
  profiles: Profile[]; // the active one's saved entry may be behind; the values of ProfileContent below are what is used
  profileId: string;
  groups: VolumeGroup[];
  fixedFilters: Filter[];
  earResults: EarResult[]; // Set by ear results, newest first, at most 30
  markers: Marker[];
  levelUnit: LevelUnit; // kept so stored settings stay valid; the UI no longer reads it (levels always show in %)
  volumeWarnPercent: number; // warn when the system volume is at or above this
  lowMarginDb: number; // how far the graphs and the preview slider go below the quietest marker (0..40)
  gear: Gear;
  preampDb: number;
  abIds: number[]; // track ids to A/B while configuring (max 12), in order
  playerVolumeDb: number; // PLAYER_MIN_DB..0; PLAYER_MIN_DB means muted
  magicRefDb?: number; // Magic value finder: the level whose bass and treble are kept (shared/magic.ts); absent = 75
  /** Experimental adaptive ISO 226 loudness (shared/loudness/). Absent = off. */
  loudnessLab?: LoudnessLab;
  /** How Atmos (E-AC-3 JOC) songs play: headphones with a head model, or stereo (shared/spatial/config.ts). Absent or unknown = binaural-dreepy. */
  spatialMode?: SpatialRender;
}

/**
 * Experimental: what the scan-ahead loudness profile of a song does during playback (shared/loudness/, roadmap.txt).
 * off; iso-static: the gain from the ISO 226-weighted loudness instead of LUFS; dynamic: plus a slow gain that levels quiet
 * and loud parts (at most maxSwingDb); hybrid: dynamic, and an adaptive ISO 226 EQ instead of the volume groups.
 */
export type LoudnessLabMode = "off" | "iso-static" | "dynamic" | "hybrid";
export interface LoudnessLab {
  mode: LoudnessLabMode;
  strength: number; // 0..1.25, share of the ISO 226 difference that is applied
  maxSwingDb: number; // 0..12
  smoothing: "zero-phase" | "predictive-attack" | "causal";
  lookaheadSec: number; // 0.2..5
  eqTopology: "musical-3band" | "iso-fitted-6band";
  spectralTilt: boolean; // less bass boost for bass-heavy passages
  minBassScale: number; // 0..1
}

/**
 * Scan-ahead analysis of one song (shared/loudness/analyze.ts): one frame every hopSec, rounded to 0.1 dB.
 * Frame i is the 400 ms block ending at (i + 1) * hopSec (the first three are shorter); peak is the true peak of its last hop.
 */
export interface LoudnessProfile {
  v: number; // analysis version
  hopSec: number;
  sampleRate: number;
  durationSec: number;
  integratedLufs: number; // BS.1770, our own meter
  isoLufs: number; // the same blocks and gates with ISO 226 weighting at isoPhon, shifted so pink noise reads as with K-weighting
  isoPhon: number;
  maxTruePeakDb: number;
  meanBassToMidDb: number;
  /**
   * Per frame; -99 stands for no reading (silence). sliding: gated LUFS over the last windowSeconds. held: 1 while the
   * sliding reading is frozen by Silence Hold (also a silent intro, which takes the first reading).
   */
  frames: { momentary: number[]; sliding: number[]; bassToMid: number[]; sibToMid: number[]; peak: number[]; held: number[] };
}

export interface CurveInfo { id: string; name: string; kind: "iem" | "target"; builtIn: boolean }
export interface CurveData extends CurveInfo { points: [freqHz: number, db: number][] }

// ---------- The math (roadmap.txt "The math"), implemented once in shared/math.ts ----------
export interface LevelInput {
  settings: Settings;
  windowsVolumeDb: number;
  /** null when nothing is loaded: treated like a song without a gain. */
  track: Pick<Track, "trackGainDb" | "loudnessLufs"> | null;
  sampleRate: number;
  silent?: boolean; // the system volume is over the warning: the sound is cut
  peakDb?: number | null; // the song's true peak, dBFS; unknown: 0
  noCap?: boolean; // leave the volume cap out: while a marker is measured, and for what-if levels
  dacDb?: number; // a DAC's own volume after the whole chain: moves the level (and so the boost), never the volume cap
}
export interface LevelRow { id: string; label: string; db: number }
export interface GroupResult {
  id: string;
  name: string;
  curve: CurveKind;
  power: number;
  u: number;
  shaped: number; // curve(u), 0..1
  boostDb: number; // gain of the group's largest filter
  filters: Filter[]; // with the gain to use now
}
export interface MathResult {
  rows: LevelRow[]; // step 1 without the clip cut; they add up to levelDb
  levelDb: number;
  belowFlatDb: number; // d
  groups: GroupResult[];
  fixed: Filter[]; // [] when switched off
  replayGainDb: number; // applied, preamp included (also when ReplayGain is off)
  playerVolumeDb: number;
  peakBoostDb: number; // highest point of the combined response, >= 0
  clipCutDb: number; // <= 0, cut still needed after capCutDb so the boosts do not clip
  finalLevelDb: number; // levelDb (the volume cap is in it) + clipCutDb
  silent: boolean; // the sound is cut (system volume over the warning)
  capCutDb: number; // <= 0, cut that holds the level at the volume cap (the system volume warning)
}

// ---------- WebSocket /ws, server to client ----------
export type ServerMessage =
  | { type: "windowsVolume"; volume: WindowsVolume } // on connect, then only on change
  | { type: "scan"; status: ScanStatus } // library changed when running goes false
  | { type: "curves" }
  | { type: "settings"; settings: unknown } // another window of the app saved these
  | { type: "global"; status: GlobalStatus | null }; // from the helper (also through the app and the extension): on connect, then on change (at most twice a second); null: the helper is gone
