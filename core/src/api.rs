//! The functions both apps call. Kotlin gets these through UniFFI (package `app.dreepy.core`); Rust calls the same ones.
//! Functions that change settings take them and give back changed ones, so a UI can keep the old value for Undo.

use std::collections::HashMap;

use crate::types::*;

// ---------- Settings ----------

/// The settings of a first start. `volume_warn_percent`: the host's volume limit (the desktop app keeps the default 60,
/// Android passes 100).
#[uniffi::export(default(volume_warn_percent = None))]
pub fn default_settings(volume_warn_percent: Option<f64>) -> Settings {
    todo!()
}

/// Settings from storage, a file or another version, made safe. Never fails: what is unusable takes the default.
#[uniffi::export(default(volume_warn_percent = None))]
pub fn settings_from_json(json: String, volume_warn_percent: Option<f64>) -> Settings {
    todo!()
}

/// The form that is saved (the active profile's entry brought up to date).
#[uniffi::export]
pub fn settings_to_json(settings: Settings) -> String {
    todo!()
}

/// A Dreepy export file: settings and imported curves.
#[uniffi::export]
pub fn export_json(settings: Settings, curves: Vec<CurveData>) -> String {
    todo!()
}

/// What an exported file holds, or None when it is not one or not a whole one.
#[uniffi::export(default(volume_warn_percent = None))]
pub fn read_export(text: String, volume_warn_percent: Option<f64>) -> Option<Exported> {
    todo!()
}

// ---------- Profiles ----------

#[uniffi::export]
pub fn builtin_profile_id() -> String {
    todo!()
}

#[uniffi::export]
pub fn switch_profile(settings: Settings, id: String) -> Settings {
    todo!()
}

#[uniffi::export]
pub fn can_add_profile(settings: Settings) -> bool {
    todo!()
}

/// A new profile ("Profile N"), active. `new_id` must not be in use.
#[uniffi::export]
pub fn add_profile(settings: Settings, new_id: String) -> Settings {
    todo!()
}

#[uniffi::export]
pub fn duplicate_profile(settings: Settings, new_id: String) -> Settings {
    todo!()
}

/// Removes the active profile and goes to the built-in one, which stays.
#[uniffi::export]
pub fn remove_profile(settings: Settings) -> Settings {
    todo!()
}

#[uniffi::export]
pub fn rename_profile(settings: Settings, id: String, name: String) -> Settings {
    todo!()
}

/// Call after every edit of the groups or the fixed filters: the built-in profile's sound is never edited, so an edit of it
/// moves to a new profile with id `new_id`, which becomes active (`profile_id` changes).
#[uniffi::export]
pub fn fork_builtin(settings: Settings, new_id: String) -> Settings {
    todo!()
}

/// The settings with the active profile's saved entry up to date.
#[uniffi::export]
pub fn synced_profiles(settings: Settings) -> Settings {
    todo!()
}

/// What the player volume has to give up, dB (0 or less), so that going from `from` to `to` is never a blast.
#[uniffi::export]
pub fn switch_cut_db(from: Settings, to: Settings, cap_cut_db: f64) -> f64 {
    todo!()
}

// ---------- Gear ----------

/// Exact specs unknown (on) or known (off): the markers keep the same real loudness.
#[uniffi::export]
pub fn set_estimated(settings: Settings, on: bool) -> Settings {
    todo!()
}

#[uniffi::export]
pub fn set_unknown(settings: Settings, on: bool) -> Settings {
    todo!()
}

/// `level_db`: the uncapped level now, at the user's loudest comfortable volume.
#[uniffi::export]
pub fn calibrate_gear(settings: Settings, level_db: f64) -> Settings {
    todo!()
}

#[uniffi::export]
pub fn set_comfort_db(settings: Settings, db: f64) -> Settings {
    todo!()
}

/// The most a gear reaches, dB SPL: sensitivity (dB/Vrms) plus the amp output at full volume.
#[uniffi::export]
pub fn max_from_specs(sensitivity_db: f64, vrms: f64) -> f64 {
    todo!()
}

/// "IEM", "Headphones" or "Speakers".
#[uniffi::export]
pub fn gear_name(kind: GearKind) -> String {
    todo!()
}

// ---------- Level ----------

/// All of the level math. Cheap enough to call on every volume step.
#[uniffi::export]
pub fn compute_level(input: LevelInput) -> MathResult {
    todo!()
}

/// "Hold for original": the same result without the boost and the equalizer, never louder.
#[uniffi::export]
pub fn original_level(result: MathResult) -> MathResult {
    todo!()
}

/// The level at and above which nothing is boosted.
#[uniffi::export]
pub fn flat_at_db(settings: Settings) -> f64 {
    todo!()
}

/// dB below flat where the group's boost is full.
#[uniffi::export]
pub fn full_at_db(group: VolumeGroup, settings: Settings) -> f64 {
    todo!()
}

#[uniffi::export]
pub fn volume_cap_db(settings: Settings) -> f64 {
    todo!()
}

/// The system volume to count with while it cannot be read, dB.
#[uniffi::export]
pub fn unread_system_db(settings: Settings) -> f64 {
    todo!()
}

/// What the gear adds to the level.
#[uniffi::export]
pub fn gear_base_db(gear: Gear, volume_warn_percent: f64) -> f64 {
    todo!()
}

#[uniffi::export]
pub fn sorted_markers(markers: Vec<Marker>) -> Vec<Marker> {
    todo!()
}

/// None unless two markers differ in level.
#[uniffi::export]
pub fn percent_range(markers: Vec<Marker>) -> Option<LevelRange> {
    todo!()
}

/// 0 = quietest, 100 = loudest.
#[uniffi::export]
pub fn level_percent(level_db: f64, range: LevelRange) -> f64 {
    todo!()
}

/// The peak the clip cut keeps headroom for, for `LevelInput.peak_db`.
#[uniffi::export]
pub fn headroom_peak_db(peak_db: Option<f64>, chain: HeadroomChain) -> f64 {
    todo!()
}

/// What reaches the ear against loud, dB (0 = loud).
#[uniffi::export]
pub fn heard_db(settings: Settings, result: MathResult) -> f64 {
    todo!()
}

/// A level against loud in %, on the volume slider's scale.
#[uniffi::export]
pub fn percent_of_loud(db: f64) -> i32 {
    todo!()
}

/// The way from the song to the ear. `system_db`: the system volume while it is followed.
#[uniffi::export]
pub fn loud_path(settings: Settings, result: MathResult, system_db: Option<f64>) -> LoudPath {
    todo!()
}

/// Volume slider: dB in [min, max] to position 0..1, even in perceived loudness.
#[uniffi::export]
pub fn db_to_pos(db: f64, min: f64, max: f64) -> f64 {
    todo!()
}

/// Position 0..1 to dB in [min, max], rounded to `step` dB.
#[uniffi::export(default(step = 0.5))]
pub fn pos_to_db(pos: f64, min: f64, max: f64, step: f64) -> f64 {
    todo!()
}

// ---------- Curves and filters ----------

/// The boost curve types in menu order.
#[uniffi::export]
pub fn boost_curves() -> Vec<BoostCurveInfo> {
    todo!()
}

/// Shape of the boost against u (0..1): a factor of the max gain.
#[uniffi::export(default(params = None))]
pub fn curve_shape(kind: CurveKind, power: f64, u: f64, params: Option<CurveParams>) -> f64 {
    todo!()
}

#[uniffi::export]
pub fn filter_response_db(filter: Filter, freq: f64, sample_rate: f64) -> f64 {
    todo!()
}

#[uniffi::export]
pub fn combined_response_db(filters: Vec<Filter>, freqs: Vec<f64>, sample_rate: f64) -> Vec<f64> {
    todo!()
}

#[uniffi::export(default(from = 20.0, to = 20000.0))]
pub fn log_freqs(n: u32, from: f64, to: f64) -> Vec<f64> {
    todo!()
}

/// Interpolated in log frequency, held flat outside the data.
#[uniffi::export]
pub fn interpolate_curve(points: Vec<CurvePoint>, freqs: Vec<f64>) -> Vec<f64> {
    todo!()
}

/// dB to add to the target so it sits on the measurement (300 Hz to 3 kHz).
#[uniffi::export]
pub fn target_shift(iem: Vec<CurvePoint>, target: Vec<CurvePoint>) -> f64 {
    todo!()
}

/// The frequency responses that ship with the app (with their points).
#[uniffi::export]
pub fn builtin_curves() -> Vec<CurveData> {
    todo!()
}

/// An imported frequency response file.
#[uniffi::export]
pub fn parse_curve_text(text: String) -> Vec<CurvePoint> {
    todo!()
}

/// An id for an imported curve that is not taken yet.
#[uniffi::export]
pub fn curve_id(name: String, taken: Vec<String>) -> String {
    todo!()
}

/// The Equalizer APO / AutoEQ text format.
#[uniffi::export]
pub fn format_peq(filters: Vec<Filter>, preamp_db: f64) -> String {
    todo!()
}

#[uniffi::export(default(max = 32))]
pub fn parse_peq(text: String, max: u32) -> PeqImport {
    todo!()
}

// ---------- Set by ear ----------

/// Fits a curve of type `kind` to the boost chosen at each level. `floor_db`: a level below the quietest point down to where
/// the curve goes on.
#[uniffi::export(default(floor_db = None))]
pub fn ear_fit(points: Vec<LevelBoost>, flat_db: f64, kind: CurveKind, floor_db: Option<f64>) -> Option<EarFit> {
    todo!()
}

/// The ids of the groups that can be tuned by ear.
#[uniffi::export]
pub fn ear_groups(settings: Settings) -> Vec<String> {
    todo!()
}

/// The group's gain at full boost: its largest enabled filter, with its sign; 0 when the group is off.
#[uniffi::export]
pub fn largest_gain_db(group: VolumeGroup) -> f64 {
    todo!()
}

/// One row per group of the dots: the fitted curve, and whether it can be put in the profile.
#[uniffi::export]
pub fn ear_rows(settings: Settings, points: Vec<EarPoint>, names: HashMap<String, String>, kind: CurveKind) -> Vec<EarRow> {
    todo!()
}

/// The boost of a row's fit at `level_db`.
#[uniffi::export]
pub fn ear_fit_at(settings: Settings, row: EarRow, level_db: f64) -> f64 {
    todo!()
}

/// Puts a result's curves in the active profile's groups ("Use this sound"). Edits of the built-in profile move to a new one
/// with `new_profile_id`.
#[uniffi::export]
pub fn apply_ear_result(settings: Settings, result: EarResult, kind: CurveKind, new_profile_id: String) -> Settings {
    todo!()
}

/// True when the profile's groups are what the result would make them.
#[uniffi::export]
pub fn ear_result_in_use(settings: Settings, result: EarResult, kind: CurveKind) -> bool {
    todo!()
}

/// Saves a result (newest first, at most 30).
#[uniffi::export]
pub fn keep_ear_result(settings: Settings, result: EarResult) -> Settings {
    todo!()
}

/// The level a next dot tells most about. None when no gap is wider than `min`.
#[uniffi::export]
pub fn widest_gap(dots: Vec<f64>, lo: f64, hi: f64, min: f64) -> Option<f64> {
    todo!()
}

/// Set by comparing: the guesses to start from. `now`: the boost in use at the quiet volume; `largest`: the group's own gain.
#[uniffi::export]
pub fn compare_first_guesses(now: f64, largest: f64) -> Vec<Guess> {
    todo!()
}

#[uniffi::export]
pub fn compare_best_at(guesses: Vec<Guess>, at: f64) -> BestGuess {
    todo!()
}

#[uniffi::export]
pub fn compare_versions(guesses: Vec<Guess>, at: f64) -> Versions {
    todo!()
}

#[uniffi::export]
pub fn compare_narrow(guesses: Vec<Guess>, at: f64, a: f64, b: f64, answer: Answer) -> Vec<Guess> {
    todo!()
}

#[uniffi::export]
pub fn compare_plan(groups: Vec<String>) -> Vec<Question> {
    todo!()
}

/// About how much louder these filters make music, dB, so two versions can be compared at the same loudness.
#[uniffi::export]
pub fn louder_by_db(filters: Vec<Filter>, sample_rate: f64) -> f64 {
    todo!()
}

// ---------- Magic value finder ----------

#[uniffi::export]
pub fn find_magic_values(groups: Vec<VolumeGroup>, ref_db: f64, flat_db: f64, low_db: f64) -> Option<MagicResult> {
    todo!()
}

/// Puts a result in the active profile's groups. Edits of the built-in profile move to a new one with `new_profile_id`.
#[uniffi::export]
pub fn apply_magic(settings: Settings, result: MagicResult, new_profile_id: String) -> Settings {
    todo!()
}

// ---------- Loudness ----------

/// -18, the loudness songs are brought to.
#[uniffi::export]
pub fn reference_lufs() -> f64 {
    todo!()
}

/// True when a tagger's clipping protection held the gain back (`peak` linear, as in ReplayGain tags).
#[uniffi::export]
pub fn is_gain_capped(gain_db: Option<f64>, peak: Option<f64>) -> bool {
    todo!()
}

#[uniffi::export]
pub fn loudness_profile_to_json(profile: LoudnessProfile) -> String {
    todo!()
}

/// None for another version's analysis or a damaged one: measure again.
#[uniffi::export]
pub fn loudness_profile_from_json(json: String) -> Option<LoudnessProfile> {
    todo!()
}

// ---------- Atmos ----------

/// The choices that are always there.
#[uniffi::export]
pub fn spatial_modes() -> Vec<String> {
    todo!()
}

#[uniffi::export]
pub fn clean_spatial_mode(mode: String) -> String {
    todo!()
}

/// "Headphones (Dreepy head)", "Stereo", ...
#[uniffi::export]
pub fn spatial_mode_name(mode: String) -> String {
    todo!()
}

/// The head model a render needs; None for stereo.
#[uniffi::export]
pub fn spatial_hrtf_id(mode: String) -> Option<String> {
    todo!()
}

/// A head model inside the library ("dreepy"); None for one the app has to download.
#[uniffi::export]
pub fn bundled_hrtf(id: String) -> Option<Vec<u8>> {
    todo!()
}

/// The head models; one with an empty `url` comes from `bundled_hrtf`.
#[uniffi::export]
pub fn hrtf_assets() -> Vec<HrtfAsset> {
    todo!()
}

/// True when the bytes are exactly the asset (size and SHA-256), or the user's own SOFA file of that id.
#[uniffi::export]
pub fn hrtf_valid(id: String, bytes: Vec<u8>) -> bool {
    todo!()
}

/// The id of a user's SOFA file.
#[uniffi::export]
pub fn sofa_id(bytes: Vec<u8>) -> String {
    todo!()
}

/// The gain an Atmos song plays with at once, while the one for this render is measured.
#[uniffi::export]
pub fn spatial_gain(track_gain_db: Option<f64>, measured_render: Option<String>, play: String) -> SpatialGain {
    todo!()
}

/// True when an Atmos song has to be measured (again) for this render.
#[uniffi::export]
pub fn needs_spatial_gain(track_gain_db: Option<f64>, measured_render: Option<String>, play: String) -> bool {
    todo!()
}
