// Direct to DAC, the worklet's chunks. No imports: the audio thread's scope has little of a page's (no structuredClone).

/** Frames a chunk holds: 10 ms at 48 kHz, few enough messages and little delay. */
export const TAP_FRAMES = 480;

/** Left and right in, interleaved chunks of `frames` frames out. */
export class Tap {
  private buf: Float32Array<ArrayBuffer>;
  private n = 0;
  constructor(private frames = TAP_FRAMES) { this.buf = new Float32Array(frames * 2); }
  push(left: Float32Array, right: Float32Array, out: (chunk: Float32Array<ArrayBuffer>) => void): void {
    for (let i = 0; i < left.length; i++) {
      this.buf[2 * this.n] = left[i]!;
      this.buf[2 * this.n + 1] = right[i]!;
      if (++this.n === this.frames) {
        out(this.buf);
        this.buf = new Float32Array(this.frames * 2);
        this.n = 0;
      }
    }
  }
}
