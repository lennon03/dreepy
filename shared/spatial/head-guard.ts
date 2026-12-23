// A turned head can give a higher peak than the song has facing front (measured: 2.6 dB more on the KU100 head), and the chain only keeps
// headroom for the peak that was measured there. This holds what the head turner puts out to that peak: the gain comes down before the
// sample that needs it (the output is one block late for that) and goes back slowly. Facing front it stays at 1. Pure: the worklet runs it.
import { TruePeak } from "../loudness/truepeak";

const RELEASE_SEC = 0.3;
/** Kept peaks are rounded to a hundredth of a dB. */
const ROUNDING_DB = 0.01;

export class PeakGuard {
  private held: [Float32Array, Float32Array];
  private heldPeak = 0;
  private gain = 1; // at the end of the last block given out
  private ceiling = 10 ** (ROUNDING_DB / 20);
  private peaks = [new TruePeak(), new TruePeak()];
  private release: number;
  constructor(private block: number, sampleRate: number) {
    this.held = [new Float32Array(block), new Float32Array(block)];
    this.release = 1 - Math.exp(-block / (RELEASE_SEC * sampleRate));
  }
  /** The song's true peak, dBFS: what may come out at most. */
  setPeakDb(db: number): void { this.ceiling = 10 ** (((Number.isFinite(db) ? db : 0) + ROUNDING_DB) / 20); }
  /** Takes a whole block of the two ears and writes the one before it in their place, turned down where it has to be. */
  run(left: Float32Array, right: Float32Array): void {
    let peak = 0;
    [left, right].forEach((ear, i) => { this.peaks[i]!.run(ear, 0, this.block); peak = Math.max(peak, this.peaks[i]!.take()); });
    const need = (p: number) => (p > this.ceiling ? this.ceiling / p : 1);
    const now = need(this.heldPeak);
    // the ramp starts and ends where the block given out allows it, and ends where the next one does
    const start = Math.min(this.gain, now), to = Math.min(now, need(peak), start + (1 - start) * this.release), step = (to - start) / this.block;
    [left, right].forEach((ear, i) => {
      const held = this.held[i]!;
      for (let k = 0; k < this.block; k++) {
        const out = held[k]! * (start + step * (k + 1));
        held[k] = ear[k]!;
        ear[k] = out;
      }
    });
    this.gain = to;
    this.heldPeak = peak;
  }
  /** Forgets the block it holds: what follows is not its continuation. */
  reset(): void {
    for (const h of this.held) h.fill(0);
    this.heldPeak = 0;
    this.gain = 1;
  }
}
