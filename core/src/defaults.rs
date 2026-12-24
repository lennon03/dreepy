//! The values of a first start (`shared/defaults.ts`).

use crate::types::*;

pub const PLAYER_MIN_DB: f64 = -60.0;
/// Every launch starts at or below this, whatever was saved.
pub const START_MAX_PLAYER_DB: f64 = 0.0;
pub const REFERENCE_LUFS: f64 = -18.0;
/// Gear without exact specs: the level at the ear, in dB, when the system volume is at the warning.
pub const ESTIMATED_WARN_DB: f64 = 90.0;
/// Used only when a song could not be measured: assumed loudness and the gain applied (-10 - 8 = -18).
pub const FALLBACK_LOUDNESS: f64 = -10.0;
pub const FALLBACK_GAIN_DB: f64 = -8.0;
/// The system volume warning of a host that does not say otherwise, percent.
pub const DEFAULT_WARN_PERCENT: f64 = 60.0;

/// Id of the built-in profile: always there, never changed (an edit is saved in a new profile).
pub const BUILTIN_ID: &str = "app3";
pub const DEFAULT_PROFILE_NAME: &str = "Roughly AirPods Pro 3";
pub const DEFAULT_SPATIAL_MODE: &str = "binaural-dreepy";

pub fn filter(freq: f64, q: f64, gain_db: f64) -> Filter {
    Filter { freq, q, gain_db, kind: None, enabled: true }
}

fn group(id: &str, name: &str, power: f64, f: Filter) -> VolumeGroup {
    VolumeGroup {
        id: id.into(),
        name: name.into(),
        curve: CurveKind::Power,
        power,
        params: None,
        full_at_db: 18.0,
        full_at_level_db: None,
        full_at_marker: None,
        filters: vec![f],
        enabled: true,
    }
}

pub fn default_groups() -> Vec<VolumeGroup> {
    vec![
        group("bass", "Bass", 1.41, filter(31.0, 0.36, 9.7)),
        group("treble", "Treble", 1.13, filter(9100.0, 1.5, 6.0)),
    ]
}

pub fn default_fixed() -> Vec<Filter> {
    vec![filter(450.0, 0.7, 2.0), filter(2600.0, 3.0, -1.0), filter(7000.0, 1.5, -3.0)]
}

fn marker(id: &str, name: &str, db: f64) -> Marker {
    Marker { id: id.into(), name: name.into(), db }
}

pub fn default_markers() -> Vec<Marker> {
    vec![
        marker("zero", "Barely audible", 50.0),
        marker("low", "Quiet", 68.0),
        marker("high", "Normal", 80.0),
        marker("max", "Loudest", ESTIMATED_WARN_DB),
    ]
}

pub fn default_gear() -> Gear {
    Gear {
        kind: GearKind::Iem,
        iem_curve_id: "kasier".into(),
        target_curve_id: "iem-df-tilt-0.4-bass-8".into(),
        // a starting point for typing in exact specs: 112 dB/Vrms on a 1 Vrms output, about what the estimate assumes
        starting_gain_db: 112.0,
        estimated: true,
        max_from: MaxFrom::Specs,
        sensitivity_db: Some(112.0),
        amp_vrms: Some(1.0),
        flat_at_db: 80.0,
        flat_at_marker: Some("max".into()),
        unknown: false,
        reference_db: None,
        comfort_db: 80.0,
        loud: None,
        exact_later: false,
    }
}

pub fn default_settings(warn_percent: f64) -> Settings {
    Settings {
        version: 1,
        eq_enabled: true,
        // a new install hears no fixed EQ until it is switched on
        fixed_enabled: false,
        volume_eq_enabled: true,
        boost_ease: None,
        boost_amount: 1.0,
        profiles: vec![Profile {
            id: BUILTIN_ID.into(),
            name: DEFAULT_PROFILE_NAME.into(),
            groups: default_groups(),
            fixed_filters: default_fixed(),
            gear: default_gear(),
            markers: default_markers(),
            volume_warn_percent: warn_percent,
            preamp_db: 0.0,
            boost_amount: 1.0,
            volume_eq_enabled: true,
            fixed_enabled: false,
        }],
        profile_id: BUILTIN_ID.into(),
        groups: default_groups(),
        fixed_filters: default_fixed(),
        ear_results: vec![],
        markers: default_markers(),
        volume_warn_percent: warn_percent,
        low_margin_db: 0.0,
        gear: default_gear(),
        preamp_db: 0.0,
        ab_ids: vec![],
        player_volume_db: START_MAX_PLAYER_DB,
        magic_ref_db: None,
        loudness_lab: None,
        spatial_mode: DEFAULT_SPATIAL_MODE.into(),
    }
}

/// The loudness lab's values before the user changes them.
pub fn default_lab() -> LoudnessLab {
    LoudnessLab {
        mode: LabMode::Off,
        strength: 0.85,
        max_swing_db: 3.5,
        smoothing: LabSmoothing::ZeroPhase,
        lookahead_sec: 1.5,
        eq_topology: LabTopology::Musical3Band,
        spectral_tilt: true,
        min_bass_scale: 0.35,
    }
}

/// For the tests: settings with exactly known gear, the check values of roadmap.txt (Kasier, 121 dB/Vrms, on a Dawn Pro 2
/// with 4.1 Vrms).
#[cfg(test)]
pub fn known_gear() -> Settings {
    let mut s = default_settings(DEFAULT_WARN_PERCENT);
    let mut gear = default_gear();
    gear.estimated = false;
    gear.starting_gain_db = 133.3;
    gear.sensitivity_db = Some(121.0);
    gear.amp_vrms = Some(4.1);
    let markers = vec![
        marker("zero", "Absolute zero", 40.0),
        marker("low", "Low", 54.0),
        marker("high", "High", 62.0),
        marker("max", "Dangerously high", 67.0),
    ];
    s.fixed_enabled = true;
    s.gear = gear.clone();
    s.markers = markers.clone();
    s.profiles[0].gear = gear;
    s.profiles[0].markers = markers;
    s.profiles[0].fixed_enabled = true;
    s
}
