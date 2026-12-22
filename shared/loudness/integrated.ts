// Integrated loudness (BS.1770-4) of planar PCM, in one tight loop per channel: what a song's gain needs and nothing more
// (the lab's profile is analyze.ts). Both K-weighting stages and the sum of squares run per sample, at any sample rate.
// PCM is pushed in pieces of any size; only whole 100 ms hops count, as only whole 400 ms blocks do.
import { gate } from "./meter";
import { channelWeights, kWeighting } from "./kweight";

const HOPS = 4; // hops in a block
const TINY = 1e-30;

export class LoudnessMeter {
  private hop: number;
  private weights: number[];
  private state: Float64Array; // per channel: the two stages' two values, and the running hop's sum of squares
  private power: number[] = []; // weighted sum of squares of each whole hop, all channels
  private n = 0; // samples in the running hop

  /** `channels` in the order L R C LFE Ls Rs ... */
  constructor(private sampleRate: number, private channels: number) {
    this.hop = Math.round(sampleRate * 0.1);
    this.weights = channelWeights(channels);
    this.state = new Float64Array(channels * 5);
  }

  /** One array per channel, all the same length. */
  push(data: Float32Array[]) {
    const [pre, rlb] = kWeighting(this.sampleRate), len = data[0]?.length ?? 0, st = this.state;
    const { b0, b1, b2, a1, a2 } = pre!, { b0: e0, b1: e1, b2: e2, a1: f1, a2: f2 } = rlb!;
    for (let at = 0; at < len;) {
      const end = at + Math.min(len - at, this.hop - this.n);
      for (let c = 0; c < this.channels; c++) {
        if (!this.weights[c]) continue; // the LFE
        const x = data[c]!, s = c * 5;
        let z1 = st[s]!, z2 = st[s + 1]!, w1 = st[s + 2]!, w2 = st[s + 3]!, sum = st[s + 4]!;
        for (let i = at; i < end; i++) {
          const v = x[i]!, y = b0 * v + z1;
          z1 = b1 * v - a1 * y + z2;
          z2 = b2 * v - a2 * y;
          const u = e0 * y + w1;
          w1 = e1 * y - f1 * u + w2;
          w2 = e2 * y - f2 * u;
          sum += u * u;
        }
        // in silence the filters' state decays into denormal numbers, which the processor handles many times slower
        st[s] = z1 < TINY && z1 > -TINY ? 0 : z1;
        st[s + 1] = z2 < TINY && z2 > -TINY ? 0 : z2;
        st[s + 2] = w1 < TINY && w1 > -TINY ? 0 : w1;
        st[s + 3] = w2 < TINY && w2 > -TINY ? 0 : w2;
        st[s + 4] = sum;
      }
      this.n += end - at;
      at = end;
      if (this.n === this.hop) this.endHop();
    }
  }

  private endHop() {
    let p = 0;
    for (let c = 0; c < this.channels; c++) { p += this.weights[c]! * this.state[c * 5 + 4]!; this.state[c * 5 + 4] = 0; }
    this.power.push(p);
    this.n = 0;
  }

  /** LUFS so far, or null for silence and for less than one block of audio. */
  lufs(): number | null {
    const h = this.power, blocks = new Float64Array(Math.max(0, h.length - HOPS + 1));
    for (let b = 0; b < blocks.length; b++) blocks[b] = (h[b]! + h[b + 1]! + h[b + 2]! + h[b + 3]!) / (this.hop * HOPS);
    const { lufs } = gate(blocks, -70, -10);
    return lufs === -Infinity ? null : lufs;
  }
}

/** The loudness of a whole song at once. */
export function integratedLoudness(channels: Float32Array[], sampleRate: number): number | null {
  const m = new LoudnessMeter(sampleRate, channels.length);
  m.push(channels);
  return m.lufs();
}
