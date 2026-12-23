// The page's view of "how Atmos songs play" in the web version: the setting, which head models are downloaded (kept in Cache
// Storage, shared/spatial/hrtf-cache.ts) and so which render will play. The store and the backend both read it; the settings
// page downloads through it.
import { HRTF_ASSETS, hrtfFile, hrtfValid, loadHrtf, MAX_SOFA_BYTES, ownHead, sofaId, type BuiltinHead, type HrtfId } from "../../../shared/openjoc-hrtf";
import type { SpatialRender } from "../../../shared/openjoc";
import { cleanSpatialMode, DEFAULT_SPATIAL_MODE, playRender, sofaError } from "../../../shared/spatial/config";
import { HRTF_CACHE, hrtfCache } from "../../../shared/spatial/hrtf-cache";
import type { PartReply } from "./spatial-measure";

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
// Head turning: the page's side of it (head-turn.svelte.ts) says here whether it can take a render's virtual speakers.
let turner: ((render: SpatialRender) => Promise<boolean>) | null = null;
export function setTurner(f: typeof turner): void { turner = f; }
/** True when a stream of `render` should carry the virtual speakers: head turning is on and its head is loaded for it. */
export const turns = async (render: SpatialRender): Promise<boolean> => render !== "stereo" && !!turner && (await turner(render));

/** The render that plays now: the setting, or stereo while its head model is missing. */
export const targetRender = (): SpatialRender => playRender(mode, hrtfReady);

/** Reads which head models are in the cache (checked against their SHA-256, so a broken file counts as missing). Never throws. */
export async function checkHrtf(): Promise<void> {
  await readOwnHeads();
  for (const id of [...(Object.keys(HRTF_ASSETS) as BuiltinHead[]), ...own.map((h) => h.id)]) {
    try {
      const bytes = await hrtfCache().get(hrtfFile(id));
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
  if (ownHead(id)) return ready.has(id);
  const total = HRTF_ASSETS[id as BuiltinHead].bytes;
  const bytes = await loadHrtf(id, { cache: hrtfCache(), fetch: withProgress((n) => onProgress(Math.min(1, n / total))) }).catch(() => null);
  if (bytes) { if (!ready.has(id)) { ready.add(id); changed(); } }
  return !!bytes;
}

// ---------- the user's own SOFA files: kept in the same cache, the file's name in a header ----------
export interface OwnHead { id: `sofa-${string}`; name: string }
let own: OwnHead[] = [];
export const ownHeads = (): readonly OwnHead[] => own;
const NAME = "x-head-name";

async function readOwnHeads(): Promise<void> {
  try {
    const cache = await caches.open(HRTF_CACHE), found: OwnHead[] = [];
    for (const r of await cache.keys()) {
      const id = new URL(r.url).pathname.slice(1).replace(/\.sofa$/, "");
      if (ownHead(id)) found.push({ id, name: decodeURIComponent((await cache.match(r))?.headers.get(NAME) ?? "") || "My head" });
    }
    own = found;
  } catch { own = []; }
}

/** Checks a SOFA file with the decoder and keeps it. Throws, in the app's words, when it cannot be used. */
export async function importHead(file: File): Promise<OwnHead> {
  if (file.size > MAX_SOFA_BYTES) throw new Error(sofaError("resource limit"));
  const bytes = new Uint8Array(await file.arrayBuffer()), id = await sofaId(bytes);
  const w = new Worker("/spatial-worker.js", { type: "module" });
  try {
    const r = await new Promise<PartReply>((resolve, reject) => {
      w.onmessage = (e: MessageEvent<PartReply>) => resolve(e.data);
      w.onerror = () => reject(new Error(sofaError("decoder")));
      w.postMessage({ head: bytes });
    });
    if (!r.ok) throw new Error(sofaError(r.error));
  } finally { w.terminate(); }
  const name = file.name.replace(/\.sofa$/i, "") || "My head";
  await (await caches.open(HRTF_CACHE)).put(`/${hrtfFile(id)}`, new Response(bytes, { headers: { [NAME]: encodeURIComponent(name) } }))
    .catch(() => { throw new Error("There is no room to keep this file. Free some space and try again."); });
  await readOwnHeads();
  ready.add(id);
  changed();
  return own.find((h) => h.id === id) ?? { id, name };
}
export async function removeHead(id: OwnHead["id"]): Promise<void> {
  await (await caches.open(HRTF_CACHE)).delete(`/${hrtfFile(id)}`);
  own = own.filter((h) => h.id !== id);
  ready.delete(id);
  changed();
}
