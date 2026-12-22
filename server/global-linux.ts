// Global mode on Linux (docs/next/GLOBAL.md), the controller: listens to the system sound (linux-capture.ts), estimates its loudness
// (shared/liveCorrection.ts, as is), looks up the EQ in the table the app pushed (shared/global.ts) and sets the gain and filters of
// Dreepy's own Equalizer effect in EasyEffects (easyeffects.ts). Mirrors helper/Global.cs; the audio never passes through Dreepy.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appliedGain, easePeak, FLAT_ROW, globalX, lookupRow, IR_HOLD_MS, movedEnough, parseGlobalTable, type GlobalOutput, type GlobalPatch, type GlobalPregain, type GlobalStatus, type GlobalTable } from "../shared/global";
import { parseConvolution, parseIrUpload, type Convolution } from "../shared/convolution";
import { REFERENCE_LUFS } from "../shared/defaults";
import { LiveMeter, LiveTracker } from "../shared/liveCorrection";
import { NO_READING } from "../shared/loudness";
import { CAPTURE_RATE, type CaptureFactory, type CaptureHandle } from "./linux-capture";
import {
  convolverOff, convolverOn, EE_GAIN_MAX, EE_GAIN_MIN, EeError, EQ_IN_USE, mayOverwrite, stateLines, flatLines, foundInstances, IR_PREFIX, NEED_CONVOLVER, NEED_SECOND, NOT_RUNNING, parseReply, pickConvolver, pickInstance, planCommands, setLine, probeAll, probeKernels, probeLine,
  TOO_OLD, type Transport, type Wanted,
} from "./easyeffects";

const TICK_MS = 250; // at most 4 writes a second
const DETECT_MS = 5000; // while there is no instance: look again this often
const ALIVE_MS = 3000;
const SETTLE_TICKS = 4;
const TRACK_GAP_BLOCKS = 15; // shared/liveCorrection TRACK_GAP_SEC (1.5 s) in 100 ms blocks
const LISTEN_GRACE_MS = 8000;

export interface GlobalDeps {
  dataDir: string;
  transport: Transport | null; // null: no socket path (no XDG_RUNTIME_DIR)
  socketId: () => string | null; // identifies the running EasyEffects' socket file; null when there is none
  capture: CaptureFactory;
  volumeDb: () => number;
  irDir?: string; // where EasyEffects keeps impulse responses
  now?: () => number;
}

interface Saved { enabled: boolean; loudness: boolean; eq: boolean; convolution?: Convolution | null }

const differs = (a: number[], b: number[], by: number) => movedEnough(a, b, by);

export class GlobalController {
  private s: Saved = { enabled: false, loudness: true, eq: true };
  private table: GlobalTable | null = null;
  private tableRaw: unknown = null;
  private now: () => number;

  // EasyEffects
  private lastSocket: string | null = null;
  private instance: number | null = null;
  private sent = new Map<string, string>();
  private linkProblem: string | null = null;
  private setupProblem: string | null = null;
  private writeProblem: string | null = null;
  private lastDetect = -Infinity;
  private lastAlive = 0;
  private enabledAt = 0;

  // the Convolver
  private convolver: number | null = null;
  private convolving: string | null = null; // the response it was given
  private convLooked = -Infinity;
  private convProblem: string | null = null;
  private holdUntil = -Infinity;

  // what it was last given (output)
  private wrote: { at: number; lines: string[]; pregain: GlobalPregain | null; filters: Wanted["filters"] } | null = null;
  private convLines: string[] = [];

  // writing
  private force = false;
  private lastWritten: number[] | null = null;
  private previous: number[] | null = null;
  private stable = 0;

  // listening
  private capture: CaptureHandle | null = null;
  private meter: LiveMeter;
  private tracker: LiveTracker;
  private peak = 0;
  private priorPeak = 0;
  private heldPeakDb = 0; // the peak the headroom is kept for (easePeak)
  private musicBlocks = 0;
  private quiet = 0;
  private statusLufs: number | null = null;
  private statusCorrection = 0;
  private statusGain = 0;
  private statusPeak: number | null = null;

  private chain: Promise<unknown> = Promise.resolve();
  private queued = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(private d: GlobalDeps) {
    this.now = d.now ?? Date.now;
    this.tracker = new LiveTracker(REFERENCE_LUFS);
    this.meter = new LiveMeter(CAPTURE_RATE, (e) => this.onBlock(e), 2);
  }

  private get file() { return join(this.d.dataDir, "global.json"); }
  private run<T>(fn: () => Promise<T>): Promise<T> { this.queued++; const p = this.chain.then(fn, fn); this.chain = p.catch(() => {}).finally(() => { this.queued--; }); return p; }

  // ---------- start, stop ----------
  async start(): Promise<void> {
    this.load();
    // flat on start: a crash may have left a gain behind
    if (this.s.enabled) { this.enabledAt = this.now(); await this.run(async () => { await this.link(true); await this.flat(); await this.findConvolver(); await this.convolverQuiet(); }); }
    this.timer = setInterval(() => { if (this.queued === 0) void this.run(() => this.tick()).catch(() => {}); }, TICK_MS);
  }

  /** Quit, a signal, an unhandled error: listening stops and Dreepy's Equalizer goes flat. */
  async shutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.run(async () => { this.stopCapture(); await this.convolverQuiet(); await this.flat(); }).catch(() => {});
  }

  /** Sets the gain to 0 and every band off. Best effort: EasyEffects may be gone. */
  private async flat(): Promise<void> {
    this.lastWritten = null;
    this.statusGain = 0;
    if (this.instance === null || !this.d.transport) { this.sent.clear(); return; }
    const lines = flatLines(this.instance);
    try { await this.d.transport([...lines, probeLine(this.instance)], 1); this.wrote = { at: this.now(), lines, pregain: null, filters: [] }; } catch { /* not running: nothing to reset */ }
    this.sent.clear();
  }

  // ---------- switches and table ----------
  async set(p: GlobalPatch): Promise<void> {
    await this.run(async () => {
      if (typeof p.loudness === "boolean") this.s.loudness = p.loudness;
      if (typeof p.eq === "boolean") this.s.eq = p.eq;
      if (p.enabled === true && !this.s.enabled) {
        await this.link(true);
        this.setupProblem = this.linkProblem;
        if (!this.setupProblem) { this.s.enabled = true; this.writeProblem = null; this.enabledAt = this.now(); }
      } else if (p.enabled === false && this.s.enabled) {
        this.s.enabled = false;
        this.setupProblem = null;
        this.stopCapture();
        this.resetMeasuring();
        await this.convolverQuiet();
        await this.flat();
      }
      if (typeof p.convolutionHold === "boolean") this.holdUntil = p.convolutionHold ? this.now() + IR_HOLD_MS : -Infinity;
      if (p.convolution !== undefined) {
        const c = p.convolution && parseConvolution(p.convolution);
        if (c && !existsSync(this.irFile(c.id))) this.s.convolution = null; // its file never came
        else this.s.convolution = c;
        if (this.s.convolution?.id !== this.convolving) await this.convolverQuiet();
        this.clearIrs(this.s.convolution?.id);
        this.convLooked = -Infinity;
      }
      this.force = true;
      this.save();
    });
  }

  private irFile(id: string) { return join(this.d.irDir ?? "", `${IR_PREFIX}${id}.irs`); }
  /** Dreepy's own files but this one's. */
  private clearIrs(keep?: string) {
    if (!this.d.irDir) return;
    try { for (const f of readdirSync(this.d.irDir)) if (/^dreepy-[0-9a-f]{16}\.irs$/.test(f) && f !== `${IR_PREFIX}${keep}.irs`) unlinkSync(join(this.d.irDir, f)); } catch { /* no folder */ }
  }
  /** One file of a response; only the 48 kHz one is kept, EasyEffects resamples it. Returns a sentence when it cannot be used. */
  storeIr(raw: unknown): string | null {
    const f = parseIrUpload(raw);
    if (typeof f === "string") return f;
    if (f.rate !== 48000) return null;
    if (!this.d.irDir) return "There is no folder for impulse responses.";
    try {
      mkdirSync(this.d.irDir, { recursive: true });
      const to = this.irFile(f.id);
      writeFileSync(to + ".tmp", f.bytes);
      renameSync(to + ".tmp", to);
      return null;
    } catch (e) { return `Dreepy could not save the file for EasyEffects: ${(e as Error).message}`; }
  }

  private async findConvolver(): Promise<void> {
    this.convLooked = this.now();
    if (!this.d.transport || this.linkProblem) return;
    try { this.convolver = pickConvolver(await this.d.transport(probeKernels(), probeKernels().length)); } catch { this.convolver = null; }
  }
  private async convolverQuiet(): Promise<void> {
    this.convolving = null;
    if (this.convolver === null || !this.d.transport || this.instance === null) return;
    try { await this.d.transport([...convolverOff(this.convolver), probeLine(this.instance)], 1); this.convLines = convolverOff(this.convolver); } catch { /* not running */ }
  }
  /** Loads or bypasses the response as wanted; looks for its effect again every few seconds. */
  private async convolve(): Promise<void> {
    const c = this.s.convolution, want = c?.on && this.now() >= this.holdUntil ? c.id : null;
    if (!c?.on) this.convProblem = null;
    if (want === null) { if (this.convolving !== null) await this.convolverQuiet(); return; }
    if (this.now() - this.convLooked >= DETECT_MS) {
      const was = this.convolver;
      await this.findConvolver();
      if (this.convolver !== was) this.convolving = null;
    }
    this.convProblem = this.convolver === null ? NEED_CONVOLVER : null;
    if (this.convolver === null || this.convolving === want || this.instance === null) return;
    try {
      await this.d.transport!([...convolverOn(this.convolver, want), probeLine(this.instance)], 1);
      this.convolving = want;
      this.convLines = convolverOn(this.convolver, want);
    } catch { /* the next tick tries again */ }
  }

  /** Returns a sentence when the table is not valid. */
  setTable(raw: unknown): string | null {
    const t = parseGlobalTable(raw);
    if (typeof t === "string") return t;
    this.table = t;
    this.tableRaw = raw;
    this.tracker.setReference(t.referenceLufs);
    this.force = true;
    this.save();
    return null;
  }

  // ---------- status ----------
  private get socketUp() { return this.d.socketId() !== null; }
  private get supported() { return (this.socketUp || this.s.enabled); }
  private get eqOn() { return this.s.eq || !this.s.loudness; }

  status(): GlobalStatus {
    const supported = this.supported;
    const active = supported && this.s.enabled && this.setupProblem === null && this.linkProblem === null && this.instance !== null;
    return {
      supported, backend: supported ? "easyeffects" : null, enabled: this.s.enabled, loudness: this.s.loudness, eq: this.eqOn, active,
      problem: this.problem(), lufs: this.statusLufs === null ? null : Math.round(this.statusLufs * 10) / 10,
      correctionDb: Math.round(this.statusCorrection * 10) / 10, gainDb: Math.round(this.statusGain * 10) / 10,
      peakDb: this.statusPeak === null ? null : Math.round(this.statusPeak * 10) / 10,
      convolution: { id: this.s.convolution?.id ?? null, name: this.s.convolution?.name ?? null, on: !!this.s.convolution?.on, active: active && this.convolving !== null, problem: active ? this.convProblem : null },
    };
  }
  /** What EasyEffects was last given: every property Dreepy set, as the commands that set it. */
  output(): GlobalOutput {
    const w = this.wrote;
    return {
      backend: this.supported ? "easyeffects" : null, on: !!w?.pregain, secondsAgo: w ? Math.max(0, Math.round((this.now() - w.at) / 1000)) : null,
      pregain: w?.pregain ?? null, filters: w?.filters ?? [], convolution: this.convolving !== null ? this.s.convolution?.name ?? null : null,
      texts: w ? [{ name: "Commands", where: "EasyEffectsServer", text: [...w.lines, ...this.convLines].join("") }] : [],
    };
  }
  message(): string { return JSON.stringify({ type: "global", status: this.status() }); }

  private problem(): string | null {
    if (this.setupProblem) return this.setupProblem;
    if (!this.s.enabled) return this.socketUp ? null : NOT_RUNNING;
    if (this.linkProblem) return this.linkProblem;
    if (this.writeProblem) return this.writeProblem;
    if (this.s.loudness && this.now() - this.enabledAt > LISTEN_GRACE_MS && !this.capture?.running) {
      return "Dreepy cannot listen to the sound of EasyEffects" + (this.capture?.error ? ` (${this.capture.error})` : "") + ". It needs parec or pw-record, and tries again every few seconds.";
    }
    if (this.eqOn && this.table === null) return "Your EQ is not applied yet. Open Dreepy once so it can send it.";
    return null;
  }

  // ---------- EasyEffects ----------
  private resetLink() { this.wrote = null; this.convLines = []; this.convolver = this.convolving = null; this.convLooked = -Infinity; this.instance = null; this.sent.clear(); this.lastWritten = null; this.force = true; }

  /** Finds EasyEffects and Dreepy's Equalizer, and notices a restart (a new socket) or a vanished effect. */
  private async link(now: boolean): Promise<void> {
    const id = this.d.socketId();
    if (id === null || !this.d.transport) { this.lastSocket = null; this.resetLink(); this.linkProblem = NOT_RUNNING; return; }
    if (id !== this.lastSocket) { this.lastSocket = id; this.resetLink(); }
    const t = this.now();
    try {
      if (this.instance === null) {
        if (!now && t - this.lastDetect < DETECT_MS) return;
        this.lastDetect = t;
        const found = pickInstance(foundInstances(await this.d.transport(probeAll(), probeAll().length)));
        if ("problem" in found) { this.linkProblem = found.problem; return; }
        const state = stateLines(found.id);
        if (!mayOverwrite(await this.d.transport(state, state.length))) { this.linkProblem = EQ_IN_USE; return; }
        this.instance = found.id;
        this.sent.clear();
        this.force = true;
        this.lastAlive = t;
      } else if (t - this.lastAlive >= ALIVE_MS) {
        this.lastAlive = t;
        const [r] = await this.d.transport([probeLine(this.instance)], 1);
        if (parseReply(r ?? "").kind === "error") { this.resetLink(); this.linkProblem = NEED_SECOND; return; }
      }
      this.linkProblem = null;
    } catch (e) {
      this.resetLink();
      this.linkProblem = e instanceof EeError && e.kind === "timeout" ? TOO_OLD : NOT_RUNNING;
    }
  }

  private async write(want: Wanted, pregain: GlobalPregain): Promise<boolean> {
    if (this.instance === null || !this.d.transport) return false;
    const { lines, sent } = planCommands(this.instance, want, this.sent);
    try {
      const [r] = await this.d.transport([...lines, probeLine(this.instance)], 1); // the last line proves the batch arrived and the effect is there
      if (parseReply(r ?? "").kind === "error") { this.resetLink(); this.linkProblem = NEED_SECOND; return false; }
      this.sent = sent;
      this.wrote = { at: this.now(), lines: [...sent].map(([k, v]) => setLine(this.instance!, k, v)), pregain, filters: want.filters };
      this.writeProblem = null;
      this.lastAlive = this.now();
      return true;
    } catch (e) {
      this.resetLink();
      this.linkProblem = e instanceof EeError && e.kind === "timeout" ? TOO_OLD : NOT_RUNNING;
      return false;
    }
  }

  // ---------- the controller ----------
  private async tick(): Promise<void> {
    if (this.stopped || !this.s.enabled) { this.stopCapture(); return; }
    await this.link(false);
    if (this.linkProblem || this.instance === null) { this.stopCapture(); return; }

    await this.convolve();

    // "Already evened out" (loudness off): nothing is captured or measured, the songs count as the reference loudness
    let lufs = NO_READING, correction = 0, peakDb: number | null = null;
    if (this.s.loudness) {
      if (!this.capture) this.capture = this.d.capture((l, r) => this.onAudio(l, r));
      lufs = this.tracker.lufs;
      correction = this.tracker.correctionDb;
      // this track's peak once it has played 10 s, before that at least the last track's
      const pk = this.musicBlocks >= 100 ? this.peak : Math.max(this.peak, this.priorPeak);
      peakDb = pk > 0 ? 20 * Math.log10(pk) : null;
    } else if (this.capture) { this.stopCapture(); this.resetMeasuring(); }

    const known = lufs > NO_READING;
    const reference = this.table?.referenceLufs ?? REFERENCE_LUFS;
    const x = globalX(this.d.volumeDb(), known ? lufs : null, correction, reference);
    const useTable = this.eqOn && this.table !== null;
    const row = useTable ? lookupRow(this.table!, x) : FLAT_ROW;
    this.heldPeakDb = this.s.loudness ? easePeak(this.heldPeakDb, peakDb) : 0;
    const convPeakDb = this.convolving ? this.s.convolution!.peakDb : 0;
    const gain = Math.max(EE_GAIN_MIN, Math.min(EE_GAIN_MAX, appliedGain(correction, row, this.heldPeakDb + convPeakDb)));
    const next = [gain, ...row.filterGains];

    this.statusLufs = known ? lufs : null;
    this.statusCorrection = correction;
    this.statusGain = gain;
    this.statusPeak = peakDb;

    // at most one write per tick; only for a move of 0.3 dB, plus one last write once things settle
    const last = this.lastWritten;
    const moved = last === null || movedEnough(last, next);
    let settled = false;
    if (!moved && differs(last!, next, 0.01)) {
      this.stable = this.previous && !differs(this.previous, next, 0.01) ? this.stable + 1 : 0;
      settled = this.stable >= SETTLE_TICKS;
    } else this.stable = 0;
    this.previous = next;
    if (!(this.force || moved || settled)) return;
    this.stable = 0;
    const want: Wanted = { gainDb: gain, filters: useTable ? this.table!.filters.map((f, i) => ({ ...f, gainDb: row.filterGains[i] ?? 0 })) : [] };
    if (await this.write(want, { gainDb: gain, correctionDb: correction, tableDb: row.gainDb, songPeakDb: this.heldPeakDb, boostPeakDb: row.responsePeakDb, convPeakDb })) { this.force = false; this.lastWritten = next; }
    else this.force = true;
  }

  // ---------- listening ----------
  private stopCapture() { this.capture?.stop(); this.capture = null; }

  /** A fresh tracker, meter and peaks: the next time loudness is measured it starts from nothing. */
  private resetMeasuring() {
    this.tracker = new LiveTracker(this.table?.referenceLufs ?? REFERENCE_LUFS);
    this.meter = new LiveMeter(CAPTURE_RATE, (e) => this.onBlock(e), 2);
    this.peak = this.priorPeak = this.heldPeakDb = 0;
    this.musicBlocks = this.quiet = 0;
    this.statusLufs = null;
    this.statusCorrection = 0;
    this.statusPeak = null;
  }

  private onAudio(l: Float32Array, r: Float32Array) {
    for (let i = 0; i < l.length; i++) { const a = Math.max(Math.abs(l[i]!), Math.abs(r[i]!)); if (a > this.peak) this.peak = a; }
    this.meter.process([l, r]);
  }

  private onBlock(energy: number) {
    this.tracker.push(energy);
    if (!this.tracker.held) { this.quiet = 0; this.musicBlocks++; return; }
    if (++this.quiet === TRACK_GAP_BLOCKS) { // the tracker starts a new track here too
      // a track ended: its peak is the first guess for the next one, unless it was only a short sound
      if (this.musicBlocks >= 100) this.priorPeak = this.peak;
      this.peak = 0;
      this.musicBlocks = 0;
    }
  }

  // ---------- keeping it ----------
  private load() {
    try {
      if (!existsSync(this.file)) return;
      const d = JSON.parse(readFileSync(this.file, "utf8")) as Record<string, unknown>;
      if (typeof d.enabled === "boolean") this.s.enabled = d.enabled;
      if (typeof d.loudness === "boolean") this.s.loudness = d.loudness;
      if (typeof d.eq === "boolean") this.s.eq = d.eq;
      this.s.convolution = parseConvolution(d.convolution);
      if (this.s.convolution && !existsSync(this.irFile(this.s.convolution.id))) this.s.convolution = null;
      const t = parseGlobalTable(d.table);
      if (typeof t !== "string") { this.table = t; this.tableRaw = d.table; this.tracker.setReference(t.referenceLufs); }
    } catch { /* a damaged file is as good as none */ }
  }

  private save() {
    try {
      mkdirSync(this.d.dataDir, { recursive: true });
      const tmp = this.file + ".tmp";
      writeFileSync(tmp, JSON.stringify({ ...this.s, table: this.tableRaw }));
      renameSync(tmp, this.file);
    } catch { /* settings stay in memory */ }
  }
}
