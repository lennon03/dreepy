// The synced folder through the File System Access API: the browser's own on the computer, the shim over Android's storage
// on the phone (web/android/shims/saf.ts), which only reads; what arrives there is written by the server.
import type { DirHandle, FileHandle } from "../web/files";
import { key, kindOf, safePath, stemKey } from "./paths";
import type { SyncFile } from "./plan";

/** What writing needs on top of DirHandle. */
interface WritableDir {
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string, o?: { create: boolean }): Promise<WritableDir>;
  getFileHandle(name: string, o?: { create: boolean }): Promise<WritableFile>;
  removeEntry(name: string): Promise<void>;
}
interface WritableFile {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
}

/** The songs, lyrics and covers of a folder. `bad`: files the other device could not hold under their names. */
export async function listFiles(root: DirHandle): Promise<{ files: SyncFile[]; handles: Map<string, FileHandle>; bad: string[] }> {
  const found: { path: string; handle: FileHandle }[] = [], bad: string[] = [];
  const go = async (dir: DirHandle, at: string) => {
    for await (const h of dir.values()) {
      if (h.name.startsWith(".")) continue; // hidden, and our own temporary files
      const path = at + h.name;
      if (h.kind === "directory") await go(h, path + "/");
      else if (kindOf(path)) (safePath(path) ? found.push({ path, handle: h }) : bad.push(path));
    }
  };
  await go(root, "");
  // a .txt or .lrc is lyrics only beside a song of its name
  const songs = new Set(found.filter((f) => kindOf(f.path) === "song").map((f) => stemKey(f.path)));
  const files: SyncFile[] = [], handles = new Map<string, FileHandle>();
  for (const f of found) {
    if (kindOf(f.path) === "lyrics" && !songs.has(stemKey(f.path))) continue;
    const file = await (f.handle.peek?.() ?? f.handle.getFile());
    files.push({ path: f.path, size: file.size, mtime: file.lastModified });
    handles.set(key(f.path), f.handle);
  }
  return { files, handles, bad };
}

const SAMPLE = 64 * 1024;
/** A fingerprint of the content: the start, the middle and the end, where tags and sound both show a change. Not the whole song. */
export async function fingerprint(handle: FileHandle): Promise<string> {
  const file = await (handle.peek?.() ?? handle.getFile());
  const at = file.size <= 3 * SAMPLE ? [0] : [0, Math.floor((file.size - SAMPLE) / 2), file.size - SAMPLE];
  const take = file.size <= 3 * SAMPLE ? file.size : SAMPLE;
  const all = new Uint8Array(take * at.length);
  for (const [i, from] of at.entries()) all.set(new Uint8Array(await file.slice(from, from + take).arrayBuffer()), i * take);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
  return Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The entry of that name, also when only the case or the accents' form differ. */
async function entry(dir: WritableDir, name: string): Promise<DirHandle | FileHandle | undefined> {
  let close: DirHandle | FileHandle | undefined;
  for await (const h of dir.values()) {
    if (h.name === name) return h;
    if (key(h.name) === key(name)) close = h;
  }
  return close;
}

export async function fileAt(root: DirHandle, path: string): Promise<File> {
  let dir = root as unknown as WritableDir;
  const parts = path.split("/");
  for (const [i, part] of parts.entries()) {
    const h = await entry(dir, part);
    if (!h || (h.kind === "file") !== (i === parts.length - 1)) break;
    if (h.kind === "file") return h.getFile();
    dir = h as unknown as WritableDir;
  }
  throw new Error("the file is not there any more");
}

/**
 * Writes a file the other device sends. createWritable keeps what is written aside and puts it in place only on close(),
 * so a transfer that breaks leaves the old file as it was; a new file is then removed (and were the tab closed, the empty
 * file left is skipped by the next sync). Nothing is replaced unless `replace`.
 */
export async function writeFile(root: DirHandle, path: string, body: ReadableStream<Uint8Array>, size: number, replace: boolean, onBytes: (n: number) => void = () => {}): Promise<void> {
  if (!safePath(path) || !kindOf(path)) throw new Error("this file name is not allowed");
  const parts = path.split("/"), name = parts.pop()!;
  let dir = root as unknown as WritableDir;
  for (const part of parts) {
    const h = await entry(dir, part);
    if (h && h.kind !== "directory") throw new Error("a file is where a folder should be");
    dir = h ? (h as unknown as WritableDir) : await dir.getDirectoryHandle(part, { create: true });
  }
  const old = await entry(dir, name);
  if (old && (old.kind !== "file" || (!replace && (await old.getFile()).size > 0))) throw new Error("a file with this name is there already");
  const target = old ? (old as unknown as WritableFile) : await dir.getFileHandle(name, { create: true });
  let done = false, out: Awaited<ReturnType<WritableFile["createWritable"]>> | undefined;
  const reader = body.getReader();
  try {
    out = await target.createWritable();
    let got = 0;
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      got += value.length;
      if (got > size) break;
      await out.write(value);
      onBytes(value.length);
    }
    if (got !== size) throw new Error("the file did not arrive whole");
    await out.close();
    done = true;
  } finally {
    if (!done) {
      void reader.cancel().catch(() => {});
      await out?.abort().catch(() => {});
      if (!old) await dir.removeEntry(name).catch(() => {});
    }
  }
}
