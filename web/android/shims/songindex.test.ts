import { expect, test } from "bun:test";
import { songIndex, type Row } from "./songindex";

const found = (path: string, size = 100, mtime = 5_400) => ({ path, handle: { size, mtime } as never });
const row = (path: string, more: Partial<Row> = {}): Row => ({ path, size: 100, mtime: 5, title: path, ...more });
const ask = async (rows: Row[], files: ReturnType<typeof found>[]) => (await songIndex({ songs: async () => ({ songs: rows }) })({ tree: "t", id: "primary:Music" } as never, files, false)).tags;

test("a row is taken for the file of its path and size, whatever case a card spells it in and whatever its date says", async () => {
  const got = await ask(
    [row("a.mp3"), row("b.mp3", { size: 101 }), row("c.mp3", { mtime: 500 }), row("sub/d.mp3"), row("E.mp3")],
    [found("a.mp3"), found("b.mp3"), found("c.mp3"), found("d.mp3"), found("e.mp3"), found("f.mp3")],
  );
  expect([...got.keys()]).toEqual(["a.mp3", "c.mp3", "e.mp3"]); // not: another size, another folder, no row
});

test("the index's fields become the library's", async () => {
  const got = await ask([row("a.mp3", { title: "T", artist: "<unknown>", album: "Al", track: 2007, year: 0, duration: 1500 })], [found("a.mp3")]);
  expect(got.get("a.mp3")).toEqual({ title: "T", artist: undefined, albumArtist: undefined, album: "Al", year: undefined, trackNo: 7, discNo: 2, durationSec: 1.5 });
});
