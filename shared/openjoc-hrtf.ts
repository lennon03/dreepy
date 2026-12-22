// The head models (HRTF) OpenJOC's binaural renderer needs. They are not in the app: one is downloaded the first time
// it is used, checked against the size and SHA-256 below, and kept in a cache. No Node-only APIs (Bun, browser, Worker).

/** The heads Dreepy knows by name. */
export type BuiltinHead = "dreepy" | "ku100" | "kemar";
/** Or a SOFA file of the user's own, named by the start of its SHA-256, so another file is another head. */
export type HrtfId = BuiltinHead | `sofa-${string}`;
/** The largest SOFA file the decoder takes. */
export const MAX_SOFA_BYTES = 64 * 1024 * 1024;

const COMMIT = "f83b8fac2d3953966fb987df13850bf15408d7b7"; // the OpenJOC commit the wasm module is built from
const RAW = `https://raw.githubusercontent.com/chyinan/OpenJOC/${COMMIT}/crates/openjoc-sofa/assets/`;

export const HRTF_ASSETS: Record<BuiltinHead, { file: string; url: string; bytes: number; sha256: string; index: number }> = {
  // Dreepy's own head model, a SOFA file served by the app itself (web/assets/hrtf/, copied by build-pwa.ts); it is not precached
  dreepy: { file: "dreepy-default.sofa", url: "/hrtf/dreepy-default.sofa", bytes: 2773919, sha256: "3b7eaf4edc10a019adbcfda7c9144e4ad20a907c1e362b7e735af22d5e309ae7", index: -1 },
  ku100: { file: "sadie-ii-d1-ku100.ojhrtf", url: RAW + "sadie-ii-d1-ku100.ojhrtf", bytes: 18374724, sha256: "78d048a68f84d34051578c262e401e35baa0e718901f85349afe0232f985d4df", index: 0 },
  kemar: { file: "sadie-ii-d2-kemar.ojhrtf", url: RAW + "sadie-ii-d2-kemar.ojhrtf", bytes: 18374724, sha256: "b2f42ca2ce9ef2dfa7e3eff263543c4f306d0ac95bd684cf5ca344c88d6bd461", index: 1 },
};

/** Where a downloaded asset is kept: Cache Storage in the browser. */
export interface HrtfCache {
  get(file: string): Promise<Uint8Array | null>;
  put(file: string, bytes: Uint8Array): Promise<void>;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const ownHead = (id: string): id is `sofa-${string}` => /^sofa-[0-9a-f]{16}$/.test(id);
/** The id of a SOFA file. */
export const sofaId = async (bytes: Uint8Array): Promise<`sofa-${string}`> => `sofa-${hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource)).slice(0, 16)}`;
/** Its name in the cache. */
export const hrtfFile = (id: HrtfId): string => (ownHead(id) ? `${id}.sofa` : HRTF_ASSETS[id as BuiltinHead].file);

/** True when the bytes are exactly the asset (size and SHA-256). */
export async function hrtfValid(id: HrtfId, bytes: Uint8Array): Promise<boolean> {
  if (ownHead(id)) return (await sofaId(bytes)) === id;
  const a = HRTF_ASSETS[id as BuiltinHead];
  return bytes.length === a.bytes && hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource)) === a.sha256;
}

/**
 * The asset's bytes from the cache, else downloaded (and cached). Null when it cannot be had or is not the pinned file:
 * the caller then renders in stereo. A bad cache entry is ignored, a bad download is never cached.
 */
export async function loadHrtf(id: HrtfId, o: { cache: HrtfCache; fetch: (url: string) => Promise<Response> }): Promise<Uint8Array | null> {
  try {
    const hit = await o.cache.get(hrtfFile(id)).catch(() => null);
    if (hit && (await hrtfValid(id, hit))) return hit;
    if (ownHead(id)) return null; // the user's file: nowhere to download it from
    const a = HRTF_ASSETS[id as BuiltinHead];
    const res = await o.fetch(a.url);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!(await hrtfValid(id, bytes))) return null;
    await o.cache.put(a.file, bytes).catch(() => {}); // not being able to keep it only means downloading it again next time
    return bytes;
  } catch {
    return null;
  }
}
