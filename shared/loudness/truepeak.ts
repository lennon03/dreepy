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

/** No interpolated point is higher than this times the highest sample around it. */
const REACH = Math.max(...KERNELS.map((h) => h.reduce((s, v) => s + Math.abs(v), 0)));
const STRIDE = 32;

/** Tracks the true peak of one channel; `peak` is the largest absolute value since the last take(). */
export class TruePeak {
  private buf = new Float64Array(TAPS);
  private pos = 0;
  private line = new Float64Array(0);
  private highest = new Float64Array(0);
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

  /** push() for the n samples of x from 'from', in one loop. */
  run(x: Float32Array, from: number, n: number) {
    // the 15 samples before, oldest first, then the new ones, so each window lies in a row
    if (this.line.length < n + TAPS - 1) this.line = new Float64Array(n + TAPS - 1);
    const w = this.line;
    for (let k = 1; k < TAPS; k++) w[TAPS - 1 - k] = this.buf[(this.pos - k + TAPS) % TAPS]!;
    // one pass copies them in and finds each stride's highest sample: what follows is measured against the highest of all
    const strides = Math.ceil(n / STRIDE);
    if (this.highest.length < strides) this.highest = new Float64Array(strides);
    const highest = this.highest;
    let peak = this.peak, before = 0;
    for (let k = 0; k < TAPS - 1; k++) { const v = Math.abs(w[k]!); if (v > before) before = v; }
    for (let b = 0, i = 0; b < strides; b++) {
      let max = 0;
      for (const end = Math.min(n, i + STRIDE); i < end; i++) {
        const s = x[from + i]!, v = Math.abs(s);
        w[TAPS - 1 + i] = s;
        if (v > max) max = v;
      }
      highest[b] = max;
      if (max > peak) peak = max;
    }
    for (let b = 0, at = TAPS - 1, end = n + TAPS - 1; b < strides; b++, at += STRIDE) {
      // (the stride before holds the other samples these windows reach back to)
      const to = Math.min(end, at + STRIDE), max = Math.max(before, highest[b]!);
      before = highest[b]!;
      if (max * REACH <= peak) continue; // nothing between these samples can be higher than the peak so far
      for (let i = at; i < to; i++) {
        for (let p = 0; p < KERNELS.length; p++) {
          const h = KERNELS[p]!;
          const y = Math.abs(
            h[0]! * w[i]! + h[1]! * w[i - 1]! + h[2]! * w[i - 2]! + h[3]! * w[i - 3]! + h[4]! * w[i - 4]! + h[5]! * w[i - 5]! + h[6]! * w[i - 6]! + h[7]! * w[i - 7]! +
            h[8]! * w[i - 8]! + h[9]! * w[i - 9]! + h[10]! * w[i - 10]! + h[11]! * w[i - 11]! + h[12]! * w[i - 12]! + h[13]! * w[i - 13]! + h[14]! * w[i - 14]! + h[15]! * w[i - 15]!,
          );
          if (y > peak) peak = y;
        }
      }
    }
    this.peak = peak;
    for (let i = Math.max(0, n - TAPS); i < n; i++) { this.buf[this.pos] = x[from + i]!; this.pos = (this.pos + 1) % TAPS; }
  }

  /** The peak since the last take(), then starts over. */
  take(): number {
    const p = this.peak;
    this.peak = 0;
    return p;
  }
}
