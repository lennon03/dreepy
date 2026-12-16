// Smoothing of control timelines (one value per hop, e.g. the sliding LUFS every 100 ms).
// Files: zero-phase, since the whole timeline is known, so a change starts before the moment it happens.
// Live: causal attack / release ballistics, which can only follow.

/**
 * Forward-backward one-pole smoothing: no lag and no overshoot, the kernel is symmetric. The time constant is a third
 * of `lookaheadSec`, so the response to a step has mostly settled within lookaheadSec on either side of it.
 * Each pass starts at its edge value, so the ends do not ramp in from zero.
 */
export function zeroPhaseSmooth(values: ArrayLike<number>, hopSec: number, lookaheadSec: number): number[] {
  const n = values.length, out = Array.from(values);
  if (n === 0 || !(lookaheadSec > 0)) return out;
  const a = Math.exp(-hopSec / (lookaheadSec / 3));
  for (let i = 1; i < n; i++) out[i] = a * out[i - 1] + (1 - a) * out[i];
  for (let i = n - 2; i >= 0; i--) out[i] = a * out[i + 1] + (1 - a) * out[i];
  return out;
}

/**
 * Asymmetric one-pole ballistics for live use: rising input follows the attack time, falling input the release time
 * (loudness up: the EQ boost goes down fast; loudness down: the boost comes back slowly). Changes within the deadband
 * are ignored, so the output does not wobble. No allocation per step.
 */
export class Ballistics {
  private up: number;
  private down: number;
  value: number;

  constructor(attackMs: number, releaseMs: number, private deadbandDb: number, stepSec: number, initial = NaN) {
    this.up = Math.exp(-stepSec / Math.max(attackMs / 1000, 1e-6));
    this.down = Math.exp(-stepSec / Math.max(releaseMs / 1000, 1e-6));
    this.value = initial;
  }

  next(x: number): number {
    if (Number.isNaN(this.value)) return (this.value = x); // the first value is taken as it is
    const d = x - this.value;
    if (Math.abs(d) <= this.deadbandDb) return this.value;
    const a = d > 0 ? this.up : this.down;
    return (this.value = a * this.value + (1 - a) * x);
  }
}

/** Ballistics over a whole timeline (to compare a file with what the live version would do). */
export function causalSmooth(values: ArrayLike<number>, hopSec: number, attackMs: number, releaseMs: number, deadbandDb = 0): number[] {
  const b = new Ballistics(attackMs, releaseMs, deadbandDb, hopSec);
  return Array.from(values, (v) => b.next(v));
}
