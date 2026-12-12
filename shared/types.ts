// Shared contract between server, audio core, player UI and EQ page. See ARCHITECTURE.md.
// Every level and gain is in dB unless the name says otherwise.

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
  /** Measured loudness, known only for songs tagged from this app. */
  loudnessLufs?: number | null;
  /** Clipping protection held this song's gain back, so it plays below the reference. */
  capped?: boolean;
}
export interface ReplayGainStatus {
  available: boolean; // rsgain was found
  untagged: number; // songs without a track gain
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
export type CurveKind = "power" | "steady" | "fast";
export interface VolumeGroup {
  id: string; // "bass", "treble", "upper-mids", or a generated id
  name: string;
  curve: CurveKind;
  power: number; // used by "power", and kept when another curve is picked
  fullAtDb: number; // dB below flat where the boost is full
  filters: Filter[];
}
/** A saved EQ: its volume groups, fixed filters and Set by ear. */
export interface EqProfile { id: string; name: string; groups: VolumeGroup[]; fixedFilters: Filter[]; setByEar: SetByEar | null }

/** Set by ear. Boosts are per group id, in dB of the group's largest filter; the others scale with it. */
export interface EarPoint { levelDb: number; boosts: Record<string, number> }
export interface SetByEar {
  enabled: boolean;
  quiet: EarPoint;
  loud: EarPoint;
  powers: Record<string, number>;
}

export type FlatAtMode = "high" | "max" | "custom";
export interface Gear {
  iemCurveId: string;
  targetCurveId: string;
  sensitivityDb: number; // dB SPL at 1 Vrms
  dacVrms: number;
  dacVolumeDb: number;
  flatAtDb: number; // the custom value
  flatAtMode?: FlatAtMode; // where "flat at" comes from; no value = custom
  trimDb: number;
}

/** The quietest and loudest level at the ear the user listens at, measured with the test song. */
/** maxDb is also the volume cap. minDb is null when the quietest level was skipped. */
/** The three markers in between are optional, and only shown. */
export interface HearingRange { minDb: number | null; lowDb?: number | null; midDb?: number | null; highDb?: number | null; maxDb: number }
export type LevelUnit = "percent" | "db";

export type ReplayGainMode = "off" | "track" | "album";
export interface Settings {
  version: 1;
  eqEnabled: boolean; // master switch
  fixedEnabled: boolean;
  volumeEqEnabled: boolean;
  profiles: EqProfile[]; // the active one's saved entry may be behind; groups etc. below are what is used
  profileId: string;
  groups: VolumeGroup[];
  fixedFilters: Filter[];
  setByEar: SetByEar | null;
  hearingRange: HearingRange | null;
  levelUnit: LevelUnit; // "percent" needs a hearingRange, else dB is shown
  volumeWarnPercent: number; // warn when the system volume is at or above this
  gear: Gear;
  replayGainMode: ReplayGainMode;
  preampDb: number;
  untaggedLoudnessDb: number; // assumed loudness of a song without a tag
  untaggedGainDb: number; // gain applied to a song without a tag
  playerVolumeDb: number; // PLAYER_MIN_DB..0; PLAYER_MIN_DB means muted
}

export interface CurveInfo { id: string; name: string; kind: "iem" | "target"; builtIn: boolean }
export interface CurveData extends CurveInfo { points: [freqHz: number, db: number][] }

// ---------- The math (README "The math"), implemented once in shared/math.ts ----------
export interface LevelInput {
  settings: Settings;
  windowsVolumeDb: number;
  /** null when nothing is loaded: treated like an untagged song. */
  track: Pick<Track, "trackGainDb" | "albumGainDb" | "loudnessLufs"> | null;
  sampleRate: number;
  noCap?: boolean; // leave the volume cap out: while the range is measured, and for what-if levels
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
  clipCutDb: number; // <= 0
  finalLevelDb: number; // levelDb + clipCutDb
  capCutDb: number; // <= 0, cut that holds the level at the range's loudest
}

// ---------- WebSocket /ws, server to client ----------
export type ServerMessage =
  | { type: "windowsVolume"; volume: WindowsVolume } // on connect, then only on change
  | { type: "scan"; status: ScanStatus } // library changed when running goes false
  | { type: "curves" };
