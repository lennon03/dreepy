// Live sources (tab capture) cannot be measured first, so they get a slow correction instead of the song gain:
// the 10 s gated K-weighted LUFS window with Silence Hold, toward the reference level, limited to +-LIVE_MAX_DB.
// Pure TypeScript (runs in an AudioWorklet and in tests). Reuses only the plain K-weighted meter of shared/loudness.
import { Cascade, kWeighting, NO_READING, SlidingGate } from "./loudness";
import { FILE_DEFAULTS } from "./loudness/config";

export const LIVE_MAX_DB = 6; // the correction never goes past this either way
export const LIVE_RATE_DB_PER_SEC = 0.5; // how fast the correction may move: slow on purpose
export const LIVE_HOP_SEC = 0.1;
const BLOCK_HOPS = 4; // 400 ms blocks every 100 ms

/** Where the correction wants to be: reference minus the reading, clamped. No reading yet: 0. */
export function liveTargetDb(lufs: number, referenceLufs: number): number {
  if (!Number.isFinite(lufs) || lufs <= NO_READING) return 0;
  return Math.max(-LIVE_MAX_DB, Math.min(LIVE_MAX_DB, referenceLufs - lufs));
}

/** One step of `dtSec` from `currentDb` toward the target, no faster than `rateDbPerSec`. */
export function liveCorrectionStep(currentDb: number, lufs: number, referenceLufs: number, dtSec: number, rateDbPerSec = LIVE_RATE_DB_PER_SEC): number {
  const cur = Number.isFinite(currentDb) ? currentDb : 0;
  const d = liveTargetDb(lufs, referenceLufs) - cur;
  const max = Math.max(0, rateDbPerSec * dtSec);
  return cur + Math.max(-max, Math.min(max, d));
}

/** K-weighted 400 ms blocks every 100 ms -> SlidingGate over the window. Feed it render quanta; read `lufs` (NO_READING until the first valid one). */
export class LiveMeter {
  private kw: Cascade[];
  private hop: number;
  private n = 0;
  private acc = 0;
  private hops = new Float64Array(BLOCK_HOPS);
  private seen = 0;
  private gate: SlidingGate;
  lufs = NO_READING;
  held = false;

  constructor(sr: number, channels = 2, windowSec = FILE_DEFAULTS.windowSeconds, absGateLufs = FILE_DEFAULTS.absGateLufs, relGateLu = FILE_DEFAULTS.relGateOffsetLu) {
    this.kw = Array.from({ length: channels }, () => new Cascade(kWeighting(sr)));
    this.hop = Math.round(sr * LIVE_HOP_SEC);
    this.gate = new SlidingGate(windowSec / LIVE_HOP_SEC, absGateLufs, relGateLu, true);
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
        if (this.seen >= BLOCK_HOPS) {
          const v = this.gate.push((this.hops[0] + this.hops[1] + this.hops[2] + this.hops[3]) / BLOCK_HOPS);
          this.lufs = v > -Infinity ? v : NO_READING;
          this.held = this.gate.held;
        }
      }
    }
  }
}
