import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { loadOpenJoc, type OpenJoc } from "../openjoc";
import { DecoderPool, parseRange, spatialWav, wavSize } from "./stream";
import { bytesOf, reference } from "./test-util";
import { auTable, type Reader, type Units } from "./units";

const WASM = process.env.OPENJOC_WASM ?? new URL("../../vendor/openjoc/openjoc-embedded.wasm", import.meta.url).pathname;
const have = existsSync(WASM);
const SHIPPED = new URL("../../vendor/openjoc/openjoc.wasm", import.meta.url).pathname;
const fx = (n: string) => new Uint8Array(readFileSync(new URL(`../fixtures/openjoc/${n}`, import.meta.url)));
const reader = (b: Uint8Array): Reader => async (o, n) => b.slice(Math.min(o, b.length), Math.min(o + n, b.length));

describe("auTable", () => {
  test("a plain m4a (moov at the end), a fragmented mp4 and a raw stream give the same AUs", async () => {
    const raw = fx("joc.ec3");
    const [a, b, c] = await Promise.all(["joc.m4a", "joc.frag.mp4", "joc.ec3"].map((n) => auTable(reader(fx(n)))));
    for (const u of [a!, b!, c!]) {
      expect(u).toMatchObject({ count: 8, sampleRate: 48000, totalSamples: 8 * 1536 });
      expect(Array.from(u.sizes)).toEqual(Array(8).fill(4096));
    }
    expect(Array.from(c!.offsets)).toEqual(Array.from({ length: 8 }, (_, i) => i * 4096));
    // the samples inside the containers are the raw stream's AUs, byte for byte
    for (const [u, n] of [[a!, "joc.m4a"], [b!, "joc.frag.mp4"]] as const) {
      const f = fx(n);
      for (let i = 0; i < 8; i++) expect(f.subarray(u.offsets[i], u.offsets[i]! + u.sizes[i]!)).toEqual(raw.subarray(i * 4096, (i + 1) * 4096));
    }
    expect((await auTable(reader(fx("joc.lifecycle.ec3")))).count).toBe(128);
  });

  test("it reads little: no read is longer than the window", async () => {
    const f = fx("joc.m4a");
    const reads: number[] = [];
    await auTable(async (o, n) => { reads.push(n); return f.slice(o, o + n); });
    expect(reads.length).toBeLessThanOrEqual(3);
    expect(Math.max(...reads)).toBeLessThanOrEqual(256 * 1024);
  });

  test("it refuses what is not E-AC-3", async () => {
    await expect(auTable(reader(new Uint8Array(100)))).rejects.toThrow();
    await expect(auTable(reader(new Uint8Array(0)))).rejects.toThrow();
    const junk = fx("joc.ec3").slice(0, 5000); junk[4096] = 0;
    await expect(auTable(reader(junk))).rejects.toThrow(/sync/);
  });
});

describe("parseRange", () => {
  test("the forms a player sends", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=10-20", 100)).toEqual({ start: 10, end: 20 });
    expect(parseRange("bytes=10-500", 100)).toEqual({ start: 10, end: 99 });
    expect(parseRange("bytes=-30", 100)).toEqual({ start: 70, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("bytes=20-10", 100)).toBe("invalid");
    expect(parseRange("nonsense", 100)).toBeNull();
  });
});

// ---------- the stream against a continuous decode ----------
const renders: [string, Parameters<OpenJoc["create"]>[0]][] = [["stereo", { renderer: "stereo" }], ["binaural", { renderer: "binaural", hrtf: "ku100" }]];
for (const [name, opts] of renders) {
  // binaural uses the head model built into the embedded module; skipped without it
  (have ? describe : describe.skip)(`spatialWav (${name})`, () => {
    let joc: OpenJoc, file: Uint8Array, u: Units, ref: Uint8Array, made = 0;
    const pool = new DecoderPool(() => { made++; return joc.create(opts); }, 2);
    const wav = (start?: number, end?: number) => spatialWav({ units: u, read: reader(file), pool, start, end });

    test("setup", async () => {
      joc = await loadOpenJoc(readFileSync(WASM));
      file = fx("joc.lifecycle.ec3");
      u = await auTable(reader(file));
      ref = reference(joc, opts, u, file);
      expect(ref.length).toBe(wavSize(u));
      expect(ref.slice(44).some((x) => x)).toBe(true);
    });

    test("the whole file is 200 with the full size in its header, and equals the continuous decode", async () => {
      const r = wav();
      expect(r.status).toBe(200);
      expect(r.headers).toMatchObject({ "content-type": "audio/wav", "content-length": String(ref.length), "accept-ranges": "bytes" });
      expect(await bytesOf(r)).toEqual(ref);
    });

    // inside the header, at a sample's middle, 4096-multiples and odd offsets (like Chromium's), the last bytes
    const total = () => ref.length;
    const cases: [string, () => [number, number]][] = [
      ["inside the header", () => [10, 100]],
      ["header only", () => [0, 43]],
      ["the first data byte", () => [44, 44]],
      ["unaligned inside a sample", () => [44 + 8 * 1000 + 3, 44 + 8 * 1000 + 14]],
      ["a 4096 multiple", () => [4096 * 37, 4096 * 37 + 60000]],
      ["an odd offset", () => [4096 * 61 + 5, 4096 * 61 + 5 + 100000]],
      ["across a AU border", () => [44 + 1536 * 8 * 40 - 7, 44 + 1536 * 8 * 40 + 9]],
      ["the last 100 bytes", () => [total() - 100, total() - 1]],
      ["the last byte", () => [total() - 1, total() - 1]],
    ];
    for (const [what, at] of cases) {
      test(`range: ${what}`, async () => {
        const [s, e] = at();
        const r = wav(s, e);
        expect(r.status).toBe(206);
        expect(r.headers["content-range"]).toBe(`bytes ${s}-${e}/${ref.length}`);
        expect(r.headers["content-length"]).toBe(String(e - s + 1));
        expect(await bytesOf(r)).toEqual(ref.subarray(s, e + 1));
      });
    }
    test("an open-ended range from the middle runs to the end", async () => {
      const s = 4096 * 150 + 1;
      expect(await bytesOf(wav(s, undefined))).toEqual(ref.subarray(s));
    });

    test("a cancelled stream gives its decoder back, to be reused", async () => {
      const before = made;
      pool.free();
      const r = wav(4096 * 20);
      const reader_ = r.body!.getReader();
      await reader_.read();
      expect(pool.size).toBe(0);
      await reader_.cancel();
      expect(pool.size).toBe(1);
      const again = wav(0, 100000);
      expect((await bytesOf(again)).length).toBe(100001);
      expect(made).toBe(before + 1); // the second request used the pooled one
      expect(pool.size).toBe(1);
    });

    test("two overlapping requests use two decoders; a failing read frees its decoder", async () => {
      pool.free();
      const a = wav(4096 * 5, 4096 * 5 + 30000), b = wav(4096 * 90, 4096 * 90 + 30000);
      const [x, y] = await Promise.all([bytesOf(a), bytesOf(b)]);
      expect(x).toEqual(ref.subarray(4096 * 5, 4096 * 5 + 30001));
      expect(y).toEqual(ref.subarray(4096 * 90, 4096 * 90 + 30001));
      expect(pool.size).toBe(2);
      pool.free();
      const bad = spatialWav({ units: u, pool, read: async () => { throw new Error("disk gone"); }, start: 4096 * 5 });
      await expect(bytesOf(bad)).rejects.toThrow("disk gone");
      expect(pool.size).toBe(0);
    });
  });
}

test.skipIf(!existsSync(SHIPPED))("objects limited to some speakers: exactly their part of those speakers, and silence on the others", async () => {
  const file = fx("joc.lifecycle.ec3"), units = await auTable(reader(file)), d = (await loadOpenJoc(readFileSync(SHIPPED))).create({ renderer: "speaker", layout: "7.1.4" });
  const run = (objects: number | null, speakers: number | null) => {
    d.reset();
    d.limit(objects, speakers);
    return Array.from({ length: 40 }, (_, a) => d.decodePacket(file.subarray(units.offsets[a]!, units.offsets[a]! + units.sizes[a]!), a * 1536, a === 0).channelData.map((c) => c.slice()));
  };
  const objects = run(0xffff, null), some = run(0xffff, 0b1001);
  let sound = 0;
  some.forEach((au, a) => au.forEach((c, i) => { const want = 0b1001 & (1 << i) ? objects[a]![i]! : new Float32Array(c.length); expect(c).toEqual(want); for (const v of want) sound = Math.max(sound, Math.abs(v)); }));
  expect(some.length).toBe(40);
  expect(sound).toBeGreaterThan(0);
  d.free();
});

test("a HEAD-style request has headers and no body", () => {
  const u: Units = { offsets: new Float64Array(0), sizes: new Uint32Array(0), count: 4, sampleRate: 48000, totalSamples: 4 * 1536 };
  const r = spatialWav({ units: u, read: async () => new Uint8Array(0), pool: new DecoderPool(() => { throw new Error("no"); }), head: true, start: 100, end: 199 });
  expect(r).toMatchObject({ status: 206, body: null });
  expect(r.headers["content-range"]).toBe(`bytes 100-199/${44 + 4 * 1536 * 8}`);
});
