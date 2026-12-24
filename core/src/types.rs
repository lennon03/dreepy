//! The data the apps and the core share. The JSON names are those of the web version (`shared/types.ts`), so settings saved
//! or exported by it can be read. Every level and gain is in dB unless the name says otherwise.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

fn yes() -> bool {
    true
}
fn is_yes(v: &bool) -> bool {
    *v
}
fn is_no(v: &bool) -> bool {
    !*v
}

/// RBJ low or high shelf with Q. A filter without one is peaking.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "lowercase")]
pub enum FilterType {
    Lsq,
    Hsq,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, uniffi::Record)]
pub struct Filter {
    pub freq: f64,
    pub q: f64,
    #[serde(rename = "gainDb")]
    pub gain_db: f64,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub kind: Option<FilterType>,
    /// false = bypassed
    #[serde(default = "yes", skip_serializing_if = "is_yes")]
    #[uniffi(default = true)]
    pub enabled: bool,
}

/// The boost curve types (`curves` module).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "lowercase")]
pub enum CurveKind {
    #[default]
    Power,
    Steady,
    Fast,
    Linear,
    Classic,
    Natural,
    Synchronous,
    Jump,
    Lut,
}

/// One point of a look up table curve: `u` is the share of the way to Full at, `factor` the share of the max gain.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(from = "(f64, f64)", into = "(f64, f64)")]
pub struct LutPoint {
    pub u: f64,
    pub factor: f64,
}
impl From<(f64, f64)> for LutPoint {
    fn from((u, factor): (f64, f64)) -> Self {
        Self { u, factor }
    }
}
impl From<LutPoint> for (f64, f64) {
    fn from(p: LutPoint) -> Self {
        (p.u, p.factor)
    }
}

/// A curve's own values, when they are not the defaults. The exponent of a group is stored in `VolumeGroup.power`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase", default)]
pub struct CurveParams {
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub exponent: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub offset: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub out_offset: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub decay: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub center: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub gamma: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub smooth: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub threshold: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub lut: Option<Vec<LutPoint>>,
}

/// A volume group: filters whose gain (given at full boost) follows the curve as the level goes down.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct VolumeGroup {
    /// "bass", "treble", or a generated id
    pub id: String,
    pub name: String,
    pub curve: CurveKind,
    /// The exponent of "power" and "classic", and kept when another curve is picked.
    pub power: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub params: Option<CurveParams>,
    /// dB below flat where the boost is full; the fallback for the two below.
    pub full_at_db: f64,
    /// The boost is full at this level (below flat), typed by the user.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub full_at_level_db: Option<f64>,
    /// The boost is full at this marker (below flat).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub full_at_marker: Option<String>,
    pub filters: Vec<Filter>,
    /// false = the whole group is off
    #[serde(default = "yes", skip_serializing_if = "is_yes")]
    #[uniffi(default = true)]
    pub enabled: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "lowercase")]
pub enum GearKind {
    #[default]
    Iem,
    Headphones,
    Speakers,
}

/// How the max level is set: from the sensitivity and amp output, or typed in as dB.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "lowercase")]
pub enum MaxFrom {
    #[default]
    Specs,
    Db,
}

/// Set once the user said what loud is: what it takes to go back, and the system volume it was said at.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct GearLoud {
    pub system_db: Option<f64>,
    pub gain_db: f64,
    pub shift_db: f64,
    #[serde(default, skip_serializing_if = "is_no")]
    #[uniffi(default = false)]
    pub borrowed: bool,
}

/// The headphones (or speakers) of a profile and what is known about how loud they play.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Gear {
    pub kind: GearKind,
    pub iem_curve_id: String,
    pub target_curve_id: String,
    /// The max theoretical level in dB SPL (sensitivity plus amp output at full volume).
    pub starting_gain_db: f64,
    /// The exact sensitivity and amp output are not known: 90 dB at the system volume warning.
    #[serde(default)]
    pub estimated: bool,
    #[serde(default)]
    pub max_from: MaxFrom,
    /// dB/Vrms, for `MaxFrom::Specs`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sensitivity_db: Option<f64>,
    /// The amp's output at full volume, Vrms, for `MaxFrom::Specs`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amp_vrms: Option<f64>,
    pub flat_at_db: f64,
    /// id of a marker; absent or unknown = `flat_at_db`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flat_at_marker: Option<String>,
    /// The starting gain is not known: `reference_db` stands for it, once set up.
    #[serde(default)]
    pub unknown: bool,
    #[serde(default)]
    pub reference_db: Option<f64>,
    /// The level of the user's loudest comfortable volume, an assumption (50..110).
    pub comfort_db: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loud: Option<GearLoud>,
    /// Estimated only because the system volume is not read: the exact specs come back when it is.
    #[serde(default, skip_serializing_if = "is_no")]
    pub exact_later: bool,
}

/// A level at the ear the user marked, measured with their own music or the test song.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
pub struct Marker {
    pub id: String,
    pub name: String,
    pub db: f64,
}

/// What a profile holds: the sound, and the headphones it is for with their level estimate, markers, limit and "your loud".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub groups: Vec<VolumeGroup>,
    pub fixed_filters: Vec<Filter>,
    pub gear: Gear,
    pub markers: Vec<Marker>,
    pub volume_warn_percent: f64,
    pub preamp_db: f64,
    pub boost_amount: f64,
    pub volume_eq_enabled: bool,
    pub fixed_enabled: bool,
}

/// One point of a Set by ear result: the level at the ear and the boost chosen per group id, in dB of the group's largest filter.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct EarPoint {
    pub level_db: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub marker: Option<String>,
    pub name: String,
    pub boosts: HashMap<String, f64>,
}

/// A saved Set by ear result: 2 to 20 points, quietest first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
pub struct EarResult {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub name: Option<String>,
    /// epoch ms
    pub at: f64,
    pub song: String,
    /// The group names at the time, so a result still reads when the group is gone.
    pub names: HashMap<String, String>,
    pub points: Vec<EarPoint>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "kebab-case")]
pub enum LabMode {
    Off,
    IsoStatic,
    Dynamic,
    Hybrid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "kebab-case")]
pub enum LabSmoothing {
    ZeroPhase,
    PredictiveAttack,
    Causal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, uniffi::Enum)]
pub enum LabTopology {
    #[serde(rename = "musical-3band")]
    Musical3Band,
    #[serde(rename = "iso-fitted-6band")]
    IsoFitted6Band,
}

/// Experimental adaptive ISO 226 loudness: what the scan-ahead loudness profile of a song does during playback.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct LoudnessLab {
    pub mode: LabMode,
    /// 0..1.25, the share of the ISO 226 difference that is applied
    pub strength: f64,
    /// 0..12
    pub max_swing_db: f64,
    pub smoothing: LabSmoothing,
    /// 0.2..5
    pub lookahead_sec: f64,
    pub eq_topology: LabTopology,
    /// less bass boost for bass-heavy passages
    pub spectral_tilt: bool,
    /// 0..1
    pub min_bass_scale: f64,
}

/// Everything about the sound that is saved. The active profile's values are the fields here; its entry in `profiles` may be
/// behind (`synced_profiles` brings it up to date, and `settings_to_json` does so itself).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub version: u32,
    /// No switch any more: always true.
    pub eq_enabled: bool,
    pub fixed_enabled: bool,
    pub volume_eq_enabled: bool,
    /// The share of the groups' boost while the Magic finder's change comes in, 0..1. Never saved.
    #[serde(default, skip_serializing)]
    #[uniffi(default = None)]
    pub boost_ease: Option<f64>,
    pub boost_amount: f64,
    pub profiles: Vec<Profile>,
    pub profile_id: String,
    pub groups: Vec<VolumeGroup>,
    pub fixed_filters: Vec<Filter>,
    /// Newest first, at most 30.
    pub ear_results: Vec<EarResult>,
    pub markers: Vec<Marker>,
    /// Warn (and limit) when the system volume is at or above this.
    pub volume_warn_percent: f64,
    /// How far the graphs and the preview slider go below the quietest marker (0..40).
    pub low_margin_db: f64,
    pub gear: Gear,
    pub preamp_db: f64,
    /// Track ids to A/B while configuring (max 12), in order.
    pub ab_ids: Vec<i64>,
    /// -60..0; -60 means muted
    pub player_volume_db: f64,
    /// Magic value finder: the level whose bass and treble are kept; absent = 75.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub magic_ref_db: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[uniffi(default = None)]
    pub loudness_lab: Option<LoudnessLab>,
    /// How Atmos songs play: "binaural-dreepy", "binaural-ku100", "binaural-kemar", "binaural-sofa-<16 hex>" (each may end
    /// in "+916"), or "stereo".
    pub spatial_mode: String,
}

// ---------- Level ----------

/// The song's loudness. Both None: the song could not be measured.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, uniffi::Record)]
pub struct TrackLevel {
    /// The track gain to the -18 LUFS reference.
    #[uniffi(default = None)]
    pub track_gain_db: Option<f64>,
    /// Measured loudness; wins over the gain (a capped gain does not say how loud the song is).
    #[uniffi(default = None)]
    pub loudness_lufs: Option<f64>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct LevelInput {
    pub settings: Settings,
    /// The system volume in dB (0 = full). While it cannot be read, pass `unread_system_db(settings)`.
    pub system_volume_db: f64,
    /// None when nothing is loaded: treated like a song without a gain.
    #[uniffi(default = None)]
    pub track: Option<TrackLevel>,
    pub sample_rate: f64,
    /// The system volume is over the warning: the sound is cut.
    #[uniffi(default = false)]
    pub silent: bool,
    /// The song's true peak, dBFS; unknown: 0.
    #[uniffi(default = None)]
    pub peak_db: Option<f64>,
    /// Leave the volume cap out: while a marker is measured, and for what-if levels.
    #[uniffi(default = false)]
    pub no_cap: bool,
    /// A DAC's own volume after the whole chain: moves the level (and so the boost), never the volume cap.
    #[uniffi(default = None)]
    pub dac_db: Option<f64>,
    /// Boost per group id that replaces the curve's (Set by ear: what the user hears).
    #[uniffi(default = None)]
    pub boost_override: Option<HashMap<String, f64>>,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct LevelRow {
    pub id: String,
    pub label: String,
    pub db: f64,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct GroupResult {
    pub id: String,
    pub name: String,
    pub curve: CurveKind,
    pub power: f64,
    pub u: f64,
    /// curve(u), 0..1
    pub shaped: f64,
    /// The gain of the group's largest filter.
    pub boost_db: f64,
    /// With the gain to use now.
    pub filters: Vec<Filter>,
}

/// What the chain does now (`compute_level`). Give it to `Processor.apply`.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct MathResult {
    /// The level, step by step; they add up to `level_db`.
    pub rows: Vec<LevelRow>,
    pub level_db: f64,
    pub below_flat_db: f64,
    pub groups: Vec<GroupResult>,
    /// The fixed EQ; empty when switched off.
    pub fixed: Vec<Filter>,
    /// The gain applied to the song, preamp included.
    pub replay_gain_db: f64,
    pub player_volume_db: f64,
    /// The highest point of the combined response, >= 0.
    pub peak_boost_db: f64,
    /// <= 0, the cut still needed after `cap_cut_db` so the boosts do not clip.
    pub clip_cut_db: f64,
    /// `level_db` (the volume cap is in it) plus `clip_cut_db`.
    pub final_level_db: f64,
    pub silent: bool,
    /// <= 0, the cut that holds the level at the volume cap.
    pub cap_cut_db: f64,
}

/// Quietest to loudest marker, for percentages.
#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct LevelRange {
    pub min_db: f64,
    pub max_db: f64,
}

/// What else is in the chain, for `headroom_peak_db`.
#[derive(Debug, Clone, Copy, Default, uniffi::Record)]
pub struct HeadroomChain {
    /// The loudness lab adds gain of its own.
    #[uniffi(default = false)]
    pub lab_gain: bool,
    /// A convolution reshapes the peaks.
    #[uniffi(default = false)]
    pub convolution: bool,
    /// More than two channels, mixed down on the way out.
    #[uniffi(default = false)]
    pub multichannel: bool,
}

/// One step from the song to the ear: `db` moves the sound from `from` to `to`, against loud.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct PathStep {
    /// "song", "even", "loud", "system", "volume", "limit" or "ceiling"
    pub id: String,
    pub from: f64,
    pub to: f64,
    pub db: f64,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct LoudPath {
    pub steps: Vec<PathStep>,
    pub heard: f64,
}

// ---------- Curves ----------

/// A value of a boost curve that can be typed in.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct ParamSpec {
    /// The field of `CurveParams`: "exponent", "offset", "out_offset", "decay", "center", "gamma", "smooth", "threshold".
    pub key: String,
    pub label: String,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub def: f64,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct BoostCurveInfo {
    pub kind: CurveKind,
    pub label: String,
    pub params: Vec<ParamSpec>,
    /// The ones a fit chooses.
    pub fit: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(from = "(f64, f64)", into = "(f64, f64)")]
pub struct CurvePoint {
    pub freq: f64,
    pub db: f64,
}
impl From<(f64, f64)> for CurvePoint {
    fn from((freq, db): (f64, f64)) -> Self {
        Self { freq, db }
    }
}
impl From<CurvePoint> for (f64, f64) {
    fn from(p: CurvePoint) -> Self {
        (p.freq, p.db)
    }
}

/// A frequency response: a measured pair of headphones or a target.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct CurveData {
    pub id: String,
    pub name: String,
    /// "iem" or "target"
    pub kind: String,
    pub built_in: bool,
    pub points: Vec<CurvePoint>,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct PeqImport {
    pub filters: Vec<Filter>,
    pub preamp_db: Option<f64>,
    /// Lines that could not be taken.
    pub skipped: u32,
}

/// What an exported file holds.
#[derive(Debug, Clone, uniffi::Record)]
pub struct Exported {
    pub settings: Settings,
    pub curves: Vec<CurveData>,
}

// ---------- Set by ear ----------

#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct LevelBoost {
    pub level_db: f64,
    pub boost: f64,
}

/// A group's curve fitted through the dots.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct EarFit {
    pub kind: CurveKind,
    pub gain_db: f64,
    /// The fitted exponent of "power" and "classic"; None = keep the group's own.
    pub power: Option<f64>,
    /// The fitted curve values; None = keep the group's own.
    pub params: Option<CurveParams>,
    /// dB below flat where the boost is full.
    pub span_db: f64,
    /// Every point is within 0.3 dB of the fit.
    pub exact: bool,
    pub miss_db: f64,
}

/// One row per group of a result: its boost at every point and the fit.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct EarRow {
    pub id: String,
    pub name: String,
    pub boosts: Vec<f64>,
    pub fit: Option<EarFit>,
    /// It can be put in the active profile.
    pub sendable: bool,
}

/// Set by comparing: the answer to "which sounds right, A or B?".
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Enum)]
pub enum Answer {
    A,
    B,
    Same,
}

/// Set by comparing: one guess and how likely it is.
#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct Guess {
    pub most: f64,
    pub bend: f64,
    pub w: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct BestGuess {
    pub mean: f64,
    pub sd: f64,
}

/// Two boosts to compare, the smaller first.
#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct Versions {
    pub a: f64,
    pub b: f64,
}

/// A question of set by comparing: which group, and how quiet (0 = at the loud volume, 1 = at the quiet one).
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct Question {
    pub group: String,
    pub at: f64,
}

// ---------- Magic value finder ----------

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct MagicGroup {
    pub id: String,
    pub name: String,
    pub gain_db: f64,
    pub power: f64,
    pub out_offset: f64,
    pub full_at_db: f64,
    pub full_at_level_db: f64,
    pub miss_db: f64,
    /// The best gain at each level, quietest first.
    pub points: Vec<LevelBoost>,
}

#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct MagicResult {
    pub ref_db: f64,
    pub flat_db: f64,
    pub low_db: f64,
    pub groups: Vec<MagicGroup>,
    pub rms_db: f64,
}

// ---------- Loudness ----------

/// A whole song measured: BS.1770 integrated loudness and 4x oversampled true peak.
#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct Measured {
    /// None for silence and for less than 400 ms.
    pub lufs: Option<f64>,
    /// The track gain to the -18 LUFS reference.
    pub track_gain_db: Option<f64>,
    /// dBFS; None for silence.
    pub peak_db: Option<f64>,
}

/// One frame every `hop_sec`, rounded to 0.1 dB; -99 stands for no reading.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct ProfileFrames {
    pub momentary: Vec<f64>,
    pub sliding: Vec<f64>,
    pub bass_to_mid: Vec<f64>,
    pub sib_to_mid: Vec<f64>,
    pub peak: Vec<f64>,
    pub held: Vec<u8>,
}

/// Scan-ahead analysis of one song, for the loudness lab.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct LoudnessProfile {
    pub v: u32,
    pub hop_sec: f64,
    pub sample_rate: u32,
    pub duration_sec: f64,
    pub integrated_lufs: f64,
    pub iso_lufs: f64,
    pub iso_phon: f64,
    pub max_true_peak_db: f64,
    pub mean_bass_to_mid_db: f64,
    pub frames: ProfileFrames,
}

/// What the loudness lab adds to the chain at one moment.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct LabStage {
    pub gain_db: f64,
    pub filters: Vec<Filter>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct LabTick {
    pub lab: Option<LoudnessLab>,
    pub time_sec: f64,
    /// The level at the ear of the song at its average loudness (`MathResult.level_db`).
    pub level_db: f64,
    /// The level the volume EQ is flat at (`flat_at_db`).
    pub flat_db: f64,
    pub sample_rate: f64,
    /// "Hold for original": the adaptive filters are left out, the gain stays.
    #[uniffi(default = false)]
    pub flat: bool,
}

// ---------- Processing ----------

#[derive(Debug, Clone, Copy, uniffi::Record)]
pub struct ApplyOptions {
    /// The processor applies `MathResult.player_volume_db`. false when the app's volume is applied elsewhere (the desktop
    /// app: Hummingbird's own volume control).
    #[uniffi(default = true)]
    pub apply_volume: bool,
    /// The processor applies `replay_gain_db`. false when the player applies the song's gain elsewhere.
    #[uniffi(default = true)]
    pub apply_replay_gain: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct IrInfo {
    /// 4 (L to L, L to R, R to L, R to R), 2 (L to L, R to R) or 1 (both)
    pub channels: u32,
    pub sample_rate: u32,
    pub seconds: f64,
    /// How much louder music gets through it, dB, 0..24.
    pub peak_db: f64,
}

// ---------- Atmos ----------

/// A head model (HRTF) the binaural render needs: downloaded by the app, checked with `hrtf_valid`.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct HrtfAsset {
    pub id: String,
    pub file: String,
    pub url: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, PartialEq, uniffi::Record)]
pub struct SpatialGain {
    pub gain_db: f64,
    /// A stand-in until the song is measured in the render that plays.
    pub provisional: bool,
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
#[uniffi(flat_error)]
pub enum CoreError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Decode(String),
}
