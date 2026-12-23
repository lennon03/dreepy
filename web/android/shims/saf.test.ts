import { afterAll, afterEach, expect, test } from "bun:test";
import { safFolders, type Entry, type FoldersNative } from "./saf";

// a fake of FoldersPlugin.java: a tree of names and bytes, served like Capacitor's local server does
const data = new Uint8Array(700_000).map((_, i) => i % 251);
const files: Record<string, Uint8Array> = { "u:a.mp3": data, "u:sub/b.lrc": new TextEncoder().encode("[00:01.00]hi") };
const entry = (id: string, dir: boolean): Entry => ({ id, uri: `u:${id}`, name: id.slice(id.lastIndexOf("/") + 1), dir, size: files[`u:${id}`]?.length ?? 0, mtime: 5, mime: dir ? "vnd.android.document/directory" : "audio/mpeg" });
const released: string[] = [], requests: string[] = [];
let granted = true, cancel = false, ignoreRange = false;
const native: FoldersNative = {
  pick: async () => (cancel ? {} : { tree: "t", id: "", name: "Music" }),
  list: async ({ id }) => ({ entries: id === "" ? [entry("a.mp3", false), entry("sub", true)] : [entry("sub/b.lrc", false)] }),
  check: async () => ({ granted }),
  release: async ({ tree }) => { released.push(tree); },
};
const real = globalThis.fetch;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const bytes = files[url];
  if (!bytes) return new Response(null, { status: 404 });
  const range = new Headers(init?.headers).get("Range");
  requests.push(range ?? "all");
  const m = range && !ignoreRange ? /bytes=(\d+)-(\d+)/.exec(range) : null;
  return m ? new Response(bytes.slice(+m[1]!, +m[2]! + 1), { status: 206 }) : new Response(bytes.slice(), { status: range ? 206 : 200 });
}) as typeof fetch;
afterEach(() => { requests.length = 0; granted = true; cancel = ignoreRange = false; });
afterAll(() => { globalThis.fetch = real; });

const saf = safFolders(native, (uri) => uri);
const list = async (dir: { values(): AsyncIterable<{ name: string; kind: string }> }) => { const out: string[] = []; for await (const h of dir.values()) out.push(`${h.kind} ${h.name}`); return out; };

test("picks a folder, lists it and reads a file", async () => {
  const root = await saf.pick();
  expect(root.name).toBe("Music");
  expect(await list(root)).toEqual(["file a.mp3", "directory sub"]);
  const file = await (await root.getFileHandle("a.mp3")).getFile();
  expect([file.name, file.size, file.lastModified, file.type]).toEqual(["a.mp3", data.length, 5, "audio/mpeg"]);
  expect(await (await (await (await root.getDirectoryHandle("sub")).getFileHandle("b.lrc")).getFile()).text()).toBe("[00:01.00]hi");
  await expect(root.getFileHandle("sub")).rejects.toThrow("not found");
});

test("cancelling is an AbortError, as the browser's picker", async () => {
  cancel = true;
  await expect(saf.pick()).rejects.toMatchObject({ name: "AbortError" });
});

test("handles survive structured clone once revived", async () => {
  const root = await saf.pick(), song = await root.getFileHandle("a.mp3");
  const again = saf.revive(structuredClone(root)), stored = saf.revive(structuredClone(song));
  expect(await list(again)).toEqual(["file a.mp3", "directory sub"]);
  expect((await stored.getFile()).size).toBe(data.length);
  expect(await again.isSameEntry(root)).toBe(true);
  expect(await again.isSameEntry(await root.getDirectoryHandle("sub"))).toBe(false);
});

test("peek gives size and date without reading, and reads only the blocks asked for", async () => {
  const peek = await (await (await saf.pick()).getFileHandle("a.mp3")).peek!();
  expect([peek.size, peek.lastModified]).toEqual([data.length, 5]);
  expect(requests).toEqual([]);
  const at = async (from: number, to: number) => new Uint8Array(await peek.slice(from, to).arrayBuffer());
  expect(await at(0, 10)).toEqual(data.slice(0, 10));
  expect(await at(5, 20)).toEqual(data.slice(5, 20));
  expect(requests).toEqual(["bytes=0-262143"]);
  expect(await at(262_000, 530_000)).toEqual(data.slice(262_000, 530_000));
  expect(await at(699_990, 800_000)).toEqual(data.slice(699_990));
});

test("a server that ignores the range still gives the right bytes", async () => {
  ignoreRange = true;
  const peek = await (await (await saf.pick()).getFileHandle("a.mp3")).peek!();
  expect(new Uint8Array(await peek.slice(300_000, 300_010).arrayBuffer())).toEqual(data.slice(300_000, 300_010));
});

test("permission is what the phone says, and removing a folder gives it up", async () => {
  const root = await saf.pick();
  expect(await root.queryPermission!({ mode: "read" })).toBe("granted");
  granted = false;
  expect(await root.requestPermission!({ mode: "read" })).toBe("denied");
  saf.release(root);
  expect(released).toEqual(["t"]);
});
