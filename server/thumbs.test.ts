import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-thumbs-"));
const { thumb } = await import("./thumbs");

test("thumb is a small WebP and the second call uses the cache file", async () => {
  const bmp = new Uint8Array(54 + 3000 * 1000).fill(128); // 1000x1000 24-bit BMP
  const v = new DataView(bmp.buffer);
  bmp.set([0x42, 0x4d]); v.setUint32(2, bmp.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, 1000, true); v.setInt32(22, 1000, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true);
  v.setUint32(30, 0, true); v.setUint32(34, 3000 * 1000, true);
  const src = bmp;
  const art = { bytes: src, file: null, type: "image/png" };
  const first = await thumb(art, 96);
  expect(first).toBeInstanceOf(Uint8Array);
  const meta = await new Bun.Image(first as Uint8Array).metadata();
  expect(meta.format).toBe("webp");
  expect(meta.width).toBeLessThanOrEqual(96);
  const second = await thumb(art, 96);
  expect(typeof second).toBe("string");
  expect(await thumb({ bytes: new Uint8Array([1, 2, 3]), file: null, type: "image/png" }, 96)).toBeNull();
});
