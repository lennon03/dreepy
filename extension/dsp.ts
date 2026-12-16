// The live processor, as a plain class (the worklet is a thin wrapper), so it can run anywhere. Stereo in, stereo out.
// Sidechain: K-weighted energy -> 400 ms blocks every 100 ms -> SlidingGate (gates + Silence Hold) -> level to phon ->
// Ballistics. Bass/mid tilt: two band energies, slowly smoothed. Every hop the EQ target is planned with the core's
// isoEqFor (tilt scaled bass, mud dip, boost clamps); every audio block the applied gains glide to the target and the
// biquads get new coefficients (state kept, so no zipper noise). Main path: high pass -> EQ -> lookahead peak limiter.
import { Ballistics, Biquad, Cascade, energyToLufs, bassScaleOf, isoEqFor, kWeighting, levelToPhon, NO_READING, pass, rbj, SlidingGate, type IsoEqTable, type LoudnessConfig } from "../shared/loudness";
import type { Filter } from "../shared/types";
import type { Telemetry } from "./messages";

const CH = 2;
const HOP_SEC = 0.1;
const BLOCK_HOPS = 4; // 400 ms
const GLIDE_SEC = 0.05; // time constant of the applied EQ gains towards the target
const TILT_SEC = 2; // time constant of the bass/mid ratio
const LOOKAHEAD_SEC = 0.003;
const LIMITER_ATTACK_SEC = 0.0005;
const LIMITER_RELEASE_SEC = 0.08;

const bandPass = (lo: number, hi: number, sr: number) => new Cascade([pass("hp", lo, sr), pass("lp", hi, sr)]);

export class LiveEq {
  private cfg: LoudnessConfig;
  private table: IsoEqTable;
  // sidechain
  private kw: Cascade[];
  private low: Cascade[];
  private mid: Cascade[];
  private hop: number;
  private n = 0; // samples into the current hop
  private accK = 0; private accLow = 0; private accMid = 0;
  private hops = new Float64Array(BLOCK_HOPS);
  private hopsSeen = 0;
  private gate!: SlidingGate;
  private gateKey = "";
  private ballistics!: Ballistics;
  private ballKey = "";
  private tiltDb = NaN;
  private bassScale = 1;
  private phon = NaN;
  // main path
  private hp: Biquad[] = [];
  private shape: Filter[] = []; // the bands (freq, q, type) as planned last
  private target = new Float64Array(0);
  private applied = new Float64Array(0);
  private eq: Biquad[][] = [];
  // limiter
  private delay: Float32Array[];
  private dPos = 0;
  private env = 1;
  private minEnv = 1;
  private latest: Telemetry = { lufs: NO_READING, phon: 0, gainsDb: [], bassToMidDb: 0, bassScale: 1, limiterDb: 0, held: false };

  constructor(private sr: number, cfg: LoudnessConfig, table: IsoEqTable) {
    this.kw = Array.from({ length: CH }, () => new Cascade(kWeighting(sr)));
    this.low = Array.from({ length: CH }, () => bandPass(30, 120, sr));
    this.mid = Array.from({ length: CH }, () => bandPass(300, 3000, sr));
    this.hop = Math.round(sr * HOP_SEC);
    this.delay = Array.from({ length: CH }, () => new Float32Array(Math.max(1, Math.round(sr * LOOKAHEAD_SEC))));
    this.cfg = cfg;
    this.table = table;
    this.configure(cfg, table);
  }

  /** New settings (and EQ table, if the reference changed). Filter state and meters are kept where the shape allows. */
  configure(cfg: LoudnessConfig, table: IsoEqTable) {
    this.cfg = cfg;
    this.table = table;
    const gk = `${cfg.windowSeconds}|${cfg.absGateLufs}|${cfg.relGateOffsetLu}|${cfg.silenceHoldEnabled}`;
    if (gk !== this.gateKey) { this.gate = new SlidingGate(cfg.windowSeconds / HOP_SEC, cfg.absGateLufs, cfg.relGateOffsetLu, cfg.silenceHoldEnabled); this.gateKey = gk; }
    const bk = `${cfg.attackMs}|${cfg.releaseMs}|${cfg.deadbandDb}`;
    if (bk !== this.ballKey) { this.ballistics = new Ballistics(cfg.attackMs, cfg.releaseMs, cfg.deadbandDb, HOP_SEC, this.ballistics?.value ?? NaN); this.ballKey = bk; }
    this.hp = cfg.subSonicHpfHz > 0 ? Array.from({ length: CH }, () => new Biquad(pass("hp", cfg.subSonicHpfHz, this.sr))) : [];
    const bands = this.plan(table.refPhon); // the shape at the reference: flat, with the right band count
    if (bands.length !== this.target.length) {
      this.target = new Float64Array(bands.length);
      this.applied = new Float64Array(bands.length);
      this.eq = Array.from({ length: CH }, () => bands.map((b) => new Biquad(rbj({ ...b, gainDb: 0 }, this.sr))));
    }
    this.shape = bands;
    this.replan();
  }

  private plan(phon: number): Filter[] {
    return isoEqFor(this.table, phon, this.bassScale, this.cfg);
  }

  /** The EQ target for the current reading. No reading yet: flat. */
  private replan() {
    const bands = Number.isFinite(this.phon) ? this.plan(this.phon) : this.plan(this.table.refPhon);
    this.shape = bands;
    bands.forEach((b, i) => (this.target[i] = Number.isFinite(this.phon) ? b.gainDb : 0));
  }

  /** One hop (100 ms) of sidechain results: the level, the tilt, a new EQ target. */
  private endHop() {
    const e = this.accK / this.hop, low = this.accLow / this.hop, mid = this.accMid / this.hop;
    this.accK = this.accLow = this.accMid = 0;
    this.hops[this.hopsSeen++ % BLOCK_HOPS] = e;
    if (this.hopsSeen < BLOCK_HOPS) return;
    const block = (this.hops[0] + this.hops[1] + this.hops[2] + this.hops[3]) / BLOCK_HOPS;
    const lufs = this.gate.push(block);
    // the tilt follows only audible blocks, slowly
    if (energyToLufs(block) > this.cfg.absGateLufs) {
      const raw = Math.max(-12, Math.min(12, 10 * Math.log10((low + 1e-20) / (mid + 1e-20))));
      this.tiltDb = Number.isNaN(this.tiltDb) ? raw : this.tiltDb + (1 - Math.exp(-HOP_SEC / TILT_SEC)) * (raw - this.tiltDb);
    }
    this.bassScale = this.cfg.spectralTiltEnabled && !Number.isNaN(this.tiltDb) ? bassScaleOf(this.tiltDb, this.cfg) : 1;
    if (lufs > -Infinity) this.phon = this.ballistics.next(levelToPhon(lufs, this.cfg));
    this.replan();
    this.latest.lufs = lufs > -Infinity ? lufs : NO_READING;
    this.latest.phon = Number.isFinite(this.phon) ? this.phon : 0;
    this.latest.bassToMidDb = Number.isNaN(this.tiltDb) ? 0 : this.tiltDb;
    this.latest.bassScale = this.bassScale;
    this.latest.held = this.gate.held;
  }

  /** Processes one render quantum (any length). `input` may have fewer channels than 2 (missing ones are silent). */
  process(input: Float32Array[], output: Float32Array[]) {
    const len = output[0].length, sr = this.sr;
    // sidechain on the unmodified input
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < CH; c++) {
        const x = input[c]?.[i] ?? 0;
        const k = this.kw[c].step(x), l = this.low[c].step(x), m = this.mid[c].step(x);
        this.accK += k * k; this.accLow += l * l; this.accMid += m * m;
      }
      if (++this.n >= this.hop) { this.n = 0; this.endHop(); }
    }
    // glide the applied gains towards the target, new coefficients for this block
    const a = 1 - Math.exp(-len / sr / GLIDE_SEC);
    for (let b = 0; b < this.applied.length; b++) {
      const d = this.target[b] - this.applied[b];
      if (Math.abs(d) < 1e-4 && this.applied[b] === this.target[b]) continue;
      this.applied[b] = Math.abs(d) < 1e-4 ? this.target[b] : this.applied[b] + a * d;
      const c = rbj({ ...this.shape[b], gainDb: this.applied[b] }, sr);
      for (let ch = 0; ch < CH; ch++) this.eq[ch][b].set(c);
    }
    // main path: high pass, EQ, limiter
    const ceil = Math.pow(10, this.cfg.ceilingDbtp / 20);
    const att = Math.exp(-1 / (sr * LIMITER_ATTACK_SEC)), rel = Math.exp(-1 / (sr * LIMITER_RELEASE_SEC));
    const dl = this.delay[0].length;
    const y = [0, 0];
    for (let i = 0; i < len; i++) {
      let peak = 0;
      for (let c = 0; c < CH; c++) {
        let x = input[c]?.[i] ?? 0;
        if (this.hp.length) x = this.hp[c].step(x);
        for (let b = 0; b < this.eq[c].length; b++) x = this.eq[c][b].step(x);
        y[c] = x;
        peak = Math.max(peak, Math.abs(x));
      }
      const want = peak > ceil ? ceil / peak : 1;
      this.env = want < this.env ? want + (this.env - want) * att : 1 + (this.env - 1) * rel;
      if (this.env < this.minEnv) this.minEnv = this.env;
      for (let c = 0; c < CH; c++) {
        const d = this.delay[c], old = d[this.dPos];
        d[this.dPos] = y[c];
        const o = old * this.env;
        if (output[c]) output[c][i] = o > ceil ? ceil : o < -ceil ? -ceil : o; // the safety clip, in case the attack was not fast enough
      }
      this.dPos = (this.dPos + 1) % dl;
    }
  }

  /** Current numbers for the popup; the limiter's reduction is the deepest one since the last call. */
  telemetry(): Telemetry {
    const t = this.latest;
    t.gainsDb = Array.from(this.applied);
    t.limiterDb = 20 * Math.log10(this.minEnv);
    this.minEnv = this.env;
    return t;
  }
}
