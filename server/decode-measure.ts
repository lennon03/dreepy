// Runs inside the child process (`--measure <file>`): decodes the whole file and prints one JSON line {gain, lufs, peak}.
// With `--profile` it also runs the loudness lab's analysis on the same PCM and adds it as `profile` (shared/loudness).
// E-AC-3 (Atmos) is decoded by OpenJOC, both raw (`eac3`) and inside MP4 / WebM (the @audio/decode-eac3 override, stubs/openjoc-eac3).
// The decoders are the @audio/decode-* ones the `@audio/decode` package would pick, each loaded only when its format shows up.
import replaygain from "@audio/loudness-replaygain";
import getType from "audio-type";
import { analyze } from "../shared/loudness";
import { configureOpenJoc, spatialRender, type JocSetup } from "../shared/openjoc";

interface Codec { decode(chunk: Uint8Array): unknown; flush?(): unknown; free?(): void; ready?: Promise<unknown> }
interface Mod { decoder?: () => Promise<Codec>; default?: unknown }
interface Pcm { channelData: Float32Array[]; sampleRate: number; samplesDecoded?: number }
const loadMod = (m: Promise<unknown>) => m as Promise<Mod>;

// By content, not by extension. dedupe: the decoder turns mono into two equal channels, which would read 3 dB too loud.
const FORMATS: Record<string, { load: () => Promise<Mod>; dedupe: boolean }> = {
  mp3: { load: () => loadMod(import("@audio/decode-mp3")), dedupe: true },
  flac: { load: () => loadMod(import("@audio/decode-flac")), dedupe: false },
  opus: { load: () => loadMod(import("@audio/decode-opus")), dedupe: false },
  oga: { load: () => loadMod(import("@audio/decode-vorbis")), dedupe: false },
  m4a: { load: () => loadMod(import("@audio/decode-mp4")), dedupe: true },
  wav: { load: () => loadMod(import("@audio/decode-wav")), dedupe: false },
  aac: { load: () => loadMod(import("@audio/decode-aac")), dedupe: true },
  webm: { load: () => loadMod(import("@audio/decode-webm")), dedupe: false },
  mkv: { load: () => loadMod(import("@audio/decode-webm")), dedupe: true },
  eac3: { load: () => loadMod(import("../shared/openjoc")), dedupe: false },
};

async function openCodec(mod: Mod): Promise<Codec> {
  if (mod.decoder) return mod.decoder();
  const init = (mod.default ?? mod) as unknown;
  const codec = (typeof init === "function" ? await init() : init) as Codec;
  if (codec.ready) await codec.ready;
  return codec;
}

/** The decoded channels of a result, cut to the samples that were decoded; null when empty. */
function channelsOf(r: Pcm | undefined): Float32Array[] | null {
  if (!r?.channelData?.length) return null;
  const cut = r.samplesDecoded != null && r.samplesDecoded < r.channelData[0]!.length;
  const ch = cut ? r.channelData.map((c) => c.subarray(0, r.samplesDecoded)) : r.channelData;
  return ch[0]!.length ? ch : null;
}
/** Two equal channels back to one (checked on every 37th sample). */
function collapse(ch: Float32Array[]): Float32Array[] {
  if (ch.length !== 2) return ch;
  const [a, b] = ch as [Float32Array, Float32Array];
  for (let i = 0; i < a.length; i += 37) if (a[i] !== b[i]) return ch;
  return [a];
}
function join(parts: Float32Array[][]): Float32Array[] {
  const n = Math.max(...parts.map((p) => p.length));
  return Array.from({ length: n }, (_, c) => {
    const out = new Float32Array(parts.reduce((s, p) => s + p[c % p.length]!.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p[c % p.length]!, at); at += p[c % p.length]!.length; }
    return out;
  });
}

/** `setup`: how E-AC-3 is decoded (tests give their own); read only when a song in that codec shows up. */
export async function runMeasure(path: string, withProfile = false, setup?: () => Promise<JocSetup>): Promise<number> {
  try {
    configureOpenJoc(setup ?? (await import("./openjoc-setup")).openJocSetup());
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
    const type = getType(bytes);
    const format = type ? FORMATS[type] : undefined;
    if (!format) throw new Error(type ? `no decoder for ${type}` : "unknown audio format");
    const codec = await openCodec(await format.load());
    const parts: Float32Array[][] = [];
    let sampleRate = 0;
    try {
      for (const r of [(await codec.decode(bytes)) as Pcm, (await codec.flush?.()) as Pcm | undefined]) {
        const ch = channelsOf(r);
        if (!ch) continue;
        sampleRate ||= r!.sampleRate;
        parts.push(ch);
      }
    } finally { codec.free?.(); }
    if (!parts.length) throw new Error("no audio could be decoded");
    let channels = parts.length > 1 ? join(parts) : parts[0]!;
    if (format.dedupe) channels = collapse(channels);
    const r = replaygain(channels, { fs: sampleRate });
    if (!r) throw new Error("the song is silent");
    const render = spatialRender(); // set only when OpenJOC decoded the song
    console.log(JSON.stringify({ ...r, ...(render ? { render } : {}), ...(withProfile ? { profile: analyze(channels, sampleRate) } : {}) }));
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
