// Loudness lab against the normal gain, over a whole library. Reads the songs, never changes them; writes only into --out.
//   bun scripts/gain-report.ts <folder or files…> [--out gain-report] [--threshold 1.5] [--images 40] [--jobs N] [--limit N]
// Per song: the normal gain (ReplayGain, as the app measures it) and the lab's (ISO 226 weighted), what Dynamic does over time and how far
// Hybrid turns the bass down. Songs whose two gains differ by the threshold (dB) or more get a picture: spectrogram, loudness and gain over time.
// Writes report.md, songs.json (all numbers) and images/. Run it again to go on where it stopped. Needs ffmpeg and ffprobe on PATH.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, extname, join, relative, resolve } from "node:path";
import replaygain from "@audio/loudness-replaygain";
import { REFERENCE_LUFS } from "../shared/defaults";
import { analyze, labConfig, planGain, PROFILE_VERSION } from "../shared/loudness";
import type { LoudnessProfile } from "../shared/types";

const RATE = 48000;
const EXT = new Set([".flac", ".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".aiff", ".aif", ".wma", ".alac", ".ec3", ".mp4", ".webm"]);
const BANDS = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]; // octaves
const VERSION = `1.${PROFILE_VERSION}`; // a change of the analysis measures the songs again

interface Row {
  key: string; file: string; seconds: number;
  lufs: number; isoLufs: number; normalDb: number; labDb: number; diffDb: number; truePeakDb: number;
  dynMinDb: number; dynMaxDb: number; dynMeanAbsDb: number; atLimitPct: number; // Dynamic: the gain on top, and how much of the song sits at the swing limit
  bassToMidDb: number; bassScaleMin: number; bassScaleMean: number; // Hybrid
  bands: number[]; // octave levels, dB relative to the whole song
}
type Job = { path: string; name: string; key: string; image: string | null; threshold: number };
type Done = { row: Row; image: boolean } | { name: string; error: string };

const r1 = (x: number) => Math.round(x * 10) / 10, r2 = (x: number) => Math.round(x * 100) / 100;
const sign = (x: number) => (x > 0 ? "+" : "") + x.toFixed(1);

function ff(cmd: string[], stdin?: Uint8Array): Uint8Array {
  const p = Bun.spawnSync(cmd, { stdin: stdin ?? "ignore", stdout: "pipe", stderr: "pipe", maxBuffer: 4 * 2 ** 30 });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString().trim().split("\n").pop() || `${cmd[0]} failed`);
  return p.stdout;
}

function decode(path: string): Float32Array[] {
  const n = Number(new TextDecoder().decode(ff(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", path])).trim().split(/\s|,/)[0]);
  const ch = n === 1 ? 1 : 2;
  const raw = ff(["ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0", "-ac", String(ch), "-ar", String(RATE), "-f", "f32le", "-"]);
  const pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.byteLength & ~3)));
  const len = Math.floor(pcm.length / ch);
  return Array.from({ length: ch }, (_, c) => { const o = new Float32Array(len); for (let i = 0; i < len; i++) o[i] = pcm[i * ch + c]!; return o; });
}

/** Octave band levels (dB, relative to their sum) from Hann windowed FFTs. */
function octaves(ch: Float32Array[]): number[] {
  const N = 4096, power = new Float64Array(BANDS.length), re = new Float64Array(N), im = new Float64Array(N);
  const bandOf = Array.from({ length: N / 2 }, (_, k) => { const f = (k * RATE) / N; return BANDS.findIndex((b) => f >= b / Math.SQRT2 && f < b * Math.SQRT2); });
  for (const c of ch) for (let at = 0; at + N <= c.length; at += N) {
    for (let i = 0, j = 0; i < N; i++) {
      re[j] = c[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[j] = 0; // bit-reversed order
      let m = N >> 1;
      while (m >= 1 && j & m) { j ^= m; m >>= 1; }
      j |= m;
    }
    for (let size = 2; size <= N; size <<= 1) {
      const h = size >> 1, wr = Math.cos((2 * Math.PI) / size), wi = -Math.sin((2 * Math.PI) / size);
      for (let s = 0; s < N; s += size) for (let k = 0, cr = 1, ci = 0; k < h; k++) {
        const a = s + k, b = a + h, xr = re[b]! * cr - im[b]! * ci, xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a]! += xr; im[a]! += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
    for (let k = 1; k < N / 2; k++) if (bandOf[k]! >= 0) power[bandOf[k]!]! += re[k]! ** 2 + im[k]! ** 2;
  }
  const sum = power.reduce((a, b) => a + b, 0) || 1;
  return Array.from(power, (p) => r1(10 * Math.log10(Math.max(p / sum, 1e-9))));
}

const cfg = labConfig(undefined);

/** Spectrogram (log frequency), then a graph under it: grey = loudness against the song's own (+-12 dB), blue = Dynamic's gain, orange = Hybrid's bass (top = full). */
function picture(path: string, out: string, p: LoudnessProfile) {
  const W = 1600, H = 260, px = new Uint8Array(W * H * 3).fill(18), plan = planGain(p, cfg), n = plan.gainDb.length;
  const dot = (x: number, y: number, c: number[]) => { if (y >= 0 && y < H) px.set(c, (y * W + x) * 3); };
  const y = (db: number) => Math.round(H / 2 - (db / 12) * (H / 2 - 4));
  for (const db of [-12, -6, 0, 6, 12]) for (let x = 0; x < W; x++) dot(x, y(db), db === 0 ? [95, 95, 95] : [45, 45, 45]);
  const line = (value: (i: number) => number | null, c: number[]) => {
    let last: number | null = null;
    for (let x = 0; x < W; x++) {
      const v = value(Math.min(n - 1, Math.floor((x / W) * n)));
      if (v === null) { last = null; continue; }
      const at = Math.max(0, Math.min(H - 2, y(v))), from = last ?? at;
      for (let k = Math.min(from, at); k <= Math.max(from, at) + 1; k++) dot(x, k, c);
      last = at;
    }
  };
  line((i) => (p.frames.sliding[i]! > -70 ? p.frames.sliding[i]! - p.integratedLufs : null), [170, 170, 170]);
  line((i) => plan.bassScale[i]! * 24 - 12, [230, 140, 50]);
  line((i) => plan.gainDb[i]!, [80, 150, 255]);
  ff(["ffmpeg", "-v", "error", "-y", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-i", "pipe:0", "-filter_complex",
    `[0:a:0]aformat=channel_layouts=mono,aresample=${RATE},showspectrumpic=s=${W}x512:legend=0:scale=log:fscale=log:start=20:stop=20000,format=rgb24,scale=${W}:512[s];[s][1:v]vstack`, "-frames:v", "1", out], px);
}

function measure(j: Job): Done {
  try {
    const ch = decode(j.path);
    const rg = replaygain(ch, { fs: RATE });
    if (!rg) return { name: j.name, error: "silent" };
    const p = analyze(ch, RATE);
    if (!(p.isoLufs > -70)) return { name: j.name, error: "silent" };
    const plan = planGain(p, cfg), g = plan.gainDb, mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    const labDb = REFERENCE_LUFS - p.isoLufs;
    const row: Row = {
      key: j.key, file: j.name, seconds: Math.round(p.durationSec), lufs: r2(rg.lufs), isoLufs: p.isoLufs, normalDb: r2(rg.gain), labDb: r2(labDb), diffDb: r2(labDb - rg.gain), truePeakDb: p.maxTruePeakDb,
      dynMinDb: r1(g.reduce((a, b) => Math.min(a, b), 0)), dynMaxDb: r1(g.reduce((a, b) => Math.max(a, b), 0)), dynMeanAbsDb: r1(mean(g.map(Math.abs))),
      atLimitPct: Math.round(100 * mean(g.map((v) => (Math.abs(v) >= cfg.maxDynamicSwingDb - 0.05 ? 1 : 0)))),
      bassToMidDb: p.meanBassToMidDb, bassScaleMin: r2(plan.bassScale.reduce((a, b) => Math.min(a, b), 1)), bassScaleMean: r2(mean(plan.bassScale)), bands: octaves(ch),
    };
    const image = !!j.image && Math.abs(row.diffDb) >= j.threshold;
    if (image) picture(j.path, j.image!, p);
    return { row, image };
  } catch (e) { return { name: j.name, error: e instanceof Error ? e.message : String(e) }; }
}

// ---------- worker ----------
if (!Bun.isMainThread) {
  self.onmessage = (e: MessageEvent<Job>) => { postMessage(measure(e.data)); };
} else await main();

// ---------- main ----------
async function main() {
  const argv = process.argv.slice(2), inputs: string[] = [];
  let out = "gain-report", threshold = 1.5, images = 40, jobs = Math.max(1, Math.min(8, availableParallelism() - 1)), limit = Infinity;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--out") out = argv[++i]!;
    else if (a === "--threshold") threshold = Number(argv[++i]);
    else if (a === "--images") images = Number(argv[++i]);
    else if (a === "--jobs") jobs = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--limit") limit = Number(argv[++i]);
    else inputs.push(a);
  }
  if (!inputs.length || !(threshold >= 0)) { console.error("usage: bun scripts/gain-report.ts <folder or files…> [--out dir] [--threshold dB] [--images N] [--jobs N] [--limit N]"); process.exit(1); }
  for (const t of ["ffmpeg", "ffprobe"]) if (!Bun.which(t)) { console.error(`${t} was not found on PATH`); process.exit(1); }

  const found: { path: string; name: string }[] = [];
  const walk = (path: string, root: string) => {
    if (statSync(path).isDirectory()) { for (const f of readdirSync(path).sort()) if (!f.startsWith(".")) walk(join(path, f), root); }
    else if (EXT.has(extname(path).toLowerCase())) found.push({ path, name: path === root ? basename(path) : relative(root, path) });
  };
  for (const i of inputs) walk(resolve(i), resolve(i));
  const songs = found.slice(0, limit);
  if (!songs.length) { console.error("no songs found"); process.exit(1); }

  mkdirSync(join(out, "images"), { recursive: true });
  const cache = join(out, "songs.json");
  let before: Row[] = [];
  try { before = (JSON.parse(readFileSync(cache, "utf8")) as { songs: Row[] }).songs; } catch { /* the first run */ }
  const known = new Map(before.map((r) => [r.key, r]));
  const imageOf = (key: string) => join(out, "images", `${Bun.hash(key).toString(16)}.png`);
  const rows: Row[] = [], failed: { name: string; error: string }[] = [], todo: Job[] = [];
  for (const s of songs) {
    const st = statSync(s.path), key = `${VERSION}|${s.path}|${st.size}|${Math.round(st.mtimeMs)}`, r = known.get(key);
    if (r) rows.push({ ...r, file: s.name }); else todo.push({ path: s.path, name: s.name, key, image: null, threshold });
  }
  const save = () => writeFileSync(cache, JSON.stringify({ threshold, bandsHz: BANDS, songs: rows }, null, 1));

  const run = (list: Job[], each: (d: Done) => void) => new Promise<void>((done) => {
    let next = 0, open = 0;
    for (let w = 0; w < Math.min(jobs, list.length); w++) {
      const worker = new Worker(import.meta.url);
      const give = () => { const j = list[next++]; if (j) worker.postMessage(j); else { worker.terminate(); if (--open === 0) done(); } };
      worker.onmessage = (e: MessageEvent<Done>) => { each(e.data); give(); };
      open++;
      give();
    }
    if (!list.length) done();
  });

  let n = 0;
  await run(todo, (d) => {
    if ("error" in d) failed.push(d); else rows.push(d.row);
    if (++n % 10 === 0 || n === todo.length) { save(); console.log(`${n}/${todo.length} measured`); }
  });
  rows.sort((a, b) => Math.abs(b.diffDb) - Math.abs(a.diffDb));
  save();

  // the pictures last, so the largest differences get them
  const over = rows.filter((r) => Math.abs(r.diffDb) >= threshold), path = new Map(songs.map((s) => [s.name, s.path]));
  const want = over.slice(0, images).filter((r) => !existsSync(imageOf(r.key)));
  if (want.length) console.log(`${want.length} pictures`);
  await run(want.map((r) => ({ path: path.get(r.file)!, name: r.file, key: r.key, image: imageOf(r.key), threshold })), (d) => { if ("error" in d) failed.push(d); });

  const d = rows.map((r) => r.diffDb).sort((a, b) => a - b), q = (x: number) => d[Math.round((d.length - 1) * x)] ?? 0;
  const cell = (s: string) => s.replace(/[|\\]/g, " ");
  const md = [
    "# Loudness lab against the normal gain", "",
    `${rows.length} songs, ${over.length} differ by ${threshold} dB or more${failed.length ? `, ${failed.length} failed` : ""}.`, "",
    `Lab minus normal gain: median ${sign(q(0.5))} dB, 10% to 90% ${sign(q(0.1))} to ${sign(q(0.9))}, lowest ${sign(q(0))}, highest ${sign(q(1))}. Above 0 the lab plays the song louder.`, "",
    `Dynamic range: the gain it adds over the song (limit ${cfg.maxDynamicSwingDb} dB). At limit: share of the song spent there. Hybrid bass: lowest and mean share of the bass boost that is kept.`, "",
    "| Song | Normal | Lab | Difference | Dynamic range | At limit | Bass to mid | Hybrid bass | Picture |", "|---|--:|--:|--:|--:|--:|--:|--:|---|",
    ...rows.map((r) => `| ${cell(r.file)} | ${sign(r.normalDb)} | ${sign(r.labDb)} | ${sign(r.diffDb)} | ${sign(r.dynMinDb)} to ${sign(r.dynMaxDb)} | ${r.atLimitPct}% | ${sign(r.bassToMidDb)} | ${r.bassScaleMin} / ${r.bassScaleMean} | ${Math.abs(r.diffDb) >= threshold && existsSync(imageOf(r.key)) ? `[open](images/${basename(imageOf(r.key))})` : ""} |`),
    ...(failed.length ? ["", "## Failed", "", ...failed.map((f) => `- ${f.name}: ${f.error}`)] : []), "",
    "Pictures: spectrogram on top (20 Hz to 20 kHz, low at the bottom). Below, on a scale of 12 dB either way: grey = loudness against the song's own average, blue = Dynamic's gain, orange = Hybrid's bass (top = all of it).", "",
  ].join("\n");
  writeFileSync(join(out, "report.md"), md);
  console.log(`${rows.length} songs, ${over.length} over ${threshold} dB, ${failed.length} failed: ${join(out, "report.md")}`);
}
