// A small complex FFT, radix 2, with its Hann window. Pure.

export class Fft {
  /** Put sample `rev[i]` (times `win[rev[i]]`) into `re[i]` / `im[i]`, then run(). */
  readonly rev: Uint16Array;
  readonly win: Float32Array;
  readonly re: Float32Array;
  readonly im: Float32Array;
  /** Sum of the window squared. */
  readonly winPower: number = 0;
  private cos: Float32Array;
  private sin: Float32Array;
  constructor(readonly n: number) {
    const bits = Math.log2(n);
    this.rev = new Uint16Array(n); this.win = new Float32Array(n); this.re = new Float32Array(n); this.im = new Float32Array(n);
    this.cos = new Float32Array(n / 2); this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n; i++) {
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
      this.winPower += this.win[i]! ** 2;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) this.rev[i] = this.rev[i]! | (1 << (bits - 1 - b));
    }
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / n); this.sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  }
  run(): void {
    const { n, re, im, cos, sin } = this;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let s = 0; s < n; s += size) for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = s + k, b = a + half, c = cos[t]!, d = sin[t]!;
        const xr = re[b]! * c - im[b]! * d, xi = re[b]! * d + im[b]! * c;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a] = re[a]! + xr; im[a] = im[a]! + xi;
      }
    }
  }
}
