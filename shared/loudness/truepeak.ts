// A simple true peak estimate: 4x oversampling by windowed-sinc interpolation (16 taps per phase), so peaks between
// samples are seen. Close to the BS.1770 meter without its exact filter; e.g. an fs/4 sine sampled at 45 degrees,
// whose samples sit at 0 dBFS, reads about +3 dBTP.
const TAPS = 16, PHASES = 4;

/** The interpolation filters for phases 1..3 (phase 0 is the sample itself), each normalized to unity gain. */
const KERNELS: Float64Array[] = Array.from({ length: PHASES - 1 }, (_, p) => {
  const h = new Float64Array(TAPS);
  let sum = 0;
  for (let k = 0; k < TAPS; k++) {
    const t = k - TAPS / 2 + (p + 1) / PHASES; // distance from the point being interpolated, in samples
    const sinc = Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    h[k] = sinc * 0.5 * (1 + Math.cos((Math.PI * t) / (TAPS / 2))); // Hann window
    sum += h[k];
  }
  return h.map((v) => v / sum);
});

/** Tracks the true peak of one channel; `peak` is the largest absolute value since the last take(). */
export class TruePeak {
  private buf = new Float64Array(TAPS);
  private pos = 0;
  peak = 0;

  push(x: number) {
    this.buf[this.pos] = x;
    this.pos = (this.pos + 1) % TAPS;
    let m = Math.abs(x);
    for (const h of KERNELS) {
      let y = 0;
      // buf[pos - 1 - k] is the sample k steps back
      for (let k = 0; k < TAPS; k++) y += h[k] * this.buf[(this.pos - 1 - k + 2 * TAPS) % TAPS];
      if (Math.abs(y) > m) m = Math.abs(y);
    }
    if (m > this.peak) this.peak = m;
  }

  /** The peak since the last take(), then starts over. */
  take(): number {
    const p = this.peak;
    this.peak = 0;
    return p;
  }
}
