import { expect, test } from "bun:test";
import { walk, type DirHandle } from "./files";

test("folders are listed side by side, a few at a time, and the songs keep the listings' order", async () => {
  let open = 0, most = 0;
  const dir = (name: string, children: unknown[], wait: number): DirHandle => ({
    kind: "directory", name,
    async *values() { most = Math.max(most, ++open); await Bun.sleep(wait); open--; yield* children as DirHandle[]; },
  }) as unknown as DirHandle;
  const song = (name: string) => ({ kind: "file", name });
  const root = dir("", [...Array.from({ length: 8 }, (_, i) => dir(`d${i}`, [song("x.mp3"), song("cover.jpg")], 8 - i)), song("z.mp3")], 1);
  const got = await walk(root);
  expect(got.files.map((f) => f.path)).toEqual([...Array.from({ length: 8 }, (_, i) => `d${i}/x.mp3`), "z.mp3"]);
  expect(got.covers.size).toBe(8);
  expect(most).toBe(4);
});
