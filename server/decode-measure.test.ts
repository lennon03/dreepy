import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A throwaway data folder; nothing here plays audio or reaches the network (fetch is always injected).
process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-measure-"));
const { runMeasure } = await import("./decode-measure");
const { openJocSetup } = await import("./openjoc-setup");
const { configureOpenJoc, decoder: jocDecoder, spatialRender } = await import("../shared/openjoc");
const { HRTF_ASSETS } = await import("../shared/openjoc-hrtf");

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const WASM = path("../vendor/openjoc/openjoc.wasm"); // committed
const ASSET = path("../vendor/openjoc/sadie-ii-d1-ku100.ojhrtf"); // not in git
const fixture = (name: string) => path(`../shared/fixtures/openjoc/${name}`);
const tmp = () => mkdtempSync(join(tmpdir(), "sev-openjoc-"));
const offline = () => { const calls: string[] = []; return { calls, fetch: async (u: string): Promise<Response> => { calls.push(u); throw new Error("offline"); } }; };

/** runMeasure with its one JSON line caught. */
async function measure(file: string, setup: () => Promise<any>) {
  const log = spyOn(console, "log").mockImplementation(() => {});
  try {
    const code = await runMeasure(file, false, setup);
    return { code, out: code === 0 ? JSON.parse(log.mock.calls.at(-1)![0] as string) : null };
  } finally { log.mockRestore(); }
}

afterEach(() => { (globalThis as Record<symbol, unknown>)[Symbol.for("dreepy.openjoc")] = undefined; });

describe("E-AC-3 measuring", () => {
  test("a raw stream is measured through OpenJOC in stereo when the head model is not there", async () => {
    const net = offline();
    const r = await measure(fixture("joc.lifecycle.ec3"), openJocSetup({ wasm: WASM, cacheDir: tmp(), fetch: net.fetch }));
    expect(r.code).toBe(0);
    expect(r.out.render).toBe("stereo");
    expect(Number.isFinite(r.out.gain) && Number.isFinite(r.out.lufs)).toBe(true);
    expect(net.calls).toEqual([HRTF_ASSETS.ku100.url]); // it tried, and fell back
  });

  test("stereo can be asked for, and then nothing is fetched", async () => {
    const net = offline();
    const r = await measure(fixture("joc.lifecycle.ec3"), openJocSetup({ wasm: WASM, cacheDir: tmp(), fetch: net.fetch, render: "stereo" }));
    expect(r.out.render).toBe("stereo");
    expect(net.calls).toEqual([]);
  });

  test.skipIf(!existsSync(ASSET))("with the head model in the cache it is measured binaural, about 6 dB off the stereo gain, with no download", async () => {
    const dir = tmp();
    writeFileSync(join(dir, HRTF_ASSETS.ku100.file), readFileSync(ASSET));
    const net = offline();
    const bin = await measure(fixture("joc.lifecycle.ec3"), openJocSetup({ wasm: WASM, cacheDir: dir, fetch: net.fetch }));
    const st = await measure(fixture("joc.lifecycle.ec3"), openJocSetup({ wasm: WASM, cacheDir: dir, fetch: net.fetch, render: "stereo" }));
    expect(bin.out.render).toBe("binaural-ku100");
    expect(net.calls).toEqual([]);
    expect(bin.out.gain).not.toBeCloseTo(st.out.gain, 1);
  });

  test("E-AC-3 in an MP4 goes through decode-mp4 and the @audio/decode-eac3 override, to the same samples as the raw stream", async () => {
    const setup = openJocSetup({ wasm: WASM, cacheDir: tmp(), render: "stereo" });
    const run = async (file: string, via: "raw" | "mp4") => {
      configureOpenJoc(setup);
      const bytes = new Uint8Array(readFileSync(file));
      const codec = via === "raw" ? await jocDecoder() : await (await import("@audio/decode-mp4")).decoder();
      try {
        const parts = [await codec.decode(bytes), await codec.flush?.()].filter((p) => p?.channelData?.length);
        return parts.map((p) => p!.channelData.map((c) => Array.from(c.subarray(0, (p as any).samplesDecoded ?? c.length))));
      } finally { codec.free(); }
    };
    const raw = await run(fixture("joc.ec3"), "raw"), mp4 = await run(fixture("joc.m4a"), "mp4");
    expect(raw.length).toBeGreaterThan(0);
    expect(mp4).toEqual(raw);
    expect(spatialRender()).toBe("stereo");
  });

  test("the override says so when OpenJOC was not set up", async () => {
    const stub = await import("../stubs/openjoc-eac3/index.js");
    await expect(stub.decoder()).rejects.toThrow("not set up");
    await expect(jocDecoder()).rejects.toThrow("not set up");
    configureOpenJoc(openJocSetup({ wasm: WASM, cacheDir: tmp(), render: "stereo" }));
    const d = (await stub.decoder()) as { free(): void };
    d.free();
  });

  test("other formats never read the module or the head model", async () => {
    const n = 48000 * 2, wav = Buffer.alloc(44 + n * 4);
    wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(48000 * 4, 28);
    wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 4, 40);
    for (let i = 0; i < n; i++) { const v = Math.round(Math.sin(i * 0.0575) * 12000); wav.writeInt16LE(v, 44 + i * 4); wav.writeInt16LE(v, 46 + i * 4); }
    const file = join(tmp(), "tone.wav");
    writeFileSync(file, wav);
    let called = false;
    const r = await measure(file, async () => { called = true; throw new Error("must not be called"); });
    expect(r.code).toBe(0);
    expect(called).toBe(false);
    expect(r.out.render).toBeUndefined();
  });
});
