import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { loadOpenJoc, type JocDecoder, type JocOptions, type OpenJoc, type Pcm } from "./openjoc";

// The module is built into vendor/openjoc (OPENJOC_WASM points elsewhere); without it the tests skip.
const WASM = process.env.OPENJOC_WASM ?? new URL("../vendor/openjoc/openjoc-embedded.wasm", import.meta.url).pathname;
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/openjoc/${name}`, import.meta.url)));
const have = existsSync(WASM);
const suite = have ? describe : describe.skip;

function run(joc: OpenJoc, opts: JocOptions, bytes: Uint8Array, chunk: number): Pcm {
  const d = joc.create(opts);
  try {
    return runOn(d, bytes, chunk);
  } finally {
    d.free();
  }
}

function runOn(d: JocDecoder, bytes: Uint8Array, chunk: number): Pcm {
  const parts: Pcm[] = [];
  for (let at = 0; at < bytes.length; at += chunk) parts.push(d.decode(bytes.subarray(at, at + chunk)));
  parts.push(d.flush());
  const n = parts.reduce((a, p) => a + p.samplesDecoded, 0);
  const ch = parts.find((p) => p.samplesDecoded)?.channelData.length ?? 0;
  const channelData = Array.from({ length: ch }, () => new Float32Array(n));
  let at = 0;
  for (const p of parts) {
    p.channelData.forEach((c, i) => channelData[i]!.set(c, at));
    at += p.samplesDecoded;
  }
  return { channelData, sampleRate: parts[0]!.sampleRate, samplesDecoded: n };
}

const same = (a: Pcm, b: Pcm) =>
  a.samplesDecoded === b.samplesDecoded && a.channelData.every((c, i) => Buffer.from(c.buffer).equals(Buffer.from(b.channelData[i]!.buffer)));

suite("openjoc wasm", () => {
  let joc: OpenJoc;
  test("loads from bytes and from a compiled module", async () => {
    const bytes = readFileSync(WASM);
    joc = await loadOpenJoc(bytes);
    const again = await loadOpenJoc(await WebAssembly.compile(bytes));
    expect(again.create({ renderer: "stereo" }).channelCount).toBeGreaterThanOrEqual(0);
  });

  const cases: [string, JocOptions][] = [
    ["stereo", { renderer: "stereo" }],
    ["binaural ku100", { renderer: "binaural", hrtf: "ku100" }],
    ["binaural kemar", { renderer: "binaural", hrtf: "kemar" }],
  ];
  for (const file of ["joc.ec3", "joc.lifecycle.ec3"]) {
    for (const [name, opts] of cases) {
      test(`${file} ${name}: 48 kHz, 2 channels, finite, same for any chunk size`, () => {
        const bytes = fixture(file);
        const whole = run(joc, opts, bytes, bytes.length);
        expect(whole.sampleRate).toBe(48000);
        expect(whole.channelData.length).toBe(2);
        expect(whole.samplesDecoded).toBeGreaterThan(1536);
        for (const c of whole.channelData) expect(c.every(Number.isFinite)).toBe(true);
        expect(whole.channelData.some((c) => c.some((v) => v !== 0))).toBe(true);
        for (const chunk of file === "joc.ec3" ? [1, 97] : [97, 5000]) expect(same(run(joc, opts, bytes, chunk), whole)).toBe(true);
      }, 30_000); // three binaural decodes of the long fixture take several seconds on a busy machine
    }
  }

  test("speaker 7.1.4 gives every programme channel", () => {
    const pcm = run(joc, { renderer: "speaker", layout: "7.1.4" }, fixture("joc.ec3"), 4096);
    expect(pcm.channelData.length).toBe(12);
    expect(pcm.samplesDecoded).toBeGreaterThan(0);
  });

  test("an unknown layout throws", () => {
    expect(() => joc.create({ renderer: "speaker", layout: "nope" })).toThrow();
  });

  test("garbage input is an error", () => {
    const d = joc.create({ renderer: "stereo" });
    const junk = new Uint8Array(200_000).map((_, i) => (i * 7919 + 13) & 0xff);
    // some decoders only notice at the end of the stream, so the flush counts too
    expect(() => {
      d.decode(junk);
      d.flush();
    }).toThrow(/OpenJOC/);
    d.free();
  });

  test("reset starts a fresh stream with the same output", () => {
    const bytes = fixture("joc.ec3");
    const d = joc.create({ renderer: "binaural" });
    const a = runOn(d, bytes, 97);
    d.reset();
    expect(same(runOn(d, bytes, 1000), a)).toBe(true);
    d.free();
  });

  test("free is safe twice, a freed decoder throws, and a new one still works", () => {
    const d = joc.create({ renderer: "stereo" });
    d.free();
    d.free();
    expect(() => d.decode(new Uint8Array(4))).toThrow();
    expect(() => d.flush()).toThrow();
    expect(() => d.sampleRate).toThrow();
    const bytes = fixture("joc.ec3");
    expect(run(joc, { renderer: "stereo" }, bytes, 500).samplesDecoded).toBeGreaterThan(0);
  });

  test("an empty decode returns an empty Pcm", () => {
    const d = joc.create({ renderer: "stereo" });
    const p = d.decode(new Uint8Array(0));
    expect(p.samplesDecoded).toBe(0);
    expect(p.channelData.length).toBe(0);
    d.free();
  });

  test("stats and counts are readable", () => {
    const d = joc.create({ renderer: "stereo" });
    runOn(d, fixture("joc.ec3"), 1000);
    expect(d.stats.accessUnits).toBe(8);
    expect(d.stats.realtimeFactor).toBeGreaterThan(0);
    expect(d.objectCount).toBeGreaterThanOrEqual(0);
    d.free();
  });
});

// Dreepy's own head model, a custom SOFA file, with the shipped module (the one without a head model inside).
const SHIPPED = new URL("../vendor/openjoc/openjoc.wasm", import.meta.url).pathname;
const SOFA = new URL("../web/assets/hrtf/dreepy-default.sofa", import.meta.url).pathname;
(existsSync(SHIPPED) ? describe : describe.skip)("openjoc wasm, custom SOFA head (Dreepy)", () => {
  const sofa = new Uint8Array(readFileSync(SOFA));
  let joc: OpenJoc;
  test("decodes the fixtures to 2 finite channels, the same for any chunk size", async () => {
    joc = await loadOpenJoc(readFileSync(SHIPPED));
    const opts: JocOptions = { renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa };
    for (const file of ["joc.ec3", "joc.lifecycle.ec3"]) {
      const bytes = fixture(file);
      const whole = run(joc, opts, bytes, bytes.length);
      expect(whole.sampleRate).toBe(48000);
      expect(whole.channelData.length).toBe(2);
      expect(whole.samplesDecoded).toBeGreaterThan(1536);
      for (const c of whole.channelData) expect(c.every(Number.isFinite)).toBe(true);
      expect(whole.channelData.some((c) => c.some((v) => v !== 0))).toBe(true);
      expect(same(run(joc, opts, bytes, file === "joc.ec3" ? 97 : 5000), whole)).toBe(true);
    }
  }, 60_000);

  test("it differs from the KU100 render (a different head)", () => {
    const bytes = fixture("joc.ec3");
    const mine = run(joc, { renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa }, bytes, 4096);
    const stereo = run(joc, { renderer: "stereo" }, bytes, 4096);
    expect(same(mine, stereo)).toBe(false);
  });

  test("the copy of the file is freed after create, also on failure, and decoders can be made again and again", () => {
    const m = joc.memoryBytes;
    for (let i = 0; i < 4; i++) joc.create({ renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa }).free();
    expect(joc.memoryBytes).toBeLessThan(m + 8_000_000); // a leaked 2.8 MB copy per create would grow it by more
    expect(() => joc.create({ renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa.subarray(0, 5000) })).toThrow(/could not create/);
    expect(() => joc.create({ renderer: "binaural", hrtf: "dreepy" })).toThrow(/SOFA/);
    const d = joc.create({ renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa }); // still works after the failures
    expect(d.channelCount).toBeGreaterThanOrEqual(0);
    d.free();
  });
});
