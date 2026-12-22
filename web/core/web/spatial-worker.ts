// A measuring worker for Atmos songs (built to /spatial-worker.js, a module worker): one part of a song in, its loudness out
// (spatial-measure.ts), off the page's thread. It keeps its decoder for the next part.
import { loadOpenJoc, type SpatialRender } from "../../../shared/openjoc";
import { loadHrtf } from "../../../shared/openjoc-hrtf";
import { hrtfOf, isWide } from "../../../shared/spatial/config";
import { hrtfCache } from "../../../shared/spatial/hrtf-cache";
import { DecoderPool } from "../../../shared/spatial/stream";
import { measurePart, type PartReply, type PartRequest } from "./spatial-measure";

const scope = self as unknown as { onmessage: ((e: MessageEvent<PartRequest | HeadCheck>) => void) | null; postMessage(m: PartReply): void };

let pool: { render: SpatialRender; decoders: DecoderPool } | null = null;
function poolFor(render: SpatialRender): DecoderPool {
  if (pool?.render === render) return pool.decoders;
  pool?.decoders.free();
  const id = hrtfOf(render);
  const ready = (async () => {
    const res = await fetch("/openjoc.wasm");
    if (!res.ok) throw new Error("could not load the E-AC-3 decoder");
    // the head model only from the cache the settings page filled, never downloaded here
    const hrtfAsset = id ? await loadHrtf(id, { cache: hrtfCache(), fetch: () => Promise.reject(new Error("not downloaded here")) }) : null;
    if (id && !hrtfAsset) throw new Error("the head model is not downloaded");
    return { joc: await loadOpenJoc(await res.arrayBuffer()), hrtfAsset };
  })();
  const decoders = new DecoderPool(async () => {
    const { joc, hrtfAsset } = await ready;
    return joc.create(id && hrtfAsset ? { renderer: "binaural", hrtf: id, hrtfAsset, wide: isWide(render) } : { renderer: "stereo" });
  }, 1);
  pool = { render, decoders };
  return decoders;
}

/** Is this SOFA file a head the decoder can play with? Answered with no hops, or the decoder's reason. */
export type HeadCheck = { head: Uint8Array };

scope.onmessage = async ({ data: m }) => {
  try {
    if ("head" in m) {
      const res = await fetch("/openjoc.wasm");
      if (!res.ok) throw new Error("could not load the E-AC-3 decoder");
      const joc = await loadOpenJoc(await res.arrayBuffer());
      for (const wide of [false, true]) joc.create({ renderer: "binaural", hrtf: "sofa-check", hrtfAsset: m.head, wide }).free();
      return scope.postMessage({ ok: true, hops: [] });
    }
    const read = async (at: number, n: number) => new Uint8Array(await m.file.slice(at, at + n).arrayBuffer());
    scope.postMessage({ ok: true, hops: await measurePart(read, m.units, poolFor(m.render), m.part) });
  } catch (e) {
    pool = null; // the next part starts clean
    scope.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
