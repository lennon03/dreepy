import { join } from "node:path";
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { DATA_DIR } from "./config";

type Art = { bytes: Uint8Array | null; file: string | null; type: string };

const dir = join(DATA_DIR, "covers");
const pending = new Map<string, Promise<Uint8Array | string | null>>();
let n = 0;

function key(art: Art): string | null {
  if (art.file) {
    const s = statSync(art.file);
    return Bun.hash(`${art.file}|${s.mtimeMs}|${s.size}`).toString(16);
  }
  return art.bytes ? Bun.hash(art.bytes).toString(16) : null;
}

async function make(art: Art, size: number, path: string): Promise<Uint8Array | string | null> {
  try {
    if (existsSync(path)) return path;
    const out = await new Bun.Image((art.file ?? art.bytes)!)
      .resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).bytes();
    try {
      mkdirSync(dir, { recursive: true });
      const tmp = `${path}.${process.pid}.${n++}.part`;
      writeFileSync(tmp, out);
      renameSync(tmp, path);
    } catch { /* not cached, still served */ }
    return out;
  } catch {
    return null;
  }
}

/** A small WebP copy of the cover, cached under covers/; a path to the cached file or the bytes, null when it cannot be made. */
export async function thumb(art: Art, size: number): Promise<Uint8Array | string | null> {
  let k: string | null;
  try { k = key(art); } catch { return null; }
  if (!k) return null;
  const path = join(dir, `${k}-${size}.webp`);
  let p = pending.get(path);
  if (!p) {
    p = make(art, size, path).finally(() => pending.delete(path));
    pending.set(path, p);
  }
  return p;
}
