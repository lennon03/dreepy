// Where the downloaded head models are kept in the web version: one Cache Storage cache, shared by the page, the measuring worker
// and the service worker. Its name does not start with "dreepy-", so the service worker's cleanup of old app caches leaves it alone.
import type { HrtfCache } from "../openjoc-hrtf";

export const HRTF_CACHE = "openjoc-hrtf";

export const hrtfCache = (): HrtfCache => ({
  async get(file) {
    const hit = await (await caches.open(HRTF_CACHE)).match(`/${file}`);
    return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
  },
  async put(file, bytes) { await (await caches.open(HRTF_CACHE)).put(`/${file}`, new Response(bytes as BlobPart)); },
});
