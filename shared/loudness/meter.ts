// Gated loudness after BS.1770 / EBU R128 from block energies (the weighted mean square of a 400 ms block).
// Integrated: all blocks, absolute and relative gate. Sliding: the same gates over the last windowSeconds, with
// Silence Hold. Works on numbers only, so the same code serves file analysis and a live meter.

/** Stands for "no reading" (silence) in profiles and frames. */
export const NO_READING = -99;

/** BS.1770: loudness of a weighted mean square. */
export const energyToLufs = (ms: number) => (ms > 0 ? -0.691 + 10 * Math.log10(ms) : -Infinity);
export const lufsToEnergy = (lufs: number) => Math.pow(10, (lufs + 0.691) / 10);

/** A reading for output: NO_READING for silence, else rounded to 0.1 dB. */
export const tenth = (db: number) => (db > NO_READING ? Math.round(db * 10) / 10 : NO_READING);

/**
 * The two gates over a list of block energies: drop blocks below absLufs, then those more than relLu (negative)
 * below the mean of what is left. lufs = -Infinity when nothing survives; threshold = the energy a block must exceed.
 */
export function gate(energies: ArrayLike<number>, absLufs: number, relLu: number, from = 0, to = energies.length): { lufs: number; threshold: number } {
  const abs = lufsToEnergy(absLufs);
  let sum = 0, n = 0;
  for (let i = from; i < to; i++) if (energies[i] > abs) { sum += energies[i]; n++; }
  if (n === 0) return { lufs: -Infinity, threshold: Infinity };
  const threshold = Math.max(abs, (sum / n) * Math.pow(10, relLu / 10));
  sum = 0; n = 0;
  for (let i = from; i < to; i++) if (energies[i] > threshold) { sum += energies[i]; n++; }
  return { lufs: n ? energyToLufs(sum / n) : -Infinity, threshold };
}

/**
 * Sliding gated loudness over the last `windowBlocks` blocks (one block per 100 ms hop), for live use or a timeline.
 * Silence Hold: while the newest block is below the absolute gate, or no block in the window passes the gates, the last
 * valid reading is kept (so a pause or the end of a fade does not read as silence and pull the EQ to full boost; the
 * first test also stops the reading from sliding down to the few quiet blocks left as the window empties).
 * Before the first valid reading it gives -Infinity.
 * No allocation per push (fits an AudioWorklet).
 */
export class SlidingGate {
  private ring: Float64Array;
  private pos = 0;
  private count = 0;
  /** The current reading (LUFS). */
  value = -Infinity;
  /** True while the reading is frozen by Silence Hold. */
  held = false;

  constructor(windowBlocks: number, private absLufs: number, private relLu: number, private hold = true) {
    this.ring = new Float64Array(Math.max(1, Math.round(windowBlocks)));
  }

  push(energy: number): number {
    this.ring[this.pos] = energy;
    this.pos = (this.pos + 1) % this.ring.length;
    this.count = Math.min(this.count + 1, this.ring.length);
    const lufs = gate(this.ring, this.absLufs, this.relLu, 0, this.count).lufs;
    const silent = lufs === -Infinity || !(energyToLufs(energy) > this.absLufs);
    this.held = silent && this.hold && this.value > -Infinity;
    if (!this.held) this.value = lufs;
    return this.value;
  }

  reset() { this.ring.fill(0); this.pos = this.count = 0; this.value = -Infinity; this.held = false; }
}
