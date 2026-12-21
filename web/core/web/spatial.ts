// E-AC-3 (Atmos) songs in the web version: Chrome cannot decode them, so OpenJOC's wasm module does (shared/openjoc.ts),
// in the page, in slices with a yield between them so the page stays usable. (A Web Worker would need a second entry in
// build-web.ts; the slices keep each turn well under 0.3 s.)
import { configureOpenJoc, decoder as jocDecoder, spatialRender, type SpatialRender } from "../../../shared/openjoc";
import { loadHrtf, type HrtfCache } from "../../../shared/openjoc-hrtf";

// Not named "dreepy-…": the service worker drops the caches of old versions that start with that.
const CACHE = "openjoc-hrtf";
const cache: HrtfCache = {
  async get(file) {
    const hit = await (await caches.open(CACHE)).match(`./${file}`);
    return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
  },
  async put(file, bytes) { await (await caches.open(CACHE)).put(`./${file}`, new Response(bytes as BlobPart)); },
};

let configured = false;
function setup(): void {
  if (configured) return;
  configured = true;
  configureOpenJoc(async () => {
    const res = await fetch("./openjoc.wasm"); // kept by the service worker with the rest of the app
    if (!res.ok) throw new Error("could not load the E-AC-3 decoder");
    const wasm = await res.arrayBuffer();
    const hrtfAsset = await loadHrtf("ku100", { cache, fetch: (url) => fetch(url) });
    return hrtfAsset ? { wasm, renderer: "binaural", hrtf: "ku100", hrtfAsset } : { wasm, renderer: "stereo" };
  });
}

const SLICE = 64 * 1024; // bytes of the file per turn: about 0.7 s of music, well under 0.3 s of work

/** Decodes a song and hands its PCM on piece by piece. Returns how it was rendered. */
export async function decodeSpatial(file: File, onPcm: (channels: Float32Array[], sampleRate: number) => void): Promise<SpatialRender> {
  setup();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const raw = bytes[0] === 0x0b && bytes[1] === 0x77; // a bare E-AC-3 stream, else an MP4 that holds one
  const codec = raw ? await jocDecoder() : await (await import("@audio/decode-mp4")).decoder();
  const give = (r: { channelData: Float32Array[]; sampleRate: number; samplesDecoded?: number }) => {
    const n = r.samplesDecoded ?? r.channelData[0]?.length ?? 0;
    if (n) onPcm(r.channelData.map((c) => c.subarray(0, n)), r.sampleRate);
  };
  try {
    for (let at = 0; at < bytes.length; at += SLICE) {
      give(await codec.decode(bytes.subarray(at, at + SLICE)));
      await new Promise((r) => setTimeout(r));
    }
    give(await codec.flush());
  } finally { codec.free(); }
  return spatialRender() ?? "stereo";
}
