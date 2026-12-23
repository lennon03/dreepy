// Folders over Android's Storage Access Framework (FoldersPlugin.java), shaped like the File System Access API that
// web/core/web/files.ts reads. Handles hold plain data only, so IndexedDB can store them (revive() gives back the methods).
// Files are read from Capacitor's local address of their content:// URI, never passed over the bridge.
import type { DirHandle, FileHandle } from "../../core/web/files";

export interface Entry { id: string; uri: string; name: string; dir: boolean; size: number; mtime: number; mime: string }
export interface FoldersNative {
  /** Empty: cancelled. */
  pick(): Promise<{ tree?: string; id?: string; name?: string }>;
  list(o: { tree: string; id: string }): Promise<{ entries: Entry[] }>;
  check(o: { tree: string }): Promise<{ granted: boolean }>;
  release(o: { tree: string }): Promise<void>;
}

/** Reading tags takes many small reads; each block is one request. */
const BLOCK = 256 * 1024, KEPT = 4;

export function safFolders(native: FoldersNative, src: (uri: string) => string) {
  class SafFile implements FileHandle {
    readonly kind = "file";
    readonly saf = true;
    readonly uri: string; readonly name: string; readonly size: number; readonly mtime: number; readonly mime: string;
    constructor(e: Entry) { this.uri = e.uri; this.name = e.name; this.size = e.size; this.mtime = e.mtime; this.mime = e.mime === "application/octet-stream" ? "" : e.mime; }

    private async get(range?: string): Promise<Response> {
      const res = await fetch(src(this.uri), range ? { headers: { Range: range } } : undefined);
      if (!res.ok) throw new Error(`could not read ${this.name}`);
      return res;
    }
    /** The whole file, in memory (or wherever the WebView keeps its blobs). */
    async getFile(): Promise<File> {
      return new File([await (await this.get()).blob()], this.name, { type: this.mime, lastModified: this.mtime });
    }
    /** What a scan needs, without reading the file: size and date from the listing, bytes fetched as tags are read. Not a real Blob. */
    async peek(): Promise<File> {
      if (this.size <= 0) return this.getFile(); // a provider that does not say
      const blocks = new Map<number, Promise<Uint8Array>>();
      const fetched = async (from: number, to: number) => {
        const got = new Uint8Array(await (await this.get(`bytes=${from}-${to - 1}`)).arrayBuffer());
        const part = got.length === this.size ? got.subarray(from, to) : got.subarray(0, to - from); // the first: the Range was ignored
        if (part.length !== to - from) throw new Error(`could not read ${this.name}`);
        return part;
      };
      const block = (i: number) => {
        let b = blocks.get(i);
        if (!b) {
          blocks.set(i, (b = fetched(i * BLOCK, Math.min(this.size, (i + 1) * BLOCK))));
          if (blocks.size > KEPT) blocks.delete(blocks.keys().next().value!);
        }
        return b;
      };
      const slice = (from = 0, to = this.size) => {
        const a = Math.min(from, this.size), z = Math.max(a, Math.min(to, this.size));
        return {
          size: z - a,
          arrayBuffer: async () => {
            const out = new Uint8Array(z - a);
            for (let i = Math.floor(a / BLOCK); i * BLOCK < z; i++) out.set((await block(i)).subarray(Math.max(0, a - i * BLOCK), z - i * BLOCK), Math.max(0, i * BLOCK - a));
            return out.buffer;
          },
        };
      };
      return { name: this.name, size: this.size, type: this.mime, lastModified: this.mtime, slice, arrayBuffer: async () => (await this.getFile()).arrayBuffer() } as unknown as File;
    }
  }

  class SafDir implements DirHandle {
    readonly kind = "directory";
    readonly saf = true;
    constructor(readonly name: string, readonly tree: string, readonly id: string) {}

    async *values(): AsyncGenerator<SafDir | SafFile> {
      const { entries } = await native.list({ tree: this.tree, id: this.id });
      for (const e of entries) yield e.dir ? new SafDir(e.name, this.tree, e.id) : new SafFile(e);
    }
    private async child<H extends SafDir | SafFile>(name: string, kind: H["kind"]): Promise<H> {
      for await (const h of this.values()) if (h.name === name && h.kind === kind) return h as H;
      throw new DOMException(`${name} not found`, "NotFoundError");
    }
    getDirectoryHandle(name: string) { return this.child<SafDir>(name, "directory"); }
    getFileHandle(name: string) { return this.child<SafFile>(name, "file"); }
    async isSameEntry(other: DirHandle) { const o = other as SafDir; return o.tree === this.tree && o.id === this.id; }
    async queryPermission(): Promise<PermissionState> { return (await native.check({ tree: this.tree })).granted ? "granted" : "denied"; }
    /** Android cannot ask again: only picking the folder again gives it back. */
    requestPermission() { return this.queryPermission(); }
  }

  return {
    async pick(): Promise<DirHandle> {
      const r = await native.pick();
      if (!r.tree) throw new DOMException("cancelled", "AbortError");
      return new SafDir(r.name!, r.tree, r.id!);
    },
    /** A handle as IndexedDB gives it back: its data without its methods. */
    revive<H extends DirHandle | FileHandle>(h: H): H {
      return (h as { saf?: boolean }).saf ? Object.assign(Object.create(h.kind === "file" ? SafFile.prototype : SafDir.prototype), h) : h;
    },
    release(h: DirHandle): void { void native.release({ tree: (h as SafDir).tree }).catch(() => {}); },
  };
}
