import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadOpenJoc } from "../../shared/openjoc";
import { auTable } from "../../shared/spatial/units";
import { bytesOf, reference } from "../../shared/spatial/test-util";
import { DecoderPool, spatialWav } from "../../shared/spatial/stream";
import { spatialHandler, type SongOffer, type SpatialDeps } from "./spatial-sw";

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const WASM = path("../../vendor/openjoc/openjoc.wasm");
const ASSET = path("../../vendor/openjoc/sadie-ii-d1-ku100.ojhrtf"); // not in git
const DREEPY = path("../../web/assets/hrtf/dreepy-default.sofa");
const fixture = (name: string) => new File([readFileSync(path(`../../shared/fixtures/openjoc/${name}`))], name, { lastModified: 1 });
const req = (id: number, init: RequestInit = {}) => new Request(`https://app.test/spatial/${id}.wav`, init);
const bytes = async (r: Response): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await r.arrayBuffer());

type Opts = Parameters<Awaited<ReturnType<typeof loadOpenJoc>>["create"]>[0];

// what shared/spatial itself streams for the whole song (the handler must add nothing)
async function streamOf(f: File, opts: Opts): Promise<Uint8Array<ArrayBuffer>> {
  const b = new Uint8Array(await f.arrayBuffer());
  const joc = await loadOpenJoc(readFileSync(WASM));
  const pool = new DecoderPool(() => joc.create(opts));
  const out = await bytesOf(spatialWav({ units: await auTable(async (o, n) => b.slice(o, o + n)), read: async (o, n) => b.slice(o, o + n), pool }));
  pool.free();
  return out as Uint8Array<ArrayBuffer>;
}

async function refOf(f: File, opts: Opts) {
  const b = new Uint8Array(await f.arrayBuffer());
  const joc = await loadOpenJoc(readFileSync(WASM));
  return reference(joc, opts, await auTable(async (o, n) => b.slice(o, o + n)), b);
}

function make(over: Partial<SpatialDeps> = {}) {
  const calls = { ask: [] as [string, number][], wasm: 0, hrtf: 0 };
  const h = spatialHandler({
    ask: async (c, id) => { calls.ask.push([c, id]); return null; },
    wasm: async () => { calls.wasm++; return readFileSync(WASM); },
    hrtf: async () => { calls.hrtf++; return null; },
    askMs: 200,
    ...over,
  });
  return { h, calls };
}

describe("spatial service worker handler (stereo)", () => {
  for (const name of ["joc.lifecycle.ec3", "joc.m4a", "joc.frag.mp4"]) {
    test(`${name}: 200, 206, HEAD and 416 equal the shared stream`, async () => {
      const file = fixture(name);
      const ref = await streamOf(file, { renderer: "stereo" });
      const { h } = make();
      h.add({ id: 7, file, render: "stereo" });

      const all = await h.handle(req(7), "c1");
      expect(all!.status).toBe(200);
      expect(all!.headers.get("content-type")).toBe("audio/wav");
      expect(all!.headers.get("accept-ranges")).toBe("bytes");
      expect(all!.headers.get("content-length")).toBe(String(ref.length));
      expect(all!.headers.get("x-spatial-render")).toBe("stereo");
      expect(await bytes(all!)).toEqual(ref);

      const from = Math.min(40969, ref.length - 10), to = Math.min(90000, ref.length - 1);
      const part = await h.handle(req(7, { headers: { range: `bytes=${from}-${to}` } }), "c1");
      expect(part!.status).toBe(206);
      expect(part!.headers.get("content-range")).toBe(`bytes ${from}-${to}/${ref.length}`);
      expect(await bytes(part!)).toEqual(ref.subarray(from, to + 1));

      const open = await h.handle(req(7, { headers: { range: `bytes=${ref.length - 100}-` } }), "c1");
      expect(await bytes(open!)).toEqual(ref.subarray(ref.length - 100));

      const head = await h.handle(req(7, { method: "HEAD" }), "c1");
      expect(head!.status).toBe(200);
      expect(head!.headers.get("content-length")).toBe(String(ref.length));
      expect(head!.headers.get("x-spatial-render")).toBe("stereo");
      expect((await head!.arrayBuffer()).byteLength).toBe(0);

      const bad = await h.handle(req(7, { headers: { range: `bytes=${ref.length}-` } }), "c1");
      expect(bad!.status).toBe(416);
      expect(bad!.headers.get("content-range")).toBe(`bytes */${ref.length}`);
      h.free();
    });
  }

  test("the long fixture equals a continuous decode", async () => {
    const file = fixture("joc.lifecycle.ec3");
    const { h } = make();
    h.add({ id: 7, file, render: "stereo" });
    expect(await bytes((await h.handle(req(7), "c"))!)).toEqual(await refOf(file, { renderer: "stereo" }));
    h.free();
  });

  test("other paths and methods are not its business", async () => {
    const { h } = make();
    expect(await h.handle(new Request("https://app.test/app.js"), "c")).toBeNull();
    expect(await h.handle(new Request("https://app.test/spatial/x.wav"), "c")).toBeNull();
    expect(await h.handle(req(1, { method: "POST", body: "x" }), "c")).toBeNull();
  });

  test("an unknown song is asked for from the page that made the request; no answer is a 404", async () => {
    const file = fixture("joc.ec3");
    const ref = await streamOf(file, { renderer: "stereo" });
    const asked: [string, number][] = [];
    const { h } = make({ ask: async (c, id): Promise<SongOffer | null> => { asked.push([c, id]); return { id, file, render: "stereo" }; } });
    const r = await h.handle(req(3, { headers: { range: "bytes=0-99" } }), "client-9");
    expect(asked).toEqual([["client-9", 3]]);
    expect(r!.status).toBe(206);
    expect(await bytes(r!)).toEqual(ref.subarray(0, 100));
    await h.handle(req(3), "client-9").then((x) => x!.body!.cancel());
    expect(asked.length).toBe(1); // now it is known

    const none = make();
    expect((await none.h.handle(req(5), "c"))!.status).toBe(404);
    expect(none.calls.ask).toEqual([["c", 5]]);
    const slow = make({ ask: () => new Promise(() => {}) }); // a page that never answers
    expect((await slow.h.handle(req(5), "c"))!.status).toBe(404);
    for (const x of [h, none.h, slow.h]) x.free();
  });

  test("the wasm is loaded once, only at the first spatial request, and songs beyond `keep` are forgotten", async () => {
    const { h, calls } = make({ keep: 2 });
    await h.handle(new Request("https://app.test/other"), "c");
    expect(calls.wasm).toBe(0);
    const f = fixture("joc.ec3");
    for (const id of [1, 2, 3]) h.add({ id, file: f, render: "stereo" });
    expect(h.has(1)).toBe(false);
    expect(h.has(3)).toBe(true);
    await (await h.handle(req(2, { method: "HEAD" }), "c"))!.arrayBuffer();
    await (await h.handle(req(3, { method: "HEAD" }), "c"))!.arrayBuffer();
    expect(calls.wasm).toBe(1);
    h.free();
  });

  test("a head model that is not cached means stereo, whatever the song asked for", async () => {
    const { h } = make();
    h.add({ id: 1, file: fixture("joc.ec3"), render: "binaural-ku100" });
    expect((await h.handle(req(1, { method: "HEAD" }), "c"))!.headers.get("x-spatial-render")).toBe("stereo");
    h.free();
  });
});

(existsSync(ASSET) ? describe : describe.skip)("spatial service worker handler (binaural)", () => {
  test("a head model that arrives later plays without restarting the worker", async () => {
    let there = false;
    const { h } = make({ hrtf: async () => (there ? new Uint8Array(readFileSync(DREEPY)) : null) });
    h.add({ id: 7, file: fixture("joc.lifecycle.ec3"), render: "binaural-dreepy" });
    expect((await h.handle(req(7, { method: "HEAD" }), "c1"))!.headers.get("x-spatial-render")).toBe("stereo");
    there = true;
    expect((await h.handle(req(7, { method: "HEAD" }), "c1"))!.headers.get("x-spatial-render")).toBe("binaural-dreepy");
  });

  test("the cached head model gives the binaural render", async () => {
    const asset = new Uint8Array(readFileSync(ASSET));
    const file = fixture("joc.lifecycle.ec3");
    const bin = await refOf(file, { renderer: "binaural", hrtf: "ku100", hrtfAsset: asset });
    const { h } = make({ hrtf: async () => asset });
    h.add({ id: 1, file, render: "binaural-ku100" });
    const r = await h.handle(req(1, { headers: { range: "bytes=4096000-4400001" } }), "c");
    expect(r!.headers.get("x-spatial-render")).toBe("binaural-ku100");
    expect(await bytes(r!)).toEqual(bin.subarray(4096000, 4400002));
    h.free();
  });
});

describe("spatial service worker handler (Dreepy head)", () => {
  test("by default the Dreepy head model asks for its own file and gives the binaural-dreepy render; a song asking for KU100 asks for that one", async () => {
    const sofa = new Uint8Array(readFileSync(DREEPY));
    const file = fixture("joc.lifecycle.ec3");
    const asked: string[] = [];
    const { h } = make({ hrtf: async (id) => { asked.push(id); return id === "dreepy" ? sofa : null; } });
    h.add({ id: 1, file, render: null }); // not measured yet: the default
    h.add({ id: 2, file, render: "binaural-ku100" });
    const ref = await refOf(file, { renderer: "binaural", hrtf: "dreepy", hrtfAsset: sofa });
    const r = await h.handle(req(1, { headers: { range: "bytes=4096000-4400001" } }), "c");
    expect(r!.headers.get("x-spatial-render")).toBe("binaural-dreepy");
    expect(await bytes(r!)).toEqual(ref.subarray(4096000, 4400002));
    expect((await h.handle(req(2, { method: "HEAD" }), "c"))!.headers.get("x-spatial-render")).toBe("stereo"); // its model is not cached
    expect(asked).toEqual(["dreepy", "ku100"]);
    h.free();
  }, 60_000);
});

describe("spatial service worker handler (head turning)", () => {
  test("a binaural render goes out as its virtual speakers, seekable, under the render's own name", async () => {
    const sofa = new Uint8Array(readFileSync(DREEPY));
    const file = fixture("joc.lifecycle.ec3");
    const { h } = make({ hrtf: async () => sofa });
    for (const [id, render, channels] of [[1, "binaural-dreepy", 12], [2, "binaural-dreepy+916", 16]] as const) {
      h.add({ id, file, render, turn: true });
      const r = await h.handle(req(id), "c");
      expect(r!.headers.get("x-spatial-render")).toBe(render);
      const all = await bytes(r!), v = new DataView(all.buffer);
      expect([v.getUint16(20, true), v.getUint16(22, true), v.getUint16(32, true)]).toEqual([0xfffe, channels, channels * 4]);
      expect(v.getUint32(64, true)).toBe(all.length - 68);
      expect(String(all.length)).toBe(r!.headers.get("content-length")!);
      // the same samples as the decoder itself gives, and a range in the middle (mid sample) equals that part of the whole
      const part = await h.handle(req(id, { headers: { range: "bytes=2000001-2400002" } }), "c");
      expect(await bytes(part!)).toEqual(all.subarray(2000001, 2400003));
      const straight = await streamOfSpeakers(file, render.endsWith("+916"), channels);
      expect(all).toEqual(straight);
    }
    h.free();
  }, 60_000);

  test("stereo stays stereo", async () => {
    const { h } = make();
    h.add({ id: 3, file: fixture("joc.lifecycle.ec3"), render: "stereo", turn: true });
    const all = await bytes((await h.handle(req(3), "c"))!);
    expect(new DataView(all.buffer).getUint16(22, true)).toBe(2);
  });
});

async function streamOfSpeakers(f: File, wide: boolean, channels: number): Promise<Uint8Array<ArrayBuffer>> {
  const b = new Uint8Array(await f.arrayBuffer());
  const joc = await loadOpenJoc(readFileSync(WASM));
  const pool = new DecoderPool(() => joc.create({ renderer: "virtual", wide }));
  const out = await bytesOf(spatialWav({ units: await auTable(async (o, n) => b.slice(o, o + n)), read: async (o, n) => b.slice(o, o + n), pool, channels }));
  pool.free();
  return out as Uint8Array<ArrayBuffer>;
}
