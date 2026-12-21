// The page's view of "how Atmos songs play" in the web version: the setting, which head models are downloaded (kept in Cache
// Storage, shared/spatial/hrtf-cache.ts) and so which render will play. The store and the backend both read it; the settings
// page downloads through it.
import { HRTF_ASSETS, hrtfValid, loadHrtf, type HrtfId } from "../../../shared/openjoc-hrtf";
import type { SpatialRender } from "../../../shared/openjoc";
import { cleanSpatialMode, DEFAULT_SPATIAL_MODE, playRender } from "../../../shared/spatial/config";
import { hrtfCache } from "../../../shared/spatial/hrtf-cache";

let mode: SpatialRender = DEFAULT_SPATIAL_MODE;
const ready = new Set<HrtfId>();
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());

/** Called when the setting or a downloaded head model changes. Returns the way to stop listening. */
export function onSpatialChange(f: () => void): () => void { subs.add(f); return () => subs.delete(f); }

export function setSpatialMode(m: unknown): void {
  const next = cleanSpatialMode(m);
  if (next !== mode) { mode = next; changed(); }
}
export const hrtfReady = (id: HrtfId): boolean => ready.has(id);
/** The render that plays now: the setting, or stereo while its head model is missing. */
export const targetRender = (): SpatialRender => playRender(mode, hrtfReady);

/** Reads which head models are in the cache (checked against their SHA-256, so a broken file counts as missing). Never throws. */
export async function checkHrtf(): Promise<void> {
  for (const id of Object.keys(HRTF_ASSETS) as HrtfId[]) {
    try {
      const bytes = await hrtfCache().get(HRTF_ASSETS[id].file);
      if (bytes && (await hrtfValid(id, bytes))) { if (!ready.has(id)) { ready.add(id); changed(); } }
      else if (ready.delete(id)) changed();
    } catch { /* no Cache Storage: stereo only */ }
  }
}

/** A fetch that reports the bytes read so far (of the unpacked file) as the body streams in. */
const withProgress = (on: (done: number) => void) => async (url: string): Promise<Response> => {
  const res = await fetch(url);
  if (!res.ok || !res.body) return res;
  const reader = res.body.getReader();
  let done = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const r = await reader.read();
      if (r.done) { c.close(); return; }
      done += r.value.length;
      on(done);
      c.enqueue(r.value);
    },
    cancel: (why) => reader.cancel(why),
  });
  return new Response(body, { status: res.status, headers: res.headers });
};

/** Downloads a head model (once; a cached one is only checked). `onProgress` gets 0..1. True when it is ready. */
export async function downloadHrtf(id: HrtfId, onProgress: (fraction: number) => void = () => {}): Promise<boolean> {
  const total = HRTF_ASSETS[id].bytes;
  const bytes = await loadHrtf(id, { cache: hrtfCache(), fetch: withProgress((n) => onProgress(Math.min(1, n / total))) }).catch(() => null);
  if (bytes) { if (!ready.has(id)) { ready.add(id); changed(); } }
  return !!bytes;
}
