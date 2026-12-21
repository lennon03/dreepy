import { expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { zip } from "./zip";

test("the zip holds each file under its name, and the directory points at it", () => {
  const files = [{ name: "a/one.txt", bytes: new TextEncoder().encode("hello ".repeat(50)) }, { name: "a/ü.bin", bytes: new Uint8Array([1, 2, 3]) }];
  const z = Buffer.from(zip(files)), end = z.length - 22;
  expect(z.readUInt32LE(end)).toBe(0x06054b50);
  let at = z.readUInt32LE(end + 16);
  for (const f of files) {
    const n = z.readUInt16LE(at + 28), local = z.readUInt32LE(at + 42), len = z.readUInt32LE(at + 20);
    expect(z.subarray(at + 46, at + 46 + n).toString("utf8")).toBe(f.name);
    const from = local + 30 + z.readUInt16LE(local + 26);
    expect(new Uint8Array(inflateRawSync(z.subarray(from, from + len)))).toEqual(f.bytes);
    at += 46 + n;
  }
  expect(at).toBe(end);
});
