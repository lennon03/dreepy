// Speed test of the OpenJOC wasm wrapper: `bun scripts/openjoc-bench.ts [--wav outDir] [file.ec3|.m4a ...]`
// (node 22: `node --experimental-transform-types scripts/openjoc-bench.ts`, raw .ec3 only). Never plays anything.
// With no files it uses the fixtures, repeated to about 60 s. A .m4a goes through decode-mp4's demuxer, with the
// E-AC-3 decoder it loads swapped for one that only keeps the frames (Bun only); that is also the path Phase 1 uses.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { loadOpenJoc, type JocOptions, type JocDecoder, type OpenJoc, type Pcm } from "../shared/openjoc.ts";

const WASM = process.env.OPENJOC_WASM ?? new URL("../vendor/openjoc/openjoc-embedded.wasm", import.meta.url).pathname;
const isBun = !!process.versions.bun;
const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`../shared/fixtures/openjoc/${n}`, import.meta.url)));
const cat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

const RENDERS: [string, JocOptions][] = [
  ["stereo", { renderer: "stereo" }],
  ["binaural KU100", { renderer: "binaural", hrtf: "ku100" }],
  ["binaural KEMAR", { renderer: "binaural", hrtf: "kemar" }],
  ["speaker 7.1.4", { renderer: "speaker", layout: "7.1.4" }],
];

// the frames of the first E-AC-3 track of an MP4, as decode-mp4 would hand them to @audio/decode-eac3
async function demux(path: string): Promise<Uint8Array> {
  if (!isBun) throw new Error("needs Bun (module override)");
  const kept: Uint8Array[] = [];
  Bun.plugin({
    name: "capture-eac3",
    setup(b) {
      b.module("@audio/decode-eac3", () => ({
        exports: { decoder: async () => ({ decode: (x: Uint8Array) => (kept.push(x.slice()), { channelData: [], sampleRate: 0 }), flush: () => ({ channelData: [], sampleRate: 0 }), free() {} }) },
        loader: "object",
      }));
    },
  });
  const { decoder } = await import("@audio/decode-mp4");
  const dec = await decoder();
  const file = new Uint8Array(readFileSync(path));
  for (let at = 0; at < file.length; at += 1 << 20) await dec.decode(file.subarray(at, at + (1 << 20)));
  await dec.flush();
  dec.free();
  return cat(kept);
}

async function load(args: string[]): Promise<[string, Uint8Array][]> {
  if (!args.length) {
    // the 512 KB lifecycle stream (4.1 s) back to back, to about 60 s
    const life = fixture("joc.lifecycle.ec3");
    return [["fixtures x15", cat(Array.from({ length: 15 }, () => life))]];
  }
  const out: [string, Uint8Array][] = [];
  for (const f of args) {
    try {
      out.push([basename(f), /\.(m4a|mp4|mov)$/i.test(f) ? await demux(f) : new Uint8Array(readFileSync(f))]);
    } catch (e) {
      console.log(`skip ${f}: ${(e as Error).message}`);
    }
  }
  return out;
}

function wavFile(pcm: Pcm): Uint8Array {
  const ch = pcm.channelData.length, n = pcm.samplesDecoded, out = new Uint8Array(44 + n * ch * 2), v = new DataView(out.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => (out[o + i] = c.charCodeAt(0)));
  tag(0, "RIFF"); v.setUint32(4, 36 + n * ch * 2, true); tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, pcm.sampleRate, true);
  v.setUint32(28, pcm.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, n * ch * 2, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) v.setInt16(44 + (i * ch + c) * 2, Math.round(Math.max(-1, Math.min(1, pcm.channelData[c]![i]!)) * 32767), true);
  return out;
}

const SLICE = 64 * 1024;
async function bench(name: string, label: string, opts: JocOptions, bytes: Uint8Array, keepSec: number) {
  const joc: OpenJoc = await loadOpenJoc(readFileSync(WASM));
  const d: JocDecoder = joc.create(opts);
  let samples = 0, ch = 0, peak = 0, sq = 0, kept: Pcm[] = [], keptN = 0, error = "";
  const take = (p: Pcm) => {
    if (!p.samplesDecoded) return;
    ch = p.channelData.length;
    samples += p.samplesDecoded;
    for (const c of p.channelData) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]!); if (a > peak) peak = a; sq += c[i]! * c[i]!; }
    if (keptN < keepSec * 48000) { kept.push(p); keptN += p.samplesDecoded; }
  };
  const t0 = performance.now();
  try {
    for (let at = 0; at < bytes.length; at += SLICE) take(d.decode(bytes.subarray(at, at + SLICE)));
    take(d.flush());
  } catch (e) { error = (e as Error).message; }
  const wall = (performance.now() - t0) / 1000;
  const st = d.stats;
  const row = {
    stream: name, renderer: label, ch, "audio s": +(samples / 48000).toFixed(2), samples, "wall s": +wall.toFixed(2),
    "x realtime": +(samples / 48000 / wall).toFixed(1), "wasm MB": +(joc.memoryBytes / 1048576).toFixed(0),
    "rss MB": +(process.resourceUsage().maxRSS / 1024).toFixed(0), "own x rt": +st.realtimeFactor.toFixed(1),
    "own mean ms": +st.total.meanMs.toFixed(3), "own p95 ms": +st.total.p95Ms.toFixed(3), "own max ms": +st.total.maxMs.toFixed(3),
    objects: d.objectCount, complexity: d.complexity, AUs: st.accessUnits, peak: +peak.toFixed(3), rms: +Math.sqrt(sq / Math.max(1, samples * ch)).toFixed(4), error,
  };
  d.free();
  return { row, kept };
}

const argv = process.argv.slice(2);
const wavAt = argv.indexOf("--wav");
const wavDir = wavAt >= 0 ? argv.splice(wavAt, 2)[1] : null;
const rows: object[] = [];
for (const [name, bytes] of await load(argv)) {
  console.log(`${name}: ${(bytes.length / 1048576).toFixed(1)} MB of E-AC-3, ${isBun ? "bun " + Bun.version : "node " + process.versions.node}`);
  for (const [label, opts] of RENDERS) {
    const { row, kept } = await bench(name, label, opts, bytes, wavDir && opts.renderer !== "speaker" ? 30 : 0);
    rows.push(row);
    if (wavDir && kept.length) {
      mkdirSync(wavDir, { recursive: true });
      const n = Math.min(30 * 48000, kept.reduce((a, p) => a + p.samplesDecoded, 0));
      const pcm: Pcm = { sampleRate: 48000, samplesDecoded: n, channelData: kept[0]!.channelData.map((_, c) => {
        const o = new Float32Array(n);
        let at = 0;
        for (const p of kept) { const part = p.channelData[c]!.subarray(0, n - at); o.set(part, at); at += part.length; if (at >= n) break; }
        return o;
      }) };
      let pk = 0, sq = 0, clip = 0;
      for (const c of pcm.channelData) for (const x of c) { pk = Math.max(pk, Math.abs(x)); sq += x * x; if (Math.abs(x) > 1) clip++; }
      const file = `${wavDir}/${name.replace(/\W+/g, "_")}-${label.replace(/\W+/g, "_")}-30s.wav`;
      writeFileSync(file, wavFile(pcm));
      console.log(`wrote ${file}: peak ${pk.toFixed(4)}, rms ${Math.sqrt(sq / (n * 2)).toFixed(4)}, samples over 1: ${clip}`);
    }
  }
}
console.table(rows);
