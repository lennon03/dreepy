//! Loudness lab playback (experimental): follows the playback position with the plan of the song (a gain timeline and,
//! in hybrid, the adaptive ISO 226 EQ) and gives what the processor's lab stage should be. Call `tick` about ten times a
//! second; the caller ramps to the result (`web/core/lab.ts`: over 0.12 s, or at once when a song has just loaded).

use crate::math::{combined_response_db, log_freqs};
use crate::types::{Filter, LabMode, LabStage, LabTick, LabTopology, LoudnessProfile};
use crate::util::{clamp, jround, num};

use super::config::{FILE_DEFAULTS, lab_clean, lab_config};
use super::fit::{IsoEqTable, iso_eq_table};
use super::plan::{Plan, iso_eq_for, plan_at, plan_gain};

/// Seconds between ticks (the plan has a frame every 100 ms).
const STEP: f64 = 0.1;

#[derive(Default)]
pub struct LabPlayback {
    /// The profile of the song that plays.
    profile: Option<LoudnessProfile>,
    /// The plan, with the settings it was made for.
    plan: Option<(crate::types::LoudnessLab, Plan)>,
    /// The EQ table, with the reference phon and topology it was made for.
    table: Option<((f64, LabTopology), IsoEqTable)>,
}

impl LabPlayback {
    pub fn new() -> LabPlayback {
        LabPlayback::default()
    }

    /// The profile of the song that plays; None when it is not known.
    pub fn set_profile(&mut self, profile: Option<LoudnessProfile>) {
        self.profile = profile;
        self.plan = None;
    }

    /// The lab's gain and filters at this moment, or None while it does nothing.
    pub fn tick(&mut self, at: &LabTick) -> Option<LabStage> {
        let lab = at.lab.map(lab_clean).filter(|l| matches!(l.mode, LabMode::Dynamic | LabMode::Hybrid));
        let (Some(lab), Some(profile), true) = (lab, self.profile.as_ref(), at.sample_rate > 0.0) else {
            self.plan = None;
            return None;
        };
        let cfg = lab_config(&lab);
        if self.plan.as_ref().is_none_or(|(of, _)| *of != lab) {
            self.plan = Some((lab, plan_gain(profile, &cfg)));
        }
        let p = &self.plan.as_ref().expect("made above").1;
        let value = |v: &[f64]| plan_at(v, p.hop_sec, at.time_sec + STEP);
        let mut gain_db = value(&p.gain_db);
        let mut filters: Vec<Filter> = Vec::new();
        if lab.mode == LabMode::Hybrid {
            let ref_phon = clamp(jround(num(at.flat_db, FILE_DEFAULTS.reference_phon)), 20.0, 90.0);
            let key = (ref_phon, lab.eq_topology);
            if self.table.as_ref().is_none_or(|(of, _)| *of != key) {
                self.table = Some((key, iso_eq_table(ref_phon, lab.eq_topology, cfg.treble_guard_mode)));
            }
            let table = &self.table.as_ref().expect("made above").1;
            filters = iso_eq_for(table, at.level_db + value(&p.level_db), value(&p.bass_scale), &cfg);
            // the EQ's boost must also fit under the true-peak ceiling (the headroom left after the gain)
            let grid = log_freqs(48, 20.0, 20000.0);
            let boost = combined_response_db(&filters, &grid, at.sample_rate).into_iter().fold(0.0, f64::max);
            gain_db += f64::min(0.0, value(&p.headroom_db) - gain_db - boost);
        }
        if at.flat {
            filters.clear();
        }
        Some(LabStage { gain_db, filters })
    }
}
