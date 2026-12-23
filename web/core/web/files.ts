// Picking music like a website: a folder (File System Access API where there is one, else <input webkitdirectory>)
// or single files. Nothing is uploaded; the files stay on the device.
import { AUDIO_EXTENSIONS, COVER_EXTS, COVER_NAMES } from "../../../shared/tags";

// The File System Access API is not in TypeScript's DOM types yet: only what is used here.
export interface DirHandle {
  kind: "directory"; name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  queryPermission?(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" }): Promise<PermissionState>;
  getDirectoryHandle(name: string): Promise<DirHandle>;
  getFileHandle(name: string): Promise<FileHandle>;
  isSameEntry(other: DirHandle): Promise<boolean>;
}
export interface FileHandle {
  kind: "file"; name: string;
  getFile(): Promise<File>;
  /** A host's cheaper stand-in for scanning: size, date and the parts read for tags, without the whole file. */
  peek?(): Promise<File>;
}
type DirPicker = (o?: { id?: string; mode?: "read" }) => Promise<DirHandle>;

/** A file found in a picked folder: its path inside the folder, and a way to read it. */
export interface Found { path: string; file?: File; handle?: FileHandle }

export const ext = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const isAudio = (name: string) => AUDIO_EXTENSIONS.has(ext(name));

/** The browser can hand out a folder it remembers (Chromium). Elsewhere a picked folder is forgotten on reload. */
export const canKeepFolders = typeof window !== "undefined" && "showDirectoryPicker" in window;

const aborted = (e: unknown) => (e as Error)?.name === "AbortError";

/** Opens the folder dialog. null if cancelled. */
export async function pickDirectory(): Promise<{ name: string; handle?: DirHandle; files?: Found[]; lyrics?: Found[]; covers: Map<string, Found> } | null> {
  if (canKeepFolders) {
    let handle: DirHandle;
    try { handle = await (window as unknown as { showDirectoryPicker: DirPicker }).showDirectoryPicker({ id: "music", mode: "read" }); }
    catch (e) { if (aborted(e)) return null; throw e; }
    return { name: handle.name, handle, covers: new Map() };
  }
  const files = await pickInput(true);
  if (!files?.length) return null;
  const name = files[0]!.webkitRelativePath.split("/")[0] || "Music";
  const all = files.map((f) => ({ path: f.webkitRelativePath.split("/").slice(1).join("/") || f.name, file: f }));
  return { name, files: all.filter((f) => isAudio(f.path)), lyrics: all.filter((f) => /\.(lrc|txt)$/i.test(f.path)), covers: coversOf(all) };
}

/** Opens the file dialog for single songs. null if cancelled. */
export async function pickSongs(): Promise<Found[] | null> {
  const files = await pickInput(false);
  return files ? files.filter((f) => isAudio(f.name)).map((f) => ({ path: f.name, file: f })) : null;
}

function pickInput(folder: boolean): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (folder) input.webkitdirectory = true;
    else input.accept = [...AUDIO_EXTENSIONS].map((e) => "." + e).join(",") + ",audio/*";
    input.onchange = () => resolve(input.files ? [...input.files] : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Read access to a remembered folder; asks (needs a click) when the browser wants to. */
export async function allowed(handle: DirHandle, ask: boolean): Promise<boolean> {
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission({ mode: "read" })) === "granted") return true;
  return ask && !!handle.requestPermission && (await handle.requestPermission({ mode: "read" })) === "granted";
}

/** Runs at most `n` of the jobs it is given at a time. */
export function limit(n: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    while (running >= n) await new Promise<void>((r) => waiting.push(r));
    running++;
    try { return await job(); } finally { running--; waiting.shift()?.(); }
  };
}

/** Every song under a remembered folder, and the cover pictures by folder path. */
export async function walk(root: DirHandle): Promise<{ files: Found[]; covers: Map<string, Found> }> {
  const slot = limit(4); // folders are listed side by side: a phone's storage answers slowly, one question at a time
  const go = async (dir: DirHandle, at: string): Promise<Found[]> => {
    const entries = await slot(async () => { const out: (DirHandle | FileHandle)[] = []; for await (const h of dir.values()) out.push(h); return out; });
    const parts = await Promise.all(entries.map(async (h) => {
      const path = at ? `${at}/${h.name}` : h.name;
      return h.kind === "directory" ? go(h, path) : [{ path, handle: h }];
    }));
    return parts.flat(); // in the order of the listings, whichever answered first
  };
  const all = await go(root, "");
  return { files: all.filter((f) => isAudio(f.handle!.name)), covers: coversOf(all) };
}

/** The best cover picture of each folder (cover.jpg first). */
function coversOf(all: Found[]): Map<string, Found> {
  const out = new Map<string, Found>();
  const rank = (p: string) => {
    const name = p.slice(p.lastIndexOf("/") + 1).toLowerCase();
    const dot = name.lastIndexOf(".");
    const n = COVER_NAMES.indexOf(name.slice(0, dot)), e = COVER_EXTS.indexOf(name.slice(dot + 1));
    return n < 0 || e < 0 ? -1 : n * COVER_EXTS.length + e;
  };
  const best = new Map<string, number>();
  for (const f of all) {
    const r = rank(f.path);
    if (r < 0) continue;
    const d = dirOf(f.path);
    if (r < (best.get(d) ?? Infinity)) { best.set(d, r); out.set(d, f); }
  }
  return out;
}

export { dirOf };
export const read = (f: Found): Promise<File> => (f.file ? Promise.resolve(f.file) : f.handle!.getFile());
