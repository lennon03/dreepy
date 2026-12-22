// Live sources (tab capture) cannot be measured first, so the loudness of the current track is estimated as it plays, the way
// ReplayGain measures a whole file (gated, K-weighted), and the correction brings that estimate to the reference level.
//  - A track starts after TRACK_GAP_SEC of silence; the previous track's loudness is the first guess for the new one.
//  - Early estimates read low (quiet intros), so cuts follow fast and boosts wait until SETTLE_SEC of music was heard.
//  - Small drifts of the estimate are ignored: a move starts at START_DB of error and ends at STOP_DB (early cuts follow at once).
//  - The correction never moves during silence.
// Pure TypeScript (runs in an AudioWorklet and in tests). Reuses only the plain K-weighted meter of shared/loudness.
import { Cascade, energyToLufs, gate, kWeighting, lufsToEnergy, NO_READING, SlidingGate } from "./loudness";
import { FILE_DEFAULTS } from "./loudness/config";

export const LIVE_MIN_DB = -15; // loud masters need more than -6
export const LIVE_MAX_DB = 6;
export const LIVE_HOP_SEC = 0.1;
export const TRACK_GAP_SEC = 1.5;
export const SETTLE_SEC = 60;
const MAX_TRACK_SEC = 300; // longer (a gapless album, a mix): the last 5 minutes
const MIN_FIRST_SEC = 3; // with no previous track: this much music before the first estimate
const MIN_PRIOR_SEC = 10; // shorter sounds (a notification) do not become the next track's first guess
const PRIOR_WEIGHT_SEC = 20;
const START_DB = 1;
const STOP_DB = 0.25;
const SHORT_SEC = 10;
const LOUDEST_OFFSET_DB = 1.9; // the loudest 10 s of a track is about this far above its whole loudness (measured on 39 songs)
const BLOCK_HOPS = 4; // 400 ms blocks every 100 ms

const blocks = (sec: number) => Math.round(sec / LIVE_HOP_SEC);

/** Fed one 400 ms block energy per 100 ms. */
export class LiveTracker {
  /** Estimated loudness of the current track (LUFS), NO_READING before the first estimate. */
  lufs = NO_READING;
  /** The last 10 s (LUFS), for display. */
  shortLufs = NO_READING;
  /** Where the correction is now (dB). */
  correctionDb = 0;
  /** True while the input is silent: nothing moves. */
  held = false;

  private ring = new Float64Array(blocks(MAX_TRACK_SEC));
  private readings = new Float64Array(blocks(MAX_TRACK_SEC)); // the 10 s reading at each block: the loudest one leaves with its block
  private count = 0;
  private pos = 0;
  private short = newShortGate();
  private quiet = 0;
  private moving = false;
  private prior: number | null = null;

  constructor(private referenceLufs: number) {}

  setReference(lufs: number) { if (Number.isFinite(lufs)) this.referenceLufs = lufs; }

  push(energy: number): void {
    this.held = !(energyToLufs(energy) > FILE_DEFAULTS.absGateLufs);
    if (this.held) {
      if (++this.quiet === blocks(TRACK_GAP_SEC)) this.newTrack();
      return;
    }
    this.quiet = 0;
    const at = this.pos;
    this.ring[at] = energy;
    this.pos = (this.pos + 1) % this.ring.length;
    this.count = Math.min(this.count + 1, this.ring.length);
    const v = this.short.push(energy);
    this.shortLufs = v > -Infinity ? v : NO_READING;
    this.readings[at] = this.count >= blocks(SHORT_SEC) ? v : -Infinity;
    this.follow();
  }

  /** The current track: its estimate and how much of it passed the gates. */
  private measure(): { lufs: number; sec: number } {
    const g = gate(this.ring, FILE_DEFAULTS.absGateLufs, FILE_DEFAULTS.relGateOffsetLu, 0, this.count);
    let n = 0, loudest = -Infinity;
    for (let i = 0; i < this.count; i++) {
      if (this.ring[i] > g.threshold) n++;
      if (this.readings[i] > loudest) loudest = this.readings[i];
    }
    return { lufs: Math.max(g.lufs, loudest - LOUDEST_OFFSET_DB), sec: n * LIVE_HOP_SEC };
  }

  private newTrack() {
    const { lufs, sec } = this.measure();
    if (sec >= MIN_PRIOR_SEC) this.prior = lufs;
    this.ring.fill(0);
    this.count = this.pos = 0;
    this.short = newShortGate();
    this.moving = false;
    this.shortLufs = NO_READING;
  }

  private follow() {
    let { lufs, sec } = this.measure();
    if (this.prior === null && sec < MIN_FIRST_SEC) return;
    if (this.prior !== null) lufs = energyToLufs((lufsToEnergy(lufs) * sec + lufsToEnergy(this.prior) * PRIOR_WEIGHT_SEC) / (sec + PRIOR_WEIGHT_SEC));
    if (!(lufs > -Infinity)) return;
    this.lufs = lufs;
    const target = Math.max(LIVE_MIN_DB, Math.min(LIVE_MAX_DB, this.referenceLufs - lufs));
    const err = target - this.correctionDb;
    const settled = sec >= SETTLE_SEC;
    if (settled || err > 0) {
      if (Math.abs(err) >= START_DB) this.moving = true;
      else if (Math.abs(err) < STOP_DB) this.moving = false;
      if (!this.moving) return;
    }
    const rate = err < 0 ? (settled ? 0.3 : 3) : settled ? 0.2 : 0.05; // dB per second
    const max = rate * LIVE_HOP_SEC;
    this.correctionDb += Math.max(-max, Math.min(max, err));
  }
}

const newShortGate = () => new SlidingGate(blocks(SHORT_SEC), FILE_DEFAULTS.absGateLufs, FILE_DEFAULTS.relGateOffsetLu, false);

/** K-weighted 400 ms blocks every 100 ms. Feed it render quanta; `onBlock` gets each block's energy. */
export class LiveMeter {
  private kw: Cascade[];
  private hop: number;
  private n = 0;
  private acc = 0;
  private hops = new Float64Array(BLOCK_HOPS);
  private seen = 0;

  constructor(sr: number, private onBlock: (energy: number) => void, channels = 2) {
    this.kw = Array.from({ length: channels }, () => new Cascade(kWeighting(sr)));
    this.hop = Math.round(sr * LIVE_HOP_SEC);
  }

  process(input: ArrayLike<number>[]) {
    const len = input[0]?.length ?? 0;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < this.kw.length; c++) {
        const k = this.kw[c].step(input[c]?.[i] ?? 0);
        this.acc += k * k;
      }
      if (++this.n >= this.hop) {
        this.n = 0;
        this.hops[this.seen++ % BLOCK_HOPS] = this.acc / this.hop;
        this.acc = 0;
        if (this.seen >= BLOCK_HOPS) this.onBlock((this.hops[0] + this.hops[1] + this.hops[2] + this.hops[3]) / BLOCK_HOPS);
      }
    }
  }
}
