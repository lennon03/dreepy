import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import replaygain from "@audio/loudness-replaygain";
import { analyze } from "../../../shared/loudness";
import { loadOpenJoc } from "../../../shared/openjoc";
import { DecoderPool } from "../../../shared/spatial/stream";
import { reference } from "../../../shared/spatial/test-util";
import { auTable } from "../../../shared/spatial/units";
import { Dropped, SpatialMeasurer } from "./spatial-client";
import { joinParts, measurePart, partsOf, type PartReply, type PartRequest } from "./spatial-measure";

const fx = (n: string) => new Uint8Array(readFileSync(new URL(`../../../shared/fixtures/openjoc/${n}`, import.meta.url)));
const WASM = new URL("../../../vendor/openjoc/openjoc.wasm", import.meta.url).pathname;
const wait = () => new Promise((r) => setTimeout(r, 5));

describe.skipIf(!existsSync(WASM))("a song in parts", () => {
  test("gives the same measure as the whole song at once", async () => {
    const one = fx("joc.lifecycle.ec3"), file = new Uint8Array(one.length * 3); // 12 s
    for (let i = 0; i < 3; i++) file.set(one, i * one.length);
    const read = async (o: number, n: number) => file.slice(o, o + n);
    const units = await auTable(read), joc = await loadOpenJoc(readFileSync(WASM));
    const pcm = new Float32Array(reference(joc, { renderer: "stereo" }, units, file).buffer.slice(44));
    const ch = [0, 1].map((c) => Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm[i * 2 + c]!));
    const pool = new DecoderPool(() => joc.create({ renderer: "stereo" }), 1);
    const cut = 4800 * 47; // 4.7 s: not where an access unit starts
    const parts = [{ first: 0, end: cut }, { first: cut, end: cut * 2 }, { first: cut * 2, end: units.totalSamples }];
    const hops = [];
    for (const p of parts) hops.push(await measurePart(read, units, pool, p));
    const got = joinParts(hops, 48000, "stereo"), whole = analyze(ch, 48000), rg = replaygain(ch, { fs: 48000 })!;
    expect(Math.abs(got.lufs - rg.lufs)).toBeLessThan(0.02);
    expect(Math.abs(got.gain - rg.gain)).toBeLessThan(0.02);
    expect(got.profile.durationSec).toBe(whole.durationSec);
    expect(Math.abs(got.peakDb! - whole.maxTruePeakDb)).toBeLessThan(0.1);
    expect(got.profile.frames.momentary.length).toBe(whole.frames.momentary.length);
    expect(Math.max(...got.profile.frames.momentary.map((v, i) => Math.abs(v - whole.frames.momentary[i]!)))).toBeLessThan(0.11);
  });
});

test("parts start on a hop and cover the song", () => {
  const p = partsOf({ totalSamples: 48000 * 45 + 7, sampleRate: 48000 } as never);
  expect(p).toEqual([{ first: 0, end: 960000 }, { first: 960000, end: 1920000 }, { first: 1920000, end: 2160007 }]);
});

/** Workers that answer when told to. */
function bench(max: number, playing = () => false) {
  const asked: { m: PartRequest; answer(r: PartReply): void }[] = [];
  let open = 0;
  const q = new SpatialMeasurer(() => {
    open++;
    const w = { onmessage: null as ((e: MessageEvent<PartReply>) => void) | null, onerror: null, terminate: () => { open--; },
      postMessage(m: PartRequest) { asked.push({ m, answer: (r) => w.onmessage!({ data: r } as MessageEvent<PartReply>) }); } };
    return w;
  }, max, playing);
  return { q, asked, open: () => open };
}
const song = (name: string, times: number) => { const one = fx("joc.lifecycle.ec3"); return new File(Array(times).fill(one), name); };
const hop = { n: 4800, k: 48, iso: 1, low: 1, mid: 1, sib: 1, peak: 0.1 };

test("parts run side by side, progress is told, and the song that plays goes first", async () => {
  const { q, asked, open } = bench(2), told: [number, number | null][] = [];
  q.onProgress = (id, p) => told.push([id, p]);
  const a = q.measure(1, song("a", 12), "stereo", "A"); // 49 s: 3 parts
  expect(q.measure(1, song("a", 12), "stereo", "A")).toBe(a); // the same one, not a second decode
  while (asked.length < 2) await wait();
  const b = q.measure(2, song("b", 6), "stereo", "B"); // 25 s: 2 parts
  for (let i = 0; i < 20; i++) await wait(); // b's table is read too
  q.first(2);
  asked[0]!.answer({ ok: true, hops: [hop, hop] });
  expect(asked[2]!.m.file.name).toBe("b"); // before a's last part
  for (let i = 1; i < 5; i++) asked[i]!.answer({ ok: true, hops: [hop, hop, hop, hop] });
  expect((await a).lufs).toBeCloseTo((await b).lufs, 5);
  expect(told.filter(([id]) => id === 1).map(([, p]) => p && Math.round(p * 100))).toEqual([0, 33, 67, null]);
  expect(open()).toBe(0);
});

test("a failed part fails the song only; another render drops the old measures", async () => {
  const { q, asked, open } = bench(1);
  const a = q.measure(1, song("a", 1), "stereo", "A"), b = q.measure(2, song("b", 1), "stereo", "B");
  const ea = a.catch((e) => e), eb = b.catch((e) => e);
  while (!asked.length) await wait();
  await wait();
  asked[0]!.answer({ ok: false, error: "OpenJOC: bad frame" });
  expect(asked[1]!.m.file.name).toBe("a"); // once more, in a fresh worker
  asked[1]!.answer({ ok: false, error: "OpenJOC: bad frame" });
  expect((await ea).message).toContain("Atmos stream is not supported");
  q.keepOnly("binaural-dreepy");
  expect(await eb).toBeInstanceOf(Dropped);
  asked[2]!.answer({ ok: true, hops: [hop] }); // a late answer is ignored
  expect(open()).toBe(0);
  await expect(q.measure(3, new File([new Uint8Array(20)], "c"), "stereo", "C")).rejects.toThrow();
});

test("while music plays one worker measures", async () => {
  let playing = true;
  const { q, asked } = bench(3, () => playing);
  void q.measure(1, song("a", 18), "stereo", "A").catch(() => {}); // 74 s: 4 parts
  while (!asked.length) await wait();
  for (let i = 0; i < 20; i++) await wait();
  expect(asked.length).toBe(1);
  playing = false;
  q.first(1); // the next look at the queue
  expect(asked.length).toBe(3);
});
