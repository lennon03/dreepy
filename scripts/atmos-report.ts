// Analysis of E-AC-3 JOC (Atmos music) files, to inform a visualiser design. Never plays anything, never writes into the repo.
//   bun scripts/atmos-report.ts <file.m4a|.ec3> [more files] [--out <dir>] [--openjoc-cli <path>] [--seconds N] [--ear-z N]
// One decode pass per file in speaker 7.1.4 (OpenJOC WASM, object positions on), streamed through per-0.25 s accumulators.
// With the OpenJOC CLI (`--openjoc-cli`, or `openjoc` on PATH; needs ffmpeg for .m4a) its richer `export-positions` rows
// (gain, size, object kind, topology epoch) replace the WASM positions. Writes <out>/<name>.json, <name>.md and summary.md.
// Channel order is OpenJOC's 7.1.4: FL FR FC LFE Lb Rb Ls Rs TFL TFR TBL TBR (Lb/Rb = back, Ls/Rs = side, T* = ceiling).
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { loadOpenJoc, type JocDecoder } from "../shared/openjoc.ts";
import { auTable } from "../shared/spatial/units.ts";

// ---------- args ----------
const argv = process.argv.slice(2);
const files: string[] = [];
let outDir = "atmos-report", cliArg = "", maxSeconds = Infinity, earZ = 0;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a === "--out") outDir = argv[++i]!;
  else if (a === "--openjoc-cli") cliArg = argv[++i]!;
  else if (a === "--seconds") maxSeconds = Number(argv[++i]);
  else if (a === "--ear-z") earZ = Number(argv[++i]);
  else files.push(a);
}
if (!files.length) {
  console.error("usage: bun scripts/atmos-report.ts <file.m4a|.ec3> [more] [--out dir] [--openjoc-cli path] [--seconds N] [--ear-z N]");
  process.exit(1);
}
const WASM = process.env.OPENJOC_WASM ?? new URL("../vendor/openjoc/openjoc.wasm", import.meta.url).pathname;
const CLI = cliArg || Bun.which("openjoc") || "";

// ---------- constants ----------
const LABELS = ["FL", "FR", "FC", "LFE", "Lb", "Rb", "Ls", "Rs", "TFL", "TFR", "TBL", "TBR"];
const NCH = 12, LFE = 3, HEIGHTS = [8, 9, 10, 11], EAR = [0, 1, 2, 4, 5, 6, 7];
const COUNTERPART: Record<number, number> = { 8: 0, 9: 1, 10: 4, 11: 5 }; // TFL~FL, TFR~FR, TBL~Lb, TBR~Rb
const BANDS = ["sub", "bass", "lowmid", "presence", "air"];
const BAND_DESC = ["<60 Hz", "60-250", "250-2k", "2k-6k", ">6k"];
const BAND_EDGES = [60, 250, 2000, 6000];
const N = 2048, SR_DEFAULT = 48000, AU = 1536;
const BIN_SAMPLES = 12000; // 0.25 s at 48 kHz
const MOVE_SPEED = 0.05; // room units per second: a slot "moves" in a second when its mean speed is above this
const TELEPORT = 0.25; // jump size (room units) with ramp 0 that counts as a teleport

// ---------- small helpers ----------
const r = (v: number, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const db = (p: number) => 10 * Math.log10(Math.max(p, 1e-14));
const pct = (sorted: number[], q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! : NaN);
const sortNum = (a: number[]) => a.slice().sort((x, y) => x - y);
const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]!; return a.length ? s / a.length : NaN; };
function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]!; mb += b[i]!; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const x = a[i]! - ma, y = b[i]! - mb; sab += x * y; saa += x * x; sbb += y * y; }
  return saa > 1e-18 && sbb > 1e-18 ? sab / Math.sqrt(saa * sbb) : NaN;
}

// ---------- FFT (radix 2, real input) ----------
const win = new Float64Array(N);
let winPow = 0;
for (let i = 0; i < N; i++) { win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); winPow += win[i]! * win[i]!; }
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), rev = new Uint16Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = -Math.sin((2 * Math.PI * i) / N); }
for (let i = 0, bits = Math.log2(N); i < N; i++) { let x = i, y = 0; for (let b = 0; b < bits; b++) { y = (y << 1) | (x & 1); x >>= 1; } rev[i] = y; }
const re = new Float64Array(N), im = new Float64Array(N);
function fft(): void {
  for (let i = 0; i < N; i++) { const j = rev[i]!; if (j > i) { const t = re[i]!; re[i] = re[j]!; re[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = s + k, b = a + half;
        const xr = re[b]! * cosT[t]! - im[b]! * sinT[t]!, xi = re[b]! * sinT[t]! + im[b]! * cosT[t]!;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a]! += xr; im[a]! += xi;
      }
    }
  }
}

// ---------- position events ----------
type Ev = { slot: number; sample: number; ramp: number; x: number; y: number; z: number; active: boolean; epoch: number; kind: string; anchor: string | null; gain: number; w: number; d: number; h: number };

// raw WASM exports, reached through the wrapper's private fields (the wrapper does not expose positions; shared/ stays untouched)
type Raw = { api: Record<string, (...a: number[]) => number | bigint> & { memory: WebAssembly.Memory }; h: number };
function wasmPositions(dec: JocDecoder): Ev[] {
  const { api, h } = dec as unknown as Raw;
  const len = Number(api.openjoc_wasm_decoder_object_positions_len!(h));
  const out: Ev[] = [];
  if (len) {
    const ptr = Number(api.openjoc_wasm_decoder_object_positions_ptr!(h));
    const v = new Float64Array(api.memory.buffer, ptr, len).slice();
    for (let i = 0; i + 6 < len; i += 7) {
      out.push({ slot: v[i]!, sample: v[i + 1]!, ramp: v[i + 2]!, x: v[i + 3]!, y: v[i + 4]!, z: v[i + 5]!, active: v[i + 6]! !== 0, epoch: 0, kind: "unknown", anchor: null, gain: NaN, w: NaN, d: NaN, h: NaN });
    }
  }
  api.openjoc_wasm_decoder_clear_object_positions!(h);
  return out;
}

function cliPositions(path: string, tmp: string): Ev[] | string {
  let ec3 = path;
  if (extname(path).toLowerCase() !== ".ec3") {
    ec3 = join(tmp, "in.ec3");
    const f = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", path, "-map", "0:a", "-c", "copy", "-f", "eac3", "-y", ec3]);
    if (f.exitCode !== 0) return "ffmpeg could not extract the E-AC-3 stream: " + f.stderr.toString().slice(0, 200);
  }
  const jl = join(tmp, "pos.jsonl");
  const p = Bun.spawnSync([CLI, "export-positions", ec3, "-o", jl, "--overwrite"]);
  if (p.exitCode !== 0) return "openjoc export-positions failed: " + p.stderr.toString().slice(0, 200);
  const out: Ev[] = [];
  for (const line of readFileSync(jl, "utf8").split("\n")) {
    if (!line) continue;
    const j = JSON.parse(line);
    out.push({
      slot: j.object_index, sample: j.sample, ramp: j.ramp_duration_samples ?? 0, x: j.x ?? NaN, y: j.y ?? NaN, z: j.z ?? NaN, active: !!j.active,
      epoch: j.topology_epoch ?? 0, kind: j.object_kind ?? "dynamic", anchor: j.anchor_label ?? null,
      gain: typeof j.gain_db === "number" ? j.gain_db : NaN, w: j.width ?? NaN, d: j.depth ?? NaN, h: j.height ?? NaN,
    });
  }
  return out;
}

// ---------- audio pass ----------
type Audio = {
  sr: number; samples: number; objects: number; complexity: number; aus: number; decodeSec: number;
  bins: number; // 0.25 s bins
  sumsq: Float64Array[]; // [ch][bin] sum of squares (time domain)
  band: Float64Array[][]; // [ch][band][bin] spectral energy (sum of squares equivalent)
  cent: Float64Array; cwt: Float64Array; // per channel sum f*P and sum P
  cross: Float64Array; // NCH*NCH sum of products
  peak: Float64Array;
  wasmEvents: Ev[];
};

async function decodeAudio(path: string): Promise<Audio> {
  const bf = Bun.file(path);
  const units = await auTable(async (o, l) => new Uint8Array(await bf.slice(o, o + l).arrayBuffer()));
  const sr = units.sampleRate || SR_DEFAULT;
  const maxAu = Math.min(units.count, Number.isFinite(maxSeconds) ? Math.ceil((maxSeconds * sr) / AU) : Infinity);
  const joc = await loadOpenJoc(readFileSync(WASM));
  const dec = joc.create({ renderer: "speaker", layout: "7.1.4" });
  const { api, h } = dec as unknown as Raw;
  if (Number(api.openjoc_wasm_decoder_enable_object_positions!(h)) !== 0) throw new Error("could not enable object positions");
  const limitSamples = Number.isFinite(maxSeconds) ? Math.floor(maxSeconds * sr) : Infinity;
  const totalBins = Math.ceil(Math.min(units.totalSamples, limitSamples) / BIN_SAMPLES) + 2;
  const a: Audio = {
    sr, samples: 0, objects: 0, complexity: 0, aus: maxAu, decodeSec: 0, bins: totalBins,
    sumsq: Array.from({ length: NCH }, () => new Float64Array(totalBins)),
    band: Array.from({ length: NCH }, () => Array.from({ length: BANDS.length }, () => new Float64Array(totalBins))),
    cent: new Float64Array(NCH), cwt: new Float64Array(NCH), cross: new Float64Array(NCH * NCH), peak: new Float64Array(NCH), wasmEvents: [],
  };
  const frame = Array.from({ length: NCH }, () => new Float64Array(N));
  let fill = 0, frameStart = 0, n = 0;
  const binHz = sr / N;
  const bandOf = (k: number) => { const f = k * binHz; return f < BAND_EDGES[0]! ? 0 : f < BAND_EDGES[1]! ? 1 : f < BAND_EDGES[2]! ? 2 : f < BAND_EDGES[3]! ? 3 : 4; };
  const bandIdx = new Uint8Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) bandIdx[k] = bandOf(k);

  const flushFrame = () => {
    const bin = Math.min(totalBins - 1, Math.floor((frameStart + N / 2) / BIN_SAMPLES));
    for (let c = 0; c < NCH; c++) {
      const f = frame[c]!;
      for (let i = 0; i < N; i++) { re[i] = f[i]! * win[i]!; im[i] = 0; }
      fft();
      // one-sided power, scaled so the band sum is the frame's sum of squares (energy)
      for (let k = 0; k <= N / 2; k++) {
        const p = ((re[k]! * re[k]! + im[k]! * im[k]!) * (k === 0 || k === N / 2 ? 1 : 2)) / winPow; // Parseval, windowed
        a.band[c]![bandIdx[k]!]![bin]! += p;
        a.cent[c]! += k * binHz * p; a.cwt[c]! += p;
      }
    }
    fill = 0;
  };

  const eat = (pcm: { channelData: Float32Array[]; samplesDecoded: number }) => {
    if (pcm.channelData.length < NCH || !pcm.samplesDecoded) return;
    const L = pcm.samplesDecoded;
    const ch = pcm.channelData;
    const x = new Float64Array(NCH);
    for (let i = 0; i < L; i++) {
      const s = n + i;
      if (s >= limitSamples) { n = s; return; }
      const bin = Math.min(totalBins - 1, Math.floor(s / BIN_SAMPLES));
      for (let c = 0; c < NCH; c++) {
        const v = ch[c]![i]!;
        x[c] = v; a.sumsq[c]![bin]! += v * v;
        const av = v < 0 ? -v : v; if (av > a.peak[c]!) a.peak[c] = av;
        frame[c]![fill] = v;
      }
      for (let p = 0; p < NCH; p++) { const xp = x[p]!, row = p * NCH; for (let q = p; q < NCH; q++) a.cross[row + q]! += xp * x[q]!; }
      if (fill === 0) frameStart = s;
      if (++fill === N) flushFrame();
    }
    n += L;
  };

  const t0 = performance.now();
  for (let i = 0; i < maxAu; i++) {
    const bytes = new Uint8Array(await bf.slice(units.offsets[i]!, units.offsets[i]! + units.sizes[i]!).arrayBuffer());
    eat(dec.decodePacket(bytes, i * AU, i === 0));
    for (const e of wasmPositions(dec)) a.wasmEvents.push(e);
    if (i === 0 || !a.objects) { a.objects = dec.objectCount; a.complexity = dec.complexity; }
  }
  eat(dec.flush());
  a.objects = Math.max(a.objects, dec.objectCount);
  a.complexity = a.complexity || dec.complexity;
  a.samples = Math.min(n, limitSamples);
  a.decodeSec = (performance.now() - t0) / 1000;
  dec.free();
  return a;
}

// ---------- object motion ----------
type SlotStats = Record<string, unknown>;
type Motion = {
  slots: SlotStats[]; seconds: number;
  perSec: { x: Float64Array; y: Float64Array; z: Float64Array; speed: Float64Array; active: Float64Array }[]; // [slot][second]
  timeline: { active: number[]; moving: number[]; elevated: number[] };
  summary: Record<string, unknown>;
  zHist: { zMin: number; zMax: number; counts: number[]; distinct: number[] };
};

function analyseMotion(evs: Ev[], nSlots: number, seconds: number, sr: number, cli: boolean): Motion {
  const GRID = 50, dt = 1 / GRID;
  const steps = Math.floor(seconds * GRID);
  const bySlot: Ev[][] = Array.from({ length: nSlots }, () => []);
  for (const e of evs) if (e.slot >= 0 && e.slot < nSlots && e.sample / sr <= seconds) bySlot[e.slot]!.push(e);
  const nsec = Math.ceil(seconds);
  const perSec: Motion["perSec"] = [];
  const slots: SlotStats[] = [];
  const allZ: number[] = [];
  const zCounts = new Array(10).fill(0);
  let zMin = Infinity, zMax = -Infinity;
  const zDistinct = new Set<number>();
  for (let s = 0; s < nSlots; s++) {
    const list = bySlot[s]!;
    const ps = { x: new Float64Array(nsec), y: new Float64Array(nsec), z: new Float64Array(nsec), speed: new Float64Array(nsec), active: new Float64Array(nsec) };
    perSec.push(ps);
    const kinds = new Set(list.map((e) => e.kind + (e.anchor ? `:${e.anchor}` : "")));
    const positional = list.some((e) => Number.isFinite(e.x) && Number.isFinite(e.z));
    const base: SlotStats = { slot: s, kind: [...kinds].join(",") || "none", epochs: [...new Set(list.map((e) => e.epoch))], updates: list.length };
    if (!positional) { slots.push({ ...base, note: "no position (e.g. LFE / anchored bed channel)", activeFraction: list.length ? r(list.filter((e) => e.active).length / list.length, 3) : 0 }); continue; }
    // walk the grid
    let ei = 0, curActive = false, curEpoch = -1;
    let p0 = [0, 0, 0], tgt = [0, 0, 0], t0 = 0, ramp = 0, has = false;
    const posAt = (t: number): number[] => {
      if (ramp <= 0 || t >= t0 + ramp) return tgt;
      const f = (t - t0) / ramp;
      return [p0[0]! + (tgt[0]! - p0[0]!) * f, p0[1]! + (tgt[1]! - p0[1]!) * f, p0[2]! + (tgt[2]! - p0[2]!) * f];
    };
    const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
    let teleports = 0, jumpPath = 0, glidePath = 0, activeSteps = 0, aboveSteps = 0;
    const speeds: number[] = [];
    const rng = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
    const cnt = new Float64Array(nsec);
    let prev: number[] | null = null;
    for (let st = 0; st < steps; st++) {
      const t = st * dt, ts = t * sr;
      let jumped = false;
      while (ei < list.length && list[ei]!.sample <= ts) {
        const e = list[ei++]!;
        curActive = e.active;
        if (Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z)) {
          if (!has || e.epoch !== curEpoch) { p0 = [e.x, e.y, e.z]; tgt = p0; ramp = 0; t0 = e.sample; prev = null; }
          else {
            const cur = posAt(e.sample);
            const rampS = e.ramp;
            const d = dist(cur, [e.x, e.y, e.z]);
            if (rampS <= 0 && d > 1e-9) { jumpPath += d; if (d >= TELEPORT) teleports++; jumped = true; }
            p0 = cur; tgt = [e.x, e.y, e.z]; t0 = e.sample; ramp = rampS;
          }
          has = true; curEpoch = e.epoch;
        }
      }
      if (!has) { prev = null; continue; }
      const p = posAt(ts);
      const sec = Math.min(nsec - 1, Math.floor(t));
      if (curActive) {
        activeSteps++; cnt[sec]!++;
        if (p[2]! > earZ + 0.05) aboveSteps++;
        for (const [k, i] of [["x", 0], ["y", 1], ["z", 2]] as const) { rng[k][0] = Math.min(rng[k][0]!, p[i]!); rng[k][1] = Math.max(rng[k][1]!, p[i]!); }
        ps.x[sec]! += p[0]!; ps.y[sec]! += p[1]!; ps.z[sec]! += p[2]!;
        allZ.push(p[2]!); zMin = Math.min(zMin, p[2]!); zMax = Math.max(zMax, p[2]!); if (zDistinct.size < 40) zDistinct.add(Math.round(p[2]! * 100) / 100);
        if (prev && !jumped) {
          const d = dist(p, prev);
          glidePath += d; speeds.push(d / dt); ps.speed[sec]! += d / dt;
        }
      }
      prev = p;
    }
    for (let i = 0; i < nsec; i++) if (cnt[i]!) { ps.x[i]! /= cnt[i]!; ps.y[i]! /= cnt[i]!; ps.z[i]! /= cnt[i]!; ps.speed[i]! /= cnt[i]!; ps.active[i] = cnt[i]! / GRID; }
    const sp = sortNum(speeds);
    const gains = list.map((e) => e.gain).filter(Number.isFinite);
    const sizes = list.flatMap((e) => [e.w, e.d, e.h]).filter(Number.isFinite);
    slots.push({
      ...base, activeFraction: r(activeSteps / Math.max(1, steps), 3), pathLength: r(glidePath + jumpPath, 2), glidePath: r(glidePath, 2), jumpPath: r(jumpPath, 2),
      speedMedian: r(pct(sp, 0.5), 3), speedP95: r(pct(sp, 0.95), 3), speedMax: r(sp[sp.length - 1] ?? NaN, 3), teleports,
      xRange: rng.x.map((v) => r(v!)), yRange: rng.y.map((v) => r(v!)), zRange: rng.z.map((v) => r(v!)),
      aboveEarFraction: r(aboveSteps / Math.max(1, activeSteps), 3),
      gainDb: gains.length ? [r(Math.min(...gains)), r(Math.max(...gains)), r(pct(sortNum(gains), 0.5))] : cli ? "n/a" : "needs CLI",
      sizeMax: sizes.length ? r(Math.max(...sizes), 3) : cli ? 0 : "needs CLI",
      sizeNonZeroFraction: sizes.length ? r(sizes.filter((v) => v > 0).length / sizes.length, 3) : null,
    });
  }
  // z histogram (10 bins over observed range)
  const span = zMax - zMin || 1;
  for (const z of allZ) zCounts[Math.min(9, Math.floor(((z - zMin) / span) * 10))]++;
  // timeline at 1 s
  const active: number[] = [], moving: number[] = [], elevated: number[] = [];
  for (let i = 0; i < nsec; i++) {
    let a = 0, m = 0, el = 0;
    for (let s = 0; s < nSlots; s++) {
      const ps = perSec[s]!;
      if (ps.active[i]! > 0.5) { a++; if (ps.speed[i]! > MOVE_SPEED) m++; if (ps.z[i]! > earZ + 0.05) el++; }
    }
    active.push(a); moving.push(m); elevated.push(el);
  }
  // who does the motion
  const paths = slots.map((s) => (typeof s.pathLength === "number" ? s.pathLength : 0));
  const totalPath = paths.reduce((x, y) => x + y, 0);
  const ranked = paths.map((p, i) => [i, p] as const).sort((x, y) => y[1] - x[1]);
  let top3 = 0; for (const [, p] of ranked.slice(0, 3)) top3 += p;
  const meanActive = mean(active), meanMoving = mean(moving);
  const movingFrac = meanActive > 0 ? meanMoving / meanActive : 0;
  const allSpeeds: number[] = [];
  for (let s = 0; s < nSlots; s++) for (let i = 0; i < nsec; i++) if (perSec[s]!.active[i]! > 0.5) allSpeeds.push(perSec[s]!.speed[i]!);
  const asp = sortNum(allSpeeds);
  const verdict = movingFrac < 0.1 ? "mostly static" : movingFrac < 0.4 ? "gentle motion" : "lots of motion";
  const summary = {
    verdict, meanActiveObjects: r(meanActive, 2), meanMovingObjects: r(meanMoving, 2), movingFraction: r(movingFrac, 3),
    meanSpeedPerObjectSecond: r(mean(allSpeeds), 3), p95SpeedPerObjectSecond: r(pct(asp, 0.95), 3), totalPathLength: r(totalPath, 1),
    top3PathShare: r(totalPath > 0 ? top3 / totalPath : NaN, 3), top3Slots: ranked.slice(0, 3).map(([i]) => i),
    totalTeleports: slots.reduce((x, s) => x + (typeof s.teleports === "number" ? s.teleports : 0), 0),
    elevatedFractionOfActive: r(mean(active) > 0 ? mean(elevated) / mean(active) : NaN, 3),
    rule: `moving = per-second mean speed > ${MOVE_SPEED} units/s; verdict: <10% moving "mostly static", <40% "gentle motion", else "lots of motion"`,
  };
  return { slots, seconds: nsec, perSec, timeline: { active, moving, elevated }, summary, zHist: { zMin: r(zMin)!, zMax: r(zMax)!, counts: zCounts, distinct: [...zDistinct].sort((a, b) => a - b) } };
}

// ---------- speakers ----------
function analyseSpeakers(a: Audio) {
  const seconds = Math.ceil(a.samples / a.sr);
  const perSecBins = Math.round(a.sr / BIN_SAMPLES);
  const nb = Math.ceil(a.samples / BIN_SAMPLES);
  const fullBins = (b: number) => Math.min(BIN_SAMPLES, a.samples - b * BIN_SAMPLES);
  const total = new Float64Array(NCH), bandTot = Array.from({ length: NCH }, () => new Float64Array(BANDS.length));
  for (let c = 0; c < NCH; c++) for (let b = 0; b < nb; b++) { total[c]! += a.sumsq[c]![b]!; for (let k = 0; k < BANDS.length; k++) bandTot[c]![k]! += a.band[c]![k]![b]!; }
  const allE = total.reduce((x, y) => x + y, 0);
  const bandAll = new Float64Array(BANDS.length);
  for (let c = 0; c < NCH; c++) for (let k = 0; k < BANDS.length; k++) bandAll[k]! += bandTot[c]![k]!;
  const channels = LABELS.map((label, c) => {
    const bs = bandTot[c]!, bsum = bs.reduce((x, y) => x + y, 0) || 1;
    return {
      ch: c, label, rmsDbfs: r(db(total[c]! / a.samples)), peakDbfs: r(db(a.peak[c]! ** 2)), energyShare: r(total[c]! / allE, 4),
      bandShareOfChannel: Object.fromEntries(BANDS.map((n, k) => [n, r(bs[k]! / bsum, 3)])),
      bandShareOfBand: Object.fromEntries(BANDS.map((n, k) => [n, r(bs[k]! / (bandAll[k]! || 1), 3)])),
      bandDbfs: Object.fromEntries(BANDS.map((n, k) => [n, r(db(bs[k]! / a.samples))])),
      centroidHz: r(a.cwt[c]! > 0 ? a.cent[c]! / a.cwt[c]! : NaN, 0),
    };
  });
  // 1 s level series
  const level: number[][] = LABELS.map(() => []);
  const bandSec: number[][][] = LABELS.map(() => BANDS.map(() => []));
  for (let s = 0; s < seconds; s++) {
    for (let c = 0; c < NCH; c++) {
      let e = 0, n = 0; const be = new Float64Array(BANDS.length);
      for (let b = s * perSecBins; b < Math.min(nb, (s + 1) * perSecBins); b++) { e += a.sumsq[c]![b]!; n += fullBins(b); for (let k = 0; k < BANDS.length; k++) be[k]! += a.band[c]![k]![b]!; }
      level[c]!.push(r(db(e / Math.max(1, n)), 1)!);
      for (let k = 0; k < BANDS.length; k++) bandSec[c]![k]!.push(r(db(be[k]! / Math.max(1, n)), 1)!);
    }
  }
  const top3Count = new Array(NCH).fill(0);
  const top3: string[][] = [];
  for (let s = 0; s < seconds; s++) {
    const order = LABELS.map((_, c) => c).sort((x, y) => level[y]![s]! - level[x]![s]!).slice(0, 3);
    top3.push(order.map((c) => LABELS[c]!)); for (const c of order) top3Count[c]++;
  }
  // LFE and sub
  const subTotal = bandAll[0]!;
  const lfe = {
    lfeEnergyShare: r(total[LFE]! / allE, 4), lfeSubShareOfAllSub: r(bandTot[LFE]![0]! / (subTotal || 1), 3),
    subShareByChannel: Object.fromEntries(LABELS.map((l, c) => [l, r(bandTot[c]![0]! / (subTotal || 1), 3)])),
    subFractionOfTotalEnergy: r(subTotal / allE, 3), lfeCentroidHz: channels[LFE]!.centroidHz,
    lfeBandShare: channels[LFE]!.bandShareOfChannel,
  };
  // height vs ear
  const cov = (p: number, q: number) => (p <= q ? a.cross[p * NCH + q]! : a.cross[q * NCH + p]!);
  const sig = (p: number, q: number) => cov(p, q) / Math.sqrt(cov(p, p) * cov(q, q) || NaN);
  const env = (c: number, k: number) => { const o: number[] = []; for (let b = 0; b < nb; b++) o.push(db(a.band[c]![k]![b]! / fullBins(b))); return o; };
  const heights = HEIGHTS.map((h) => {
    let best = -1, bestR = 0;
    for (const e of EAR) { const v = sig(h, e); if (Math.abs(v) > Math.abs(bestR)) { bestR = v; best = e; } }
    const cp = COUNTERPART[h]!;
    return {
      label: LABELS[h], counterpart: LABELS[cp], signalCorrWithCounterpart: r(sig(h, cp), 3), bestEarMatch: LABELS[best], bestEarSignalCorr: r(bestR, 3),
      envelopeCorrWithCounterpartByBand: Object.fromEntries(BANDS.map((n, k) => [n, r(pearson(env(h, k), env(cp, k)), 3)])),
      levelDbVsCounterpart: r(channels[h]!.rmsDbfs! - channels[cp]!.rmsDbfs!, 1),
    };
  });
  const heightPairs = { TFL_TFR: r(sig(8, 9), 3), TBL_TBR: r(sig(10, 11), 3), TFL_TBL: r(sig(8, 10), 3), TFR_TBR: r(sig(9, 11), 3) };
  const heightEnergyShare = HEIGHTS.reduce((x, h) => x + total[h]! / allE, 0);
  const heightBandShare = Object.fromEntries(BANDS.map((n, k) => [n, r(HEIGHTS.reduce((x, h) => x + bandTot[h]![k]!, 0) / (bandAll[k]! || 1), 3)]));
  const heightOwnBands = Object.fromEntries(BANDS.map((n, k) => [n, r(HEIGHTS.reduce((x, h) => x + bandTot[h]![k]!, 0) / (HEIGHTS.reduce((x, h) => x + total[h]!, 0) || 1), 3)]));
  // per-bin height share per band (for linking to objects) at 1 s
  const heightShareSec: number[][] = BANDS.map(() => []);
  for (let s = 0; s < seconds; s++) for (let k = 0; k < BANDS.length; k++) {
    let hE = 0, tE = 0;
    for (let c = 0; c < NCH; c++) for (let b = s * perSecBins; b < Math.min(nb, (s + 1) * perSecBins); b++) { const v = a.band[c]![k]![b]!; tE += v; if (HEIGHTS.includes(c)) hE += v; }
    heightShareSec[k]!.push(tE > 0 ? hE / tE : NaN);
  }
  return {
    seconds, channels, level, bandSec, top3, top3SecondsPerChannel: Object.fromEntries(LABELS.map((l, c) => [l, top3Count[c]])), lfe,
    heights, heightPairs, heightEnergyShare: r(heightEnergyShare, 3), heightBandShareOfBand: heightBandShare, heightBandMixOfHeights: heightOwnBands,
    heightShareSec, heightLevelTimeline: HEIGHTS.map((h) => ({ label: LABELS[h], dbPerSecond: level[h] })),
  };
}

// ---------- objects <-> audio ----------
function linkObjects(m: Motion, sp: ReturnType<typeof analyseSpeakers>, minN = 20) {
  const n = Math.min(m.seconds, sp.seconds);
  const feats: [string, number[]][] = [];
  for (let s = 0; s < m.perSec.length; s++) {
    const ps = m.perSec[s]!;
    if (!Number.isFinite(m.slots[s]!.pathLength as number)) continue;
    for (const k of ["x", "y", "z", "speed"] as const) feats.push([`obj${s}.${k}`, Array.from(ps[k]).slice(0, n)]);
  }
  feats.push(["objects.elevatedCount", m.timeline.elevated.slice(0, n)], ["objects.movingCount", m.timeline.moving.slice(0, n)], ["objects.activeCount", m.timeline.active.slice(0, n)]);
  const targets: [string, number[]][] = [];
  for (let c = 0; c < NCH; c++) for (let k = 0; k < BANDS.length; k++) targets.push([`${LABELS[c]}.${BANDS[k]}`, sp.bandSec[c]![k]!.slice(0, n)]);
  for (let k = 0; k < BANDS.length; k++) targets.push([`heightShare.${BANDS[k]}`, sp.heightShareSec[k]!.slice(0, n)]);
  const out: { feature: string; target: string; r: number; n: number }[] = [];
  for (const [fn, f] of feats) {
    const sd = Math.sqrt(mean(f.map((v) => (v - mean(f)) ** 2)));
    if (!(sd > 1e-6)) continue;
    for (const [tn, t] of targets) {
      const idx: number[] = [];
      for (let i = 0; i < n; i++) if (Number.isFinite(t[i]) && Number.isFinite(f[i]) && t[i]! > -120) idx.push(i);
      if (idx.length < minN) continue;
      const v = pearson(idx.map((i) => f[i]!), idx.map((i) => t[i]!));
      if (Number.isFinite(v)) out.push({ feature: fn, target: tn, r: r(v, 3)!, n: idx.length });
    }
  }
  out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
  const group = out.filter((o) => o.feature.startsWith("objects."));
  return { n, top: out.slice(0, 15), groupLevel: group.slice(0, 10), pairsTested: out.length };
}

// ---------- facts ----------
function facts(m: Motion, sp: ReturnType<typeof analyseSpeakers>, link: ReturnType<typeof linkObjects>, a: Audio): string[] {
  const f: string[] = [];
  const S = m.summary as Record<string, number | string | number[]>;
  f.push(`Motion: ${S.verdict}; on average ${S.meanMovingObjects} of ${S.meanActiveObjects} active objects move per second (${r((S.movingFraction as number) * 100, 0)}%), mean speed ${S.meanSpeedPerObjectSecond} units/s, p95 ${S.p95SpeedPerObjectSecond}.`);
  if ((S.totalPathLength as number) > 0) f.push(`${r((S.top3PathShare as number) * 100, 0)}% of all path length comes from 3 slots (${(S.top3Slots as number[]).join(", ")}).`);
  f.push(`${S.totalTeleports} teleports (jump >= ${TELEPORT} units, ramp 0) in ${r(m.seconds, 0)} s.`);
  f.push(`Elevated objects (z > ${earZ + 0.05}): ${r((S.elevatedFractionOfActive as number) * 100, 0)}% of the active objects on average; z seen ${m.zHist.zMin}..${m.zHist.zMax}, distinct values: ${m.zHist.distinct.slice(0, 8).join(", ")}${m.zHist.distinct.length > 8 ? ", ..." : ""}.`);
  const chs = sp.channels, ear = EAR.reduce((x, c) => x + chs[c]!.energyShare!, 0);
  f.push(`Energy: heights ${r(sp.heightEnergyShare! * 100, 1)}% of total, ear-level (no LFE) ${r(ear * 100, 1)}%, LFE ${r(chs[LFE]!.energyShare! * 100, 1)}%.`);
  const hb = sp.heightBandMixOfHeights as Record<string, number>;
  const domB = BANDS.reduce((b, k) => (hb[k]! > hb[b]! ? k : b), BANDS[0]!);
  f.push(`The 4 height channels carry mostly the ${domB} band (${BAND_DESC[BANDS.indexOf(domB)]}, ${r(hb[domB]! * 100, 0)}% of their energy); heights hold ${r((sp.heightBandShareOfBand as Record<string, number>).air! * 100, 0)}% of all air-band (>6k) energy and ${r((sp.heightBandShareOfBand as Record<string, number>).sub! * 100, 1)}% of sub energy.`);
  f.push(`Sub (<60 Hz): LFE channel holds ${r(sp.lfe.lfeSubShareOfAllSub! * 100, 0)}% of it; the rest sits in ${Object.entries(sp.lfe.subShareByChannel as Record<string, number>).filter(([l]) => l !== "LFE").sort((x, y) => y[1] - x[1]).slice(0, 3).map(([l, v]) => `${l} ${r(v * 100, 0)}%`).join(", ")}.`);
  const cents = chs.map((c) => `${c.label} ${c.centroidHz}`).join(", ");
  f.push(`Spectral centroid (Hz) per channel: ${cents}.`);
  const hc = sp.heights.map((h) => `${h.label}~${h.counterpart} r=${h.signalCorrWithCounterpart}`).join(", ");
  const maxC = Math.max(...sp.heights.map((h) => Math.abs(h.bestEarSignalCorr ?? 0)));
  f.push(`Heights vs ear level (signal correlation): ${hc}; strongest height-to-ear match anywhere ${maxC.toFixed(2)} -> heights are ${maxC > 0.9 ? "near copies of ear-level channels" : maxC > 0.5 ? "partly related to ear-level channels" : "distinct content"}.`);
  const spread = chs.filter((c) => c.ch !== LFE).map((c) => c.centroidHz!);
  f.push(`Frequency differs by speaker: centroid range ${Math.min(...spread)}-${Math.max(...spread)} Hz across the 11 non-LFE channels.`);
  const best = link.top[0];
  if (best) f.push(`Strongest object-vs-speaker link: ${best.feature} with ${best.target} r=${best.r} (n=${best.n} seconds); ${link.groupLevel[0] ? `strongest group-level: ${link.groupLevel[0].feature} ~ ${link.groupLevel[0].target} r=${link.groupLevel[0].r}` : ""}.`);
  f.push(`Top-3 loudest channels per second most often: ${Object.entries(sp.top3SecondsPerChannel).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([l, c]) => `${l} (${c}s)`).join(", ")}.`);
  return f;
}

// ---------- markdown ----------
const cell = (v: unknown) => (v === null || v === undefined ? "" : Array.isArray(v) ? v.join(" .. ") : String(v));
function table(head: string[], rows: unknown[][]): string {
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((rw) => `| ${rw.map(cell).join(" | ")} |`)].join("\n");
}

function renderMd(rep: any): string {
  const { stream, motion, speakers, link, facts: fs } = rep;
  const L: string[] = [];
  L.push(`# Atmos report: ${rep.name}`, "");
  L.push("## What stands out", ...fs.map((x: string) => `- ${x}`), "");
  L.push("## 1. Stream", table(["field", "value"], Object.entries(stream).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v])), "");
  L.push("## 2. Objects", `Position source: ${stream.positionSource}. Units are the exporter's room units; z mapping: observed ${motion.zHist.zMin}..${motion.zHist.zMax} (distinct values ${motion.zHist.distinct.slice(0, 10).join(", ")}); read as 0 = ear-level plane, higher = towards ceiling, negative = below ear level (the fixture reaches -1). "Elevated" = z > ${rep.earZ + 0.05}.`, "");
  L.push("z histogram (10 equal bins over the observed range, share of active slot-time): " + motion.zHist.counts.map((c: number) => r(c / Math.max(1, motion.zHist.counts.reduce((x: number, y: number) => x + y, 0)), 3)).join(", "), "");
  L.push(`**Verdict: ${motion.summary.verdict}.** ${Object.entries(motion.summary).filter(([k]) => k !== "verdict" && k !== "rule").map(([k, v]) => `${k}=${cell(v)}`).join("; ")}. Rule: ${motion.summary.rule}.`, "");
  L.push(table(["slot", "kind", "active", "updates", "path", "speed med", "speed p95", "teleports", "x", "y", "z", "above ear", "gain dB (min,max,med)", "size max"],
    motion.slots.map((s: any) => s.note ? [s.slot, s.kind, s.activeFraction, s.updates, "", "", "", "", "", "", "", "", "", s.note] : [s.slot, s.kind, s.activeFraction, s.updates, s.pathLength, s.speedMedian, s.speedP95, s.teleports, s.xRange, s.yRange, s.zRange, s.aboveEarFraction, s.gainDb, s.sizeMax])), "");
  const tl = motion.timeline;
  const step = Math.max(1, Math.ceil(tl.active.length / 40));
  L.push(`Timeline (every ${step} s; active/moving/elevated objects):`, "", table(["t(s)", "active", "moving", "elevated"], tl.active.map((_: number, i: number) => i).filter((i: number) => i % step === 0).map((i: number) => [i, tl.active[i], tl.moving[i], tl.elevated[i]])), "");
  L.push("## 3. Speakers (7.1.4)");
  L.push(table(["ch", "label", "RMS dBFS", "peak dBFS", "energy %", "centroid Hz", ...BANDS.map((b, i) => `${b} ${BAND_DESC[i]} (% of ch)`)],
    speakers.channels.map((c: any) => [c.ch, c.label, c.rmsDbfs, c.peakDbfs, r(c.energyShare * 100, 1), c.centroidHz, ...BANDS.map((b) => r(c.bandShareOfChannel[b] * 100, 0))])), "");
  L.push("Share of each band that lands in each channel (%):", "", table(["band", ...LABELS], BANDS.map((b, i) => [`${b} ${BAND_DESC[i]}`, ...speakers.channels.map((c: any) => r(c.bandShareOfBand[b] * 100, 0))])), "");
  L.push(`LFE: ${JSON.stringify(speakers.lfe)}`, "");
  L.push("Heights vs ear level:", "", table(["height", "counterpart", "signal r", "best ear match", "best r", "level vs counterpart dB", ...BANDS.map((b) => `env r ${b}`)],
    speakers.heights.map((h: any) => [h.label, h.counterpart, h.signalCorrWithCounterpart, h.bestEarMatch, h.bestEarSignalCorr, h.levelDbVsCounterpart, ...BANDS.map((b) => h.envelopeCorrWithCounterpartByBand[b])])), "");
  L.push(`Height pair correlations: ${JSON.stringify(speakers.heightPairs)}; height share of each band: ${JSON.stringify(speakers.heightBandShareOfBand)}`, "");
  L.push("Seconds each channel was in the top 3: " + JSON.stringify(speakers.top3SecondsPerChannel), "");
  const s10 = 10, hrows: unknown[][] = [];
  for (let t = 0; t < speakers.seconds; t += s10) hrows.push([t, ...HEIGHTS.map((h) => r(mean(speakers.level[h].slice(t, t + s10)), 1))]);
  L.push(`Height-channel level (dBFS, mean per ${s10} s; 1 s values are in the JSON):`, "", table(["t(s)", ...HEIGHTS.map((h) => LABELS[h]!)], hrows), "");
  L.push("## 4. Objects vs frequency", "Per-object audio is not available, so this only correlates 1 s object features (mean x/y/z/speed) with 1 s channel-band levels (dB) and the height share of each band. Correlation is not causation: the 16 objects are mixed in every channel at once.", "");
  L.push(table(["feature", "target", "r", "n s"], link.top.map((o: any) => [o.feature, o.target, o.r, o.n])), "");
  L.push("Group-level (object counts):", "", table(["feature", "target", "r", "n s"], link.groupLevel.map((o: any) => [o.feature, o.target, o.r, o.n])), "");
  L.push("**Cannot be known from this data:** which instrument/sound an object holds, the actual loudness or spectrum of one object, how much of a speaker's signal comes from which object, or the original authored objects (OpenJOC rebuilds about 16 groups from a 5.1 carrier). Speaker levels are the renderer's output (7.1.4), not the studio speaker feed.", "");
  return L.join("\n");
}

// ---------- main ----------
mkdirSync(outDir, { recursive: true });
const summaries: any[] = [];
for (const path of files) {
  const name = basename(path).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]+/g, "_");
  const t0 = performance.now();
  console.log(`[${name}] decoding (7.1.4)...`);
  const a = await decodeAudio(path);
  const seconds = a.samples / a.sr;
  let events = a.wasmEvents, source = "WASM positions (no gain / size / kind)";
  let cliNote = CLI ? "" : "no OpenJOC CLI (pass --openjoc-cli or put `openjoc` on PATH)";
  let cliRows = 0;
  if (CLI) {
    const tmp = mkdtempSync(join(tmpdir(), "atmos-"));
    try {
      const res = cliPositions(resolve(path), tmp);
      if (typeof res === "string") cliNote = res;
      else { cliRows = res.length; events = res; source = `OpenJOC CLI export-positions (${CLI})`; }
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  const nSlots = Math.max(a.objects, events.reduce((x, e) => Math.max(x, e.slot + 1), 0));
  const motion = analyseMotion(events, nSlots, seconds, a.sr, !!cliRows);
  const speakers = analyseSpeakers(a);
  const link = linkObjects(motion, speakers);
  const epochs = [...new Set(events.map((e) => e.epoch))].sort((x, y) => x - y);
  const kinds: Record<string, number[]> = {};
  for (const sl of motion.slots) (kinds[String(sl.kind)] ??= []).push(sl.slot as number);
  const stream = {
    file: basename(path).replace(/[^\x20-\x7e]/g, "?"), durationSec: r(seconds, 1), analysedSeconds: r(seconds, 1), sampleRate: a.sr, accessUnits: a.aus,
    objects: a.objects, complexity: a.complexity, topologyEpochs: epochs.length, positionSource: source, wasmPositionRecords: a.wasmEvents.length, cliPositionRows: cliRows || null,
    slotsByKind: kinds, cliNote: cliNote || null, decodeAndMeterSeconds: r(a.decodeSec, 1),
    channelOrderAssumption: "OpenJOC 7.1.4: " + LABELS.join(" "),
  };
  const rep: any = { name, earZ, stream, motion: { slots: motion.slots, summary: motion.summary, zHist: motion.zHist, timeline: motion.timeline, perSecond: motion.perSec.map((p) => ({ x: Array.from(p.x, (v) => r(v, 3)), y: Array.from(p.y, (v) => r(v, 3)), z: Array.from(p.z, (v) => r(v, 3)), speed: Array.from(p.speed, (v) => r(v, 3)), active: Array.from(p.active, (v) => r(v, 2)) })) }, speakers, link };
  rep.facts = facts(motion, speakers, link, a);
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(rep));
  writeFileSync(join(outDir, `${name}.md`), renderMd({ ...rep, motion: { ...rep.motion } }));
  summaries.push({ name, stream, motion: motion.summary, speakers, facts: rep.facts, link });
  console.log(`[${name}] done in ${((performance.now() - t0) / 1000).toFixed(1)} s (decode+meter ${a.decodeSec.toFixed(1)} s)`);
}

// summary.md
{
  const L = ["# Atmos reports: summary", ""];
  L.push(table(["file", "dur s", "objects", "epochs", "verdict", "moving/active", "speed mean", "elevated %", "teleports", "top3 path %", "heights % energy", "heights air %", "LFE % of sub", "max height~ear r", "LFE % energy"],
    summaries.map((s) => [s.name, s.stream.durationSec, s.stream.objects, s.stream.topologyEpochs, s.motion.verdict, `${s.motion.meanMovingObjects}/${s.motion.meanActiveObjects}`, s.motion.meanSpeedPerObjectSecond,
      r((s.motion.elevatedFractionOfActive ?? 0) * 100, 0), s.motion.totalTeleports, r((s.motion.top3PathShare ?? 0) * 100, 0), r(s.speakers.heightEnergyShare * 100, 1),
      r(s.speakers.heightBandShareOfBand.air * 100, 0), r(s.speakers.lfe.lfeSubShareOfAllSub * 100, 0), Math.max(...s.speakers.heights.map((h: any) => Math.abs(h.bestEarSignalCorr ?? 0))).toFixed(2), r(s.speakers.lfe.lfeEnergyShare * 100, 1)])), "");
  L.push("Centroid (Hz) per channel:", "", table(["file", ...LABELS], summaries.map((s) => [s.name, ...s.speakers.channels.map((c: any) => c.centroidHz)])), "");
  for (const s of summaries) L.push(`## ${s.name}`, ...s.facts.map((x: string) => `- ${x}`), "");
  writeFileSync(join(outDir, "summary.md"), L.join("\n"));
  console.log("wrote", resolve(outDir));
}
if (!existsSync(outDir)) process.exit(1);
