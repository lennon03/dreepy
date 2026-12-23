// Plain class, no reactivity, no store: it only imports shared/ code, so the extension's offscreen page can run it too.
// It only ever receives a MathResult computed by shared/math.ts.
// With a MediaStream (tab capture) instead of the element, the song's loudness is estimated live (shared/liveCorrection.ts) and fed to
// computeLevel through liveTrack(). A cut goes through ReplayGain like a song's own; a boost goes through the live gain and limiter:
// element or stream -> ReplayGain -> [live boost -> limiter -> makeup trim, streams only] -> ... (the rest is the same).
import { wavRate } from "../../shared/convolution";
import { PLAYER_MIN_DB, REFERENCE_LUFS } from "../../shared/defaults";
import { LiveTracker } from "../../shared/liveCorrection";
import { shelfParts } from "../../shared/math";
import type { Filter, MathResult } from "../../shared/types";

const RAMP = 0.03; // seconds
const MAX_SLOTS = 64;
const LIVE_GLIDE = 0.3; // seconds: a live source's gains glide from one correction step to the next
const LIMIT_DB = -1;
const LIMIT_RATIO = 20;
/** DynamicsCompressorNode adds makeup gain on its own (Web Audio: the full-scale reduction to the power 0.6). Taken off after it. */
export const LIMITER_MAKEUP_DB = -0.6 * (LIMIT_DB - LIMIT_DB / LIMIT_RATIO);

const fin = (x: number, fallback: number) => (Number.isFinite(x) ? x : fallback);
const lin = (db: number) => Math.pow(10, fin(db, 0) / 20);

/** What the popup shows for a live source. lufs (the track's estimate) and shortLufs (last 10 s) are -99 without a reading. */
export interface LiveReadings { lufs: number; shortLufs: number; correctionDb: number; limiterDb: number; held: boolean; on: boolean }

interface Slot { node: BiquadFilterNode; used: boolean }
/** A shelf with Q: high, band and low pass side by side (see shelfParts). All gains at 1 is transparent. */
interface Shelf { in: GainNode; out: GainNode; parts: BiquadFilterNode[]; gains: GainNode[]; used: boolean }

interface Targets {
  rg: number; // linear
  cutDb: number;
  cut: number; // linear, <= 1
  vol: number; // linear, 0..1
  fixed: Filter[];
  vols: Filter[];
  shelves: Filter[]; // from both
}

export class Engine {
  ctx: AudioContext | null = null;
  el!: HTMLAudioElement;
  /** A host's own output (core/host.ts): the context's rate, and a node between the chain and the destination. */
  private rate: number | undefined;
  private sink: AudioNode | null = null;
  private pure = false;
  private rg!: GainNode;
  private lab!: GainNode; // the loudness lab's gain; 1 when the lab is off
  private labFilters: BiquadFilterNode[] = []; // its adaptive EQ (native shelves have the fixed Q the lab's shelves use)
  private cut!: GainNode;
  // live source only (null for the element, so its graph is unchanged)
  private stream: MediaStream | null = null;
  private src: AudioNode | null = null;
  private liveGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private meter: AudioWorkletNode | null = null;
  private liveOn = false;
  private trim: GainNode | null = null; // takes the limiter's makeup gain off
  private tracker = new LiveTracker(REFERENCE_LUFS);
  private sentDb = 0; // what onLiveChange last reported
  private sentLufs = -99;
  /** Live source only: the estimate or the correction moved enough to compute the level again (with liveTrack()). */
  onLiveChange: (() => void) | null = null;
  private volume!: GainNode;
  private brirIn!: GainNode; // stereo in (mono is widened)
  private brirOut!: GainNode;
  private brirWet: GainNode | null = null; // trim -> brirOut; null until a file is decoded
  private brirSplit: ChannelSplitterNode | null = null;
  private brirRaw: ArrayBuffer | null = null;
  private brirOn = false;
  private brirDb = 0;
  private brirBypass = false;
  private brirSeq = 0;
  /** Taps the signal after the EQ and before the player volume, for the sidebar visualiser. Not connected to the speakers. */
  analyser: AnalyserNode | null = null;
  private fixedSlots: Slot[] = [];
  private volSlots: Slot[] = [];
  private shelfSlots: Shelf[] = [];
  private held = true; // output kept silent until release()
  private lastCutDb = 0;
  private test: AudioBufferSourceNode | null = null;

  constructor() { this.newElement(); }

  private newElement() {
    this.el = new Audio();
    this.el.preload = "auto";
    this.el.crossOrigin = "anonymous";
  }

  /**
   * A host's own output: another context rate (undefined: the browser's), or none of the host's node any more. The graph is dropped
   * (start() builds it again) with its element, which only one context can ever capture. Only while silent. True when it did.
   */
  retune(rate: number | undefined, sink: boolean): boolean {
    if (rate === this.rate && (sink || !this.sink)) return false;
    this.rate = rate;
    if (!this.ctx) return false;
    this.close();
    this.sink = this.analyser = this.brirWet = this.brirSplit = this.brirDry = this.test = null;
    this.fixedSlots = []; this.volSlots = []; this.shelfSlots = []; this.labFilters = [];
    this.held = true;
    this.el.removeAttribute("src");
    this.el.load();
    this.newElement();
    return true;
  }

  /** Puts the host's node where the speakers were. */
  async setSink(make: (ctx: AudioContext) => Promise<AudioNode>): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.sink) return;
    const node = await make(ctx);
    if (this.ctx !== ctx || this.sink) return;
    this.sink = node;
    this.rewire();
  }

  /**
   * The song goes to the host's sink as it is, past every gain and filter (the app's Pure). Only ever into the sink, never to the
   * speakers: without one this does nothing, and retune() drops the sink, so a fallback always has the whole chain.
   */
  setPure(on: boolean): void {
    if (on === this.pure) return;
    this.pure = on;
    this.output();
  }

  private output() {
    const { ctx, src, sink } = this;
    if (!ctx || !this.volume) return;
    try { this.volume.disconnect(); } catch {}
    if (src && sink) { try { src.disconnect(sink); } catch {} }
    if (this.pure && src && sink) src.connect(sink);
    else this.volume.connect(sink ?? ctx.destination);
  }

  get ready() { return this.ctx !== null; }
  get sampleRate() { return this.ctx?.sampleRate ?? 48000; }

  /**
   * Call from a user gesture (the extension: after capture starts). Builds the graph with every gain at its final value and the output silent.
   * With `stream` the source is that MediaStream instead of the element (then call startLive() to measure it).
   */
  start(live: MathResult, stream?: MediaStream): void {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: "playback", ...(this.rate ? { sampleRate: this.rate } : {}) });
      this.ctx = ctx;
      let src: AudioNode;
      if (stream) {
        this.stream = stream;
        src = ctx.createMediaStreamSource(stream);
        this.liveGain = ctx.createGain();
        this.limiter = ctx.createDynamicsCompressor();
        this.limiter.threshold.value = LIMIT_DB;
        this.limiter.knee.value = 0;
        this.limiter.attack.value = 0.003;
        this.limiter.release.value = 0.1;
        this.limiter.ratio.value = 1; // no reduction until the correction is on
        this.trim = ctx.createGain();
      } else src = ctx.createMediaElementSource(this.el);
      this.src = src;
      this.rg = ctx.createGain();
      this.lab = ctx.createGain();
      this.cut = ctx.createGain();
      this.volume = ctx.createGain();
      this.brirIn = ctx.createGain();
      this.brirOut = ctx.createGain();
      this.brirIn.channelCount = 2;
      this.brirIn.channelCountMode = "explicit";
      this.brirIn.connect(this.brirOut); // bypass; the convolution is added by applyBrir()
      // Everything starts silent and at the correct values before anything is connected to the output.
      this.rg.gain.value = 1;
      this.cut.gain.value = 0;
      this.volume.gain.value = 0;
      src.connect(this.rg);
      this.rewire();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.8;
      // Tapped before the player volume (and its silent hold), so a low volume or the start-up hold does not flatten the picture to nothing.
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -15;
      this.brirOut.connect(this.analyser);
      this.held = true;
      this.applyDirect(live);
      if (this.brirRaw) void this.applyBrir(true).catch(() => {});
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** How long after `el.currentTime` a sample is heard, in seconds. */
  get outputLatency(): number { return this.ctx ? fin(this.ctx.baseLatency, 0) + fin(this.ctx.outputLatency, 0) : 0; }

  /** Two analysers (left, right) on the song itself, before any gain or filter, for the Spatial audio view. Null before start(). stop() takes them off again. */
  tapSong(fftSize: number): { left: AnalyserNode; right: AnalyserNode; stop(): void } | null {
    const { ctx, src } = this;
    if (!ctx || !src) return null;
    const wide = ctx.createGain(), split = ctx.createChannelSplitter(2);
    wide.channelCount = 2;
    wide.channelCountMode = "explicit"; // a mono song is on both sides
    src.connect(wide).connect(split);
    const [left, right] = [0, 1].map((i) => {
      const a = ctx.createAnalyser();
      a.fftSize = fftSize;
      a.smoothingTimeConstant = 0;
      split.connect(a, i);
      return a;
    });
    return { left: left!, right: right!, stop() { src.disconnect(wide); wide.disconnect(); split.disconnect(); } };
  }

  /** Puts `node` right after the song, for good (the web version's head turner, which passes stereo on unchanged). Call after start(). */
  insertHead(node: AudioNode): void {
    const { src } = this;
    if (!src) return;
    src.connect(node).connect(this.rg);
    src.disconnect(this.rg);
  }

  /** Loop `samples` through the same chain as songs, fading in over `fadeSec`. Call after start(). */
  playTest(samples: Float32Array<ArrayBuffer>, fadeSec = 0): void {
    if (!this.ctx) return;
    this.stopTest();
    const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buf.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (fadeSec > 0) {
      const fade = this.ctx.createGain();
      fade.gain.setValueAtTime(0, this.ctx.currentTime);
      fade.gain.linearRampToValueAtTime(1, this.ctx.currentTime + fadeSec);
      src.connect(fade).connect(this.rg);
    } else src.connect(this.rg);
    src.start();
    this.test = src;
  }

  /** Call when the output is silent (after hold()). */
  stopTest(): void {
    if (!this.test) return;
    this.test.stop();
    this.test.disconnect();
    this.test = null;
  }

  /** The chain as [input, output] pairs. */
  private chain(): [AudioNode, AudioNode][] {
    const one = (n: AudioNode): [AudioNode, AudioNode] => [n, n];
    return [
      one(this.rg), ...(this.liveGain && this.limiter && this.trim ? [one(this.liveGain), one(this.limiter), one(this.trim)] : []), one(this.lab), ...this.labFilters.map(one), ...this.fixedSlots.map((s) => one(s.node)), ...this.volSlots.map((s) => one(s.node)),
      ...this.shelfSlots.map((s): [AudioNode, AudioNode] => [s.in, s.out]), one(this.cut), [this.brirIn, this.brirOut], one(this.volume),
    ];
  }

  private rewire() {
    const nodes = this.chain();
    // only outputs are disconnected, so the inside of a shelf stays wired
    for (const [, out] of nodes) { try { out.disconnect(); } catch {} }
    for (let i = 0; i < nodes.length - 1; i++) nodes[i][1].connect(nodes[i + 1][0]);
    // the last node is connected to the destination by start()
    this.output();
    if (this.analyser) { try { this.brirOut.connect(this.analyser); } catch {} }
  }

  private newShelf(ctx: AudioContext): Shelf {
    const input = ctx.createGain(), out = ctx.createGain();
    const gains: GainNode[] = [];
    const parts = (["highpass", "bandpass", "lowpass"] as const).map((type) => {
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = type;
      f.frequency.value = 1000;
      f.Q.value = type === "bandpass" ? Math.SQRT1_2 : 20 * Math.log10(Math.SQRT1_2); // pass filters take Q in dB
      input.connect(f).connect(g).connect(out);
      gains.push(g);
      return f;
    });
    return { in: input, out, parts, gains, used: false };
  }

  private ensureSlots(fixedN: number, volN: number, shelfN: number) {
    if (!this.ctx) return;
    let grew = false;
    const grow = (arr: Slot[], n: number) => {
      while (arr.length < Math.min(n, MAX_SLOTS)) {
        const node = this.ctx!.createBiquadFilter();
        node.type = "peaking";
        node.gain.value = 0; // transparent when inserted
        node.frequency.value = 1000;
        node.Q.value = 1;
        arr.push({ node, used: false });
        grew = true;
      }
    };
    grow(this.fixedSlots, fixedN);
    grow(this.volSlots, volN);
    while (this.shelfSlots.length < Math.min(shelfN, MAX_SLOTS)) { this.shelfSlots.push(this.newShelf(this.ctx)); grew = true; }
    if (grew) this.rewire();
  }

  private targets(live: MathResult): Targets {
    const pv = fin(live.playerVolumeDb, PLAYER_MIN_DB);
    const vol = pv <= PLAYER_MIN_DB || live.silent ? 0 : Math.min(1, lin(pv));
    const cutDb = Math.min(0, fin(live.clipCutDb, 0)) + Math.min(0, fin(live.capCutDb, 0));
    const clean = (f: Filter): Filter => ({
      freq: Math.min(Math.max(fin(f.freq, 1000), 10), this.sampleRate / 2 * 0.99),
      q: Math.min(Math.max(fin(f.q, 1), 0.01), 1000),
      gainDb: Math.min(Math.max(fin(f.gainDb, 0), -60), 60),
      type: f.type,
    });
    const vols = live.groups.flatMap((g) => g.filters);
    return {
      rg: Math.min(lin(live.replayGainDb), 100),
      cutDb,
      cut: Math.min(1, lin(cutDb)),
      vol,
      fixed: live.fixed.filter((f) => !f.type).slice(0, MAX_SLOTS).map(clean),
      vols: vols.filter((f) => !f.type).slice(0, MAX_SLOTS).map(clean),
      shelves: [...live.fixed, ...vols].filter((f) => f.type).slice(0, MAX_SLOTS).map(clean),
    };
  }

  private setNow(p: AudioParam, v: number) {
    const t = this.ctx!.currentTime;
    p.cancelScheduledValues(0);
    p.setValueAtTime(v, t);
  }

  private rampTo(p: AudioParam, v: number, delay: number, dur = RAMP) {
    const t = this.ctx!.currentTime;
    if (typeof p.cancelAndHoldAtTime === "function") p.cancelAndHoldAtTime(t);
    else p.cancelScheduledValues(t);
    const cur = fin(p.value, v);
    p.setValueAtTime(cur, t);
    if (delay > 0) p.setValueAtTime(cur, t + delay);
    p.linearRampToValueAtTime(v, t + delay + dur);
  }

  /** Set every node immediately (only while the output is silent). */
  applyDirect(live: MathResult): void {
    if (!this.ctx) return;
    const tg = this.targets(live);
    this.ensureSlots(tg.fixed.length, tg.vols.length, tg.shelves.length);
    this.forSlots(this.fixedSlots, tg.fixed, (p, v) => this.setNow(p, v), true);
    this.forSlots(this.volSlots, tg.vols, (p, v) => this.setNow(p, v), true);
    this.forShelves(tg.shelves, (p, v) => this.setNow(p, v), true);
    this.setNow(this.rg.gain, tg.rg);
    this.setNow(this.cut.gain, tg.cut);
    this.setNow(this.volume.gain, this.held ? 0 : tg.vol);
    this.lastCutDb = tg.cutDb;
  }

  private forSlots(slots: Slot[], wanted: Filter[], set: (p: AudioParam, v: number) => void, direct: boolean) {
    slots.forEach((s, i) => {
      const w = wanted[i];
      const n = s.node;
      if (!w) {
        if (s.used) { set(n.gain, 0); s.used = false; }
        return;
      }
      if (!s.used || direct) {
        // the slot was transparent: move it to its place before its gain rises
        this.setNow(n.frequency, w.freq);
        this.setNow(n.Q, w.q);
        s.used = true;
      } else {
        set(n.frequency, w.freq);
        set(n.Q, w.q);
      }
      set(n.gain, w.gainDb);
    });
  }

  private forShelves(wanted: Filter[], set: (p: AudioParam, v: number) => void, direct: boolean) {
    this.shelfSlots.forEach((s, i) => {
      const w = wanted[i];
      if (!w) {
        if (s.used) { for (const g of s.gains) set(g.gain, 1); s.used = false; }
        return;
      }
      const t = shelfParts(w, this.sampleRate);
      const move = !s.used || direct ? (p: AudioParam, v: number) => this.setNow(p, v) : set;
      s.used = true;
      s.parts.forEach((f) => {
        move(f.frequency, t.freq);
        move(f.Q, f.type === "bandpass" ? t.q : 20 * Math.log10(t.q));
      });
      s.gains.forEach((g, k) => set(g.gain, t.gains[k]));
    });
  }

  /**
   * The loudness lab's stage: a gain and adaptive filters, followed over `rampSec` (0 = at once, only while silent). null = off.
   * Filters are created when first needed (call it while silent then: the chain is rewired).
   */
  setLab(t: { gainDb: number; filters: Filter[] } | null, rampSec: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const want = t?.filters ?? [];
    let grew = false;
    while (this.labFilters.length < want.length && this.labFilters.length < MAX_SLOTS) {
      const n = ctx.createBiquadFilter();
      n.gain.value = 0;
      this.labFilters.push(n);
      grew = true;
    }
    if (grew) this.rewire();
    const set = (p: AudioParam, v: number) => (rampSec > 0 ? this.rampTo(p, v, 0, rampSec) : this.setNow(p, v));
    this.labFilters.forEach((n, i) => {
      const w = want[i];
      if (!w) { if (n.gain.value !== 0) set(n.gain, 0); return; }
      n.type = w.type === "lsq" ? "lowshelf" : w.type === "hsq" ? "highshelf" : "peaking";
      this.setNow(n.frequency, Math.min(Math.max(fin(w.freq, 1000), 10), this.sampleRate / 2 * 0.99));
      this.setNow(n.Q, Math.min(Math.max(fin(w.q, 1), 0.01), 1000));
      set(n.gain, Math.min(Math.max(fin(w.gainDb, 0), -30), 30));
    });
    set(this.lab.gain, lin(Math.min(Math.max(fin(t?.gainDb ?? 0, 0), -60), 24)));
  }

  /** Follow a new result smoothly. Cut decreases first; boosts rise only after. */
  update(live: MathResult): void {
    if (!this.ctx) return;
    const tg = this.targets(live);
    this.ensureSlots(tg.fixed.length, tg.vols.length, tg.shelves.length);
    const cutFirst = tg.cutDb < this.lastCutDb; // more cut: cut now, boosts after
    const dBoost = cutFirst ? RAMP : 0;
    const dCut = cutFirst ? 0 : RAMP;
    const boost = (p: AudioParam, v: number) => this.rampTo(p, v, dBoost);
    this.forSlots(this.fixedSlots, tg.fixed, boost, false);
    this.forSlots(this.volSlots, tg.vols, boost, false);
    this.forShelves(tg.shelves, boost, false);
    const glide = this.stream ? LIVE_GLIDE : RAMP;
    this.rampTo(this.rg.gain, tg.rg, dBoost, glide);
    this.rampTo(this.cut.gain, tg.cut, dCut, glide);
    // Turning down never waits: repeated updates while dragging would keep postponing it.
    const vol = this.held ? 0 : tg.vol;
    this.rampTo(this.volume.gain, vol, vol < this.volume.gain.value ? 0 : dBoost);
    this.lastCutDb = tg.cutDb;
  }

  /**
   * Stereo convolution with a BRIR: outL = L*LL + R*RL, outR = L*LR + R*RR. `raw` is a WAV with 4 channels (LL, LR, RL, RR),
   * 2 (LL, RR) or 1 (both). Pass the same `raw` again to only change `on` or `gainDb`. Throws if it cannot be decoded.
   */
  async setBrir(raw: ArrayBuffer | null, on: boolean, gainDb: number): Promise<void> {
    const changed = raw !== this.brirRaw;
    this.brirRaw = raw;
    this.brirOn = on && raw !== null;
    this.brirDb = gainDb;
    await this.applyBrir(changed);
  }

  /** Channel count of a WAV, or throws. Works without the audio chain. */
  static async brirChannels(raw: ArrayBuffer): Promise<number> {
    const b = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(raw.slice(0));
    if (![1, 2, 4].includes(b.numberOfChannels)) throw new Error(`The file has ${b.numberOfChannels} channels. Use 4 (LL, LR, RL, RR), 2 or 1.`);
    return b.numberOfChannels;
  }

  private async applyBrir(rebuild: boolean): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return; // start() calls this again
    const seq = ++this.brirSeq;
    if (rebuild) {
      this.brirSplit?.disconnect();
      this.brirWet?.disconnect();
      this.brirSplit = this.brirWet = null;
      if (this.brirRaw) {
        const buf = await ctx.decodeAudioData(this.brirRaw.slice(0)); // resampled to the context's rate
        if (seq !== this.brirSeq) return; // a newer call took over
        const n = buf.numberOfChannels, level = wavRate(this.brirRaw, buf.sampleRate) / buf.sampleRate; // the same level at every rate
        if (![1, 2, 4].includes(n)) throw new Error(`The file has ${n} channels. Use 4 (LL, LR, RL, RR), 2 or 1.`);
        const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), wet = ctx.createGain();
        // [source ear channel, destination ear channel, channel of the file]; the file's order is LL, LR, RL, RR
        const paths: [number, number, number][] = n === 4 ? [[0, 0, 0], [0, 1, 1], [1, 0, 2], [1, 1, 3]] : n === 2 ? [[0, 0, 0], [1, 1, 1]] : [[0, 0, 0], [1, 1, 0]];
        for (const [from, to, ch] of paths) {
          const c = ctx.createConvolver();
          c.normalize = false; // before the buffer, or the response is scaled
          const mono = ctx.createBuffer(1, buf.length, buf.sampleRate);
          mono.copyToChannel(buf.getChannelData(ch).map((x) => x * level), 0);
          c.buffer = mono;
          split.connect(c, from).connect(merge, 0, to);
        }
        merge.connect(wet).connect(this.brirOut);
        this.brirSplit = split;
        this.brirWet = wet;
      }
    }
    this.routeBrir();
  }

  /** True while the song is already rendered for headphones (an Atmos song in binaural): the convolution is skipped so it is not virtualised twice. */
  setBrirBypass(on: boolean): void {
    this.brirBypass = on;
    if (this.ctx) this.routeBrir();
  }
  get brirBypassed(): boolean { return this.brirBypass; }
  /** True while the helper convolves all sound of the computer: this player's sound goes through that one. */
  setBrirElsewhere(on: boolean): void {
    if (on === this.brirElsewhere) return;
    this.brirElsewhere = on;
    if (this.ctx) this.routeBrir();
  }
  private brirElsewhere = false;

  /** "Hold for original": fades to the sound without the convolution and back. The convolvers keep running, so nothing clicks. */
  setBrirHeld(held: boolean): void {
    if (held === this.brirHeld) return;
    this.brirHeld = held;
    if (this.ctx) this.blendBrir(true);
  }
  private brirHeld = false;
  private brirDry: GainNode | null = null; // beside the convolvers; 0 unless held

  private blendBrir(ramp: boolean): void {
    if (!this.brirWet || !this.brirOn || this.brirBypass || this.brirElsewhere) return;
    const set = (p: AudioParam, v: number) => (ramp ? this.rampTo(p, v, 0) : this.setNow(p, v));
    if (!this.brirDry) { this.brirDry = this.ctx!.createGain(); this.brirDry.gain.value = 0; }
    this.brirIn.connect(this.brirDry).connect(this.brirOut); // connecting twice is one connection
    set(this.brirDry.gain, this.brirHeld ? 1 : 0);
    set(this.brirWet.gain, this.brirHeld ? 0 : lin(this.brirDb));
  }

  private routeBrir(): void {
    if (this.brirWet) {
      // off: nothing feeds the convolvers, so they cost nothing and the signal goes the plain way
      try { this.brirIn.disconnect(this.brirSplit!); } catch {}
      try { this.brirIn.disconnect(this.brirOut); } catch {}
      try { this.brirIn.disconnect(this.brirDry!); } catch {}
      if (this.brirOn && !this.brirBypass && !this.brirElsewhere) { this.brirIn.connect(this.brirSplit!); this.blendBrir(false); }
      else this.brirIn.connect(this.brirOut);
    } else {
      try { this.brirIn.disconnect(this.brirOut); } catch {}
      this.brirIn.connect(this.brirOut);
    }
  }

  /**
   * Live source only: load the loudness tap (`workletUrl` = the built extension/live-worklet.js) and start following it.
   * Readings come about 10 times a second; the correction only moves while it is on (setLiveCorrection).
   */
  async startLive(workletUrl: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.src || this.meter) return;
    await ctx.audioWorklet.addModule(workletUrl);
    if (this.ctx !== ctx || this.meter) return; // closed or called twice meanwhile
    // measured on the source, before the preamp; no outputs, nothing passes through it
    const node = new AudioWorkletNode(ctx, "live-meter", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit" });
    node.port.onmessage = (e: MessageEvent<{ energy: number }>) => this.onBlock(e.data.energy);
    this.src.connect(node);
    this.meter = node;
  }

  private onBlock(energy: number) {
    if (!this.ctx || !this.liveGain) return;
    this.tracker.push(energy);
    const db = this.liveOn ? this.tracker.correctionDb : 0;
    if (Math.abs(db - this.sentDb) < 0.02 && Math.abs(this.tracker.lufs - this.sentLufs) < 0.25) return;
    this.sentDb = db;
    this.sentLufs = this.tracker.lufs;
    this.rampTo(this.liveGain.gain, lin(Math.max(0, db)), 0, LIVE_GLIDE);
    this.onLiveChange?.();
  }

  /** Live source only: what computeLevel takes as the track, so the EQ level and the clip cut follow the real playback level. */
  liveTrack(): { trackGainDb: number; loudnessLufs?: number } {
    const db = this.liveOn ? this.tracker.correctionDb : 0;
    const lufs = this.tracker.lufs;
    return { trackGainDb: Math.min(0, db), loudnessLufs: lufs > -99 ? lufs + Math.max(0, db) : undefined };
  }

  /** Live source only: the correction toward the reference level, and the limiter after it. Off (the default): unity and no limiting. */
  setLiveCorrection(on: boolean): void {
    this.liveOn = on;
    if (!this.ctx || !this.liveGain || !this.limiter || !this.trim) return;
    this.limiter.ratio.value = on ? LIMIT_RATIO : 1;
    this.rampTo(this.trim.gain, on ? lin(-LIMITER_MAKEUP_DB) : 1, 0);
    this.sentDb = on ? this.tracker.correctionDb : 0;
    this.rampTo(this.liveGain.gain, lin(Math.max(0, this.sentDb)), 0, 0.5);
    this.onLiveChange?.();
  }

  /** Live source only: the loudness the correction aims for (default REFERENCE_LUFS, the level songs are brought to). */
  setLiveReference(lufs: number): void { this.tracker.setReference(lufs); }

  /** Live source only: the estimate, the applied correction (dB) and the limiter's gain reduction (dB, 0 or negative). */
  liveReadings(): LiveReadings {
    const t = this.tracker;
    return { lufs: t.lufs, shortLufs: t.shortLufs, correctionDb: this.liveOn ? t.correctionDb : 0, limiterDb: this.liveOn ? Math.min(0, fin(this.limiter?.reduction ?? 0, 0)) : 0, held: t.held, on: this.liveOn };
  }

  /** Stop everything and close the context (the extension, when a tab stops). The engine is not reusable afterwards. */
  close(): void {
    this.stopTest();
    this.meter?.port.close();
    this.meter?.disconnect();
    this.meter = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  /** Fade the output to silence; resolves once it is silent. */
  hold(): Promise<void> {
    this.held = true;
    if (!this.ctx) return Promise.resolve();
    this.rampTo(this.volume.gain, 0, 0);
    return new Promise((r) => setTimeout(r, RAMP * 1000 + 15));
  }

  /** Lets go of the sound output while something else plays (bit-perfect: the helper has the device). */
  sleep(): void { void this.ctx?.suspend().catch(() => {}); } // whatever its state says: a resume() may be under way
  wake(): void { void this.ctx?.resume().catch(() => {}); }

  /** Fade the output back to the player volume. */
  release(live: MathResult): void {
    this.held = false;
    if (!this.ctx) return;
    this.rampTo(this.volume.gain, this.targets(live).vol, 0);
  }
}
