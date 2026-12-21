// Levels of a 7.1.4 render for the Spatial audio view: five bands per speaker, every 16 ms, one byte of dB each. Pure, runs in a worker.

/** OpenJOC's 7.1.4 channel order. Lb/Rb are behind, Ls/Rs at the sides, T* on the ceiling. */
export const CHANNELS = ["FL", "FR", "FC", "LFE", "Lb", "Rb", "Ls", "Rs", "TFL", "TFR", "TBL", "TBR"] as const;
export const NCH = CHANNELS.length, LFE = 3;
/** Upper edges in Hz of sub, bass, low-mid and presence; air is the rest. */
export const BAND_EDGES = [60, 250, 2000, 6000] as const;
export const NB = BAND_EDGES.length + 1;
/** Samples between two frames. Frame k is centred on sample k * HOP. */
export const HOP = 768;
export const FRAME_BYTES = NCH * NB;
const N = 2048;

const FLOOR = -100, STEP = 0.4;
/** Mean square to a byte: 0 is -100 dBFS or less, 255 is +2. */
export const toByte = (power: number): number => (power <= 1e-10 ? 0 : Math.min(255, Math.max(0, Math.round((10 * Math.log10(power) - FLOOR) / STEP))));
/** A byte back to a mean square (0 stays silence). */
export const POWER = Float64Array.from({ length: 256 }, (_, b) => (b ? 10 ** ((FLOOR + b * STEP) / 10) : 0));

/** The band of each FFT bin; bin 0 (the offset) is in none (-1). */
export const binBands = (bins: number, binHz: number): Int8Array => Int8Array.from({ length: bins }, (_, k) => {
  if (!k) return -1;
  const i = BAND_EDGES.findIndex((e) => k * binHz < e);
  return i < 0 ? NB - 1 : i;
});

const win = new Float32Array(N), cos = new Float32Array(N / 2), sin = new Float32Array(N / 2), rev = new Uint16Array(N);
let winPower = 0;
for (let i = 0; i < N; i++) {
  win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  winPower += win[i]! ** 2;
  for (let b = 0; b < 11; b++) if (i & (1 << b)) rev[i] = rev[i]! | (1 << (10 - b));
}
for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = -Math.sin((2 * Math.PI * i) / N); }
const re = new Float32Array(N), im = new Float32Array(N);
function fft(): void { // the input is already in bit-reversed order
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0, t = 0; k < half; k++, t += step) {
      const a = s + k, b = a + half, c = cos[t]!, d = sin[t]!;
      const xr = re[b]! * c - im[b]! * d, xi = re[b]! * d + im[b]! * c;
      re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a] = re[a]! + xr; im[a] = im[a]! + xi;
    }
  }
}

/** Takes PCM in order and hands out frames. After reset(at) the first frame is the first one whose whole window is known (or, from 0, frame 0). */
export class LevelMeter {
  private ring = Array.from({ length: NCH }, () => new Float32Array(N));
  private pos = 0; // sample after the last one taken
  private next = 0; // next frame
  private frame = new Uint8Array(FRAME_BYTES);
  private sums = new Float64Array(NB * 2);
  private bands: Int8Array;
  constructor(sampleRate: number, private out: (index: number, bytes: Uint8Array) => void) { this.bands = binBands(N / 2, sampleRate / N); this.reset(0); }

  /** The next sample pushed is `at`. */
  reset(at: number): void {
    for (const r of this.ring) r.fill(0);
    this.pos = at;
    this.next = at <= 0 ? 0 : Math.ceil((at + N / 2) / HOP);
  }
  /** `from`..`to` of planar channels (missing channels are silent). */
  push(ch: Float32Array[], from: number, to: number): void {
    while (from < to) {
      const n = Math.min(to - from, this.next * HOP + N / 2 - this.pos);
      for (let c = 0; c < NCH; c++) {
        const r = this.ring[c]!, s = ch[c];
        for (let i = 0; i < n; i++) r[(this.pos + i) & (N - 1)] = s ? s[from + i]! : 0;
      }
      this.pos += n;
      from += n;
      if (this.pos === this.next * HOP + N / 2) this.measure();
    }
  }
  /** The song's end: silence after it, so the last frames come out too. */
  finish(): void { this.push([], 0, N / 2); }

  private measure(): void {
    const { sums, bands, frame } = this, scale = 2 / (N * winPower);
    // two real channels per transform
    for (let c = 0; c < NCH; c += 2) {
      const a = this.ring[c]!, b = this.ring[c + 1]!;
      for (let i = 0; i < N; i++) { const j = rev[i]!, q = (this.pos + j) & (N - 1), w = win[j]!; re[i] = a[q]! * w; im[i] = b[q]! * w; }
      fft();
      sums.fill(0);
      for (let k = 1; k < N / 2; k++) {
        const m = N - k, band = bands[k]!;
        const ar = re[k]! + re[m]!, ai = im[k]! - im[m]!, br = im[k]! + im[m]!, bi = re[m]! - re[k]!;
        sums[band] = sums[band]! + ar * ar + ai * ai;
        sums[NB + band] = sums[NB + band]! + br * br + bi * bi;
      }
      for (let i = 0; i < NB * 2; i++) frame[c * NB + i] = toByte((sums[i]! / 4) * scale);
    }
    this.out(this.next++, frame);
  }
}
