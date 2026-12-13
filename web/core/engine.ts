// Web Audio chain: element -> ReplayGain -> fixed filters -> volume filters -> clip cut and volume cap -> player volume -> destination.
// Plain class, no reactivity. It only ever receives a MathResult computed by shared/math.ts.
import { PLAYER_MIN_DB } from "../../shared/defaults";
import { shelfParts } from "../../shared/math";
import type { Filter, MathResult } from "../../shared/types";

const RAMP = 0.03; // seconds
const MAX_SLOTS = 64;

const fin = (x: number, fallback: number) => (Number.isFinite(x) ? x : fallback);
const lin = (db: number) => Math.pow(10, fin(db, 0) / 20);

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
  readonly el: HTMLAudioElement;
  private rg!: GainNode;
  private cut!: GainNode;
  private volume!: GainNode;
  /** Taps the output after the EQ, for the sidebar visualiser. Not connected to the speakers. */
  analyser: AnalyserNode | null = null;
  private fixedSlots: Slot[] = [];
  private volSlots: Slot[] = [];
  private shelfSlots: Shelf[] = [];
  private held = true; // output kept silent until release()
  private lastCutDb = 0;
  private test: AudioBufferSourceNode | null = null;

  constructor() {
    this.el = new Audio();
    this.el.preload = "auto";
    this.el.crossOrigin = "anonymous";
  }

  get ready() { return this.ctx !== null; }
  get sampleRate() { return this.ctx?.sampleRate ?? 48000; }

  /** Call from a user gesture. Builds the graph with every gain at its final value and the output silent. */
  start(live: MathResult): void {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: "playback" });
      this.ctx = ctx;
      const src = ctx.createMediaElementSource(this.el);
      this.rg = ctx.createGain();
      this.cut = ctx.createGain();
      this.volume = ctx.createGain();
      // Everything starts silent and at the correct values before anything is connected to the output.
      this.rg.gain.value = 1;
      this.cut.gain.value = 0;
      this.volume.gain.value = 0;
      src.connect(this.rg);
      this.rewire();
      this.volume.connect(ctx.destination);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.8;
      this.volume.connect(this.analyser);
      this.held = true;
      this.applyDirect(live);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Loop `samples` through the same chain as songs. Call after start(). */
  playTest(samples: Float32Array<ArrayBuffer>): void {
    if (!this.ctx) return;
    this.stopTest();
    const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buf.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.rg);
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
      one(this.rg), ...this.fixedSlots.map((s) => one(s.node)), ...this.volSlots.map((s) => one(s.node)),
      ...this.shelfSlots.map((s): [AudioNode, AudioNode] => [s.in, s.out]), one(this.cut), one(this.volume),
    ];
  }

  private rewire() {
    const nodes = this.chain();
    // only outputs are disconnected, so the inside of a shelf stays wired
    for (const [, out] of nodes) { try { out.disconnect(); } catch {} }
    for (let i = 0; i < nodes.length - 1; i++) nodes[i][1].connect(nodes[i + 1][0]);
    // the last node is connected to the destination by start()
    if (this.ctx && this.volume) { try { this.volume.connect(this.ctx.destination); } catch {} }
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
    const vol = pv <= PLAYER_MIN_DB ? 0 : Math.min(1, lin(pv));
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

  private rampTo(p: AudioParam, v: number, delay: number) {
    const t = this.ctx!.currentTime;
    if (typeof p.cancelAndHoldAtTime === "function") p.cancelAndHoldAtTime(t);
    else p.cancelScheduledValues(t);
    const cur = fin(p.value, v);
    p.setValueAtTime(cur, t);
    if (delay > 0) p.setValueAtTime(cur, t + delay);
    p.linearRampToValueAtTime(v, t + delay + RAMP);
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
    this.rampTo(this.rg.gain, tg.rg, dBoost);
    this.rampTo(this.cut.gain, tg.cut, dCut);
    // Turning down never waits: repeated updates while dragging would keep postponing it.
    const vol = this.held ? 0 : tg.vol;
    this.rampTo(this.volume.gain, vol, vol < this.volume.gain.value ? 0 : dBoost);
    this.lastCutDb = tg.cutDb;
  }

  /** Fade the output to silence; resolves once it is silent. */
  hold(): Promise<void> {
    this.held = true;
    if (!this.ctx) return Promise.resolve();
    this.rampTo(this.volume.gain, 0, 0);
    return new Promise((r) => setTimeout(r, RAMP * 1000 + 15));
  }

  /** Fade the output back to the player volume. */
  release(live: MathResult): void {
    this.held = false;
    if (!this.ctx) return;
    this.rampTo(this.volume.gain, this.targets(live).vol, 0);
  }
}
