// Loudness lab playback (experimental, shared/loudness/, roadmap.txt): follows the playback position with the plan of the
// song (a gain timeline and, in hybrid, the adaptive ISO 226 EQ) and hands it to the engine's lab stage, smoothly.
// Plain class, no reactivity: the store calls tick() about ten times a second. Does nothing while the lab is off.
import { isoEqFor, isoEqTable, labConfig, planAt, planGain, type IsoEqTable, type LoudnessPlan } from "../../shared/loudness";
import { combinedResponseDb, logFreqs } from "../../shared/math";
import type { Filter, LoudnessLab, LoudnessProfile } from "../../shared/types";
import type { Engine } from "./engine";

const STEP = 0.1; // seconds between ticks (the plan has a frame every 100 ms)
const GRID = logFreqs(48);

export interface LabInput {
  lab: LoudnessLab | undefined;
  profile: LoudnessProfile | null; // of the song that plays
  timeSec: number;
  /** The level at the ear of the song at its average loudness (app.live.levelDb), in dB: about the phon at the ear. */
  levelDb: number;
  /** "Hold for original": the adaptive filters are left out, the gain stays. */
  flat?: boolean;
  /** The level the app's own volume EQ is flat at: the reference of the ISO 226 EQ. */
  flatDb: number;
}

export class LabPlayback {
  private on = false;
  private key = "";
  private forProfile: LoudnessProfile | null = null;
  private plan: LoudnessPlan | null = null;
  private table: IsoEqTable | null = null;
  private tableKey = "";

  constructor(private engine: Engine) {}

  /** The lab's stage back to unity (the song changed, or the lab is off). Does nothing if it already is. */
  off(rampSec = 0) {
    if (!this.on) return;
    this.on = false;
    this.key = "";
    this.engine.setLab(null, rampSec);
  }

  /** `direct`: at once, with no ramp (the output is silent: a song just loaded). */
  tick(i: LabInput, direct = false) {
    const lab = i.lab;
    if (!this.engine.ready || !lab || (lab.mode !== "dynamic" && lab.mode !== "hybrid") || !i.profile) return this.off(direct ? 0 : STEP);
    const cfg = labConfig(lab), hybrid = lab.mode === "hybrid";
    const refPhon = Math.min(90, Math.max(20, Math.round(i.flatDb)));
    const key = JSON.stringify(lab);
    if (key !== this.key || i.profile !== this.forProfile || !this.plan) { this.plan = planGain(i.profile, cfg); this.key = key; this.forProfile = i.profile; }
    if (hybrid) {
      const tk = `${refPhon}|${lab.eqTopology}`;
      if (tk !== this.tableKey || !this.table) { this.table = isoEqTable(refPhon, lab.eqTopology, cfg.trebleGuardMode); this.tableKey = tk; }
    }
    const p = this.plan, at = (v: number[]) => planAt(v, p.hopSec, i.timeSec + STEP);
    const gainDb = at(p.gainDb);
    let filters: Filter[] = [], cutDb = 0;
    if (hybrid && this.table) {
      filters = isoEqFor(this.table, i.levelDb + at(p.levelDb), at(p.bassScale), cfg);
      // the EQ's boost must also fit under the true-peak ceiling (the headroom left after the gain)
      const boost = Math.max(0, ...combinedResponseDb(filters, GRID, this.engine.sampleRate));
      cutDb = Math.min(0, at(p.headroomDb) - gainDb - boost);
    }
    this.on = true;
    this.engine.setLab({ gainDb: gainDb + cutDb, filters: i.flat ? [] : filters }, direct ? 0 : STEP + 0.02);
  }
}
