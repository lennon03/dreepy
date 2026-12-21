// How the desktop app decodes E-AC-3: OpenJOC's wasm module (embedded in the exe, else vendor/openjoc/) and, for the
// binaural render, a head model downloaded once into DATA_DIR/openjoc (shared/openjoc-hrtf.ts). No head model: stereo.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHrtf, type HrtfCache, type HrtfId } from "../shared/openjoc-hrtf";
import type { JocSetup } from "../shared/openjoc";
import { DATA_DIR } from "./config";
import { embedded } from "./embedded.gen";

export interface SetupOptions {
  /** Path of the wasm module (tests); default: the embedded one, else vendor/openjoc/openjoc.wasm. */
  wasm?: string;
  cacheDir?: string;
  /** Replaces fetch (tests never reach the network). */
  fetch?: (url: string) => Promise<Response>;
  /** "stereo" skips the head model. Default: env SEV_OPENJOC_RENDER, else ku100. */
  render?: HrtfId | "stereo";
}

export const fileCache = (dir: string): HrtfCache => ({
  async get(file) {
    const p = join(dir, file);
    return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
  },
  async put(file, bytes) {
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `${file}.${process.pid}.tmp`);
    writeFileSync(tmp, bytes);
    renameSync(tmp, join(dir, file)); // a half-written download is never taken for the file
  },
});

/** The setup function for configureOpenJoc(). It runs when the first E-AC-3 decoder is made. */
export function openJocSetup(o: SetupOptions = {}): () => Promise<JocSetup> {
  return async () => {
    const path = o.wasm ?? embedded?.openjoc ?? fileURLToPath(new URL("../vendor/openjoc/openjoc.wasm", import.meta.url));
    const wasm = new Uint8Array(await Bun.file(path).arrayBuffer());
    const want = o.render ?? (process.env.SEV_OPENJOC_RENDER as SetupOptions["render"]) ?? "ku100";
    if (want === "stereo") return { wasm, renderer: "stereo" };
    const hrtfAsset = await loadHrtf(want, { cache: fileCache(o.cacheDir ?? join(DATA_DIR, "openjoc")), fetch: o.fetch ?? ((url) => fetch(url)) });
    return hrtfAsset ? { wasm, renderer: "binaural", hrtf: want, hrtfAsset } : { wasm, renderer: "stereo" };
  };
}
