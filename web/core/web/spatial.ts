// E-AC-3 (Atmos) songs in the web version: Chrome cannot decode them, so OpenJOC's wasm module does (shared/openjoc.ts).
// Used only by the measuring worker (spatial-worker.ts), so the page never stalls. The wasm comes from the app's own files
// (the service worker has them cached); the head model only from the cache the settings page filled, never downloaded here.
import { configureOpenJoc, decoder as jocDecoder, spatialRender, type SpatialRender } from "../../../shared/openjoc";
import { loadHrtf, type HrtfId } from "../../../shared/openjoc-hrtf";
import { hrtfOf } from "../../../shared/spatial/config";
import { hrtfCache } from "../../../shared/spatial/hrtf-cache";

let configured: SpatialRender | null = null;
function setup(render: SpatialRender): void {
  if (configured === render) return;
  configured = render;
  configureOpenJoc(async () => {
    const res = await fetch("/openjoc.wasm");
    if (!res.ok) throw new Error("could not load the E-AC-3 decoder");
    const wasm = await res.arrayBuffer();
    const id: HrtfId | null = hrtfOf(render);
    const hrtfAsset = id ? await loadHrtf(id, { cache: hrtfCache(), fetch: () => Promise.reject(new Error("not downloaded here")) }) : null;
    return id && hrtfAsset ? { wasm, renderer: "binaural", hrtf: id, hrtfAsset } : { wasm, renderer: "stereo" };
  });
}

const SLICE = 64 * 1024; // bytes of the file per decode call

/** Decodes a song in the wanted render and hands its PCM on piece by piece. Returns the render it really got (stereo when the head model is missing). */
export async function decodeSpatial(file: File, render: SpatialRender, onPcm: (channels: Float32Array[], sampleRate: number) => void): Promise<SpatialRender> {
  setup(render);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const raw = bytes[0] === 0x0b && bytes[1] === 0x77; // a bare E-AC-3 stream, else an MP4 that holds one
  const codec = raw ? await jocDecoder() : await (await import("@audio/decode-mp4")).decoder();
  const give = (r: { channelData: Float32Array[]; sampleRate: number; samplesDecoded?: number }) => {
    const n = r.samplesDecoded ?? r.channelData[0]?.length ?? 0;
    if (n) onPcm(r.channelData.map((c) => c.subarray(0, n)), r.sampleRate);
  };
  try {
    for (let at = 0; at < bytes.length; at += SLICE) give(await codec.decode(bytes.subarray(at, at + SLICE)));
    give(await codec.flush());
  } finally { codec.free(); }
  return spatialRender() ?? "stereo";
}
