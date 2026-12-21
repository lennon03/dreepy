import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { HRTF_ASSETS, hrtfValid, loadHrtf, type HrtfCache } from "./openjoc-hrtf";

// The real asset lives in vendor/openjoc (not in git); the tests that need it skip without it. Nothing here uses the network.
const ASSET = new URL("../vendor/openjoc/sadie-ii-d1-ku100.ojhrtf", import.meta.url).pathname;
const SOFA = new URL("../web/assets/hrtf/dreepy-default.sofa", import.meta.url).pathname;
const mine = new Uint8Array(readFileSync(SOFA)); // in git
const real = existsSync(ASSET) ? new Uint8Array(readFileSync(ASSET)) : null;

function memory(start: Record<string, Uint8Array> = {}) {
  const files = new Map(Object.entries(start));
  const cache: HrtfCache = { get: async (f) => files.get(f) ?? null, put: async (f, b) => void files.set(f, b) };
  return { cache, files };
}
const noNetwork = () => { const calls: string[] = []; return { calls, fetch: async (u: string): Promise<Response> => { calls.push(u); throw new Error("offline"); } }; };
const serving = (bytes: Uint8Array) => { const calls: string[] = []; return { calls, fetch: async (u: string) => { calls.push(u); return new Response(bytes as BlobPart); } }; };

describe("hrtf assets", () => {
  test("the table points at the pinned commit's raw files", () => {
    for (const a of [HRTF_ASSETS.ku100, HRTF_ASSETS.kemar]) {
      expect(a.url).toStartWith("https://raw.githubusercontent.com/chyinan/OpenJOC/f83b8fac2d3953966fb987df13850bf15408d7b7/crates/openjoc-sofa/assets/");
      expect(a.url).toEndWith(a.file);
      expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect([HRTF_ASSETS.ku100.index, HRTF_ASSETS.kemar.index]).toEqual([0, 1]);
  });

  test("Dreepy's own head model is a same-origin file of the app, with its pinned size and hash", () => {
    const a = HRTF_ASSETS.dreepy;
    expect(a.url).toBe("/hrtf/dreepy-default.sofa");
    expect([a.bytes, a.sha256]).toEqual([2773919, "3b7eaf4edc10a019adbcfda7c9144e4ad20a907c1e362b7e735af22d5e309ae7"]);
  });

  test("a file of the wrong content or size is not valid", async () => {
    expect(await hrtfValid("ku100", new Uint8Array(10))).toBe(false);
    expect(await hrtfValid("ku100", new Uint8Array(HRTF_ASSETS.ku100.bytes))).toBe(false); // right size, wrong hash
  });

  test("a download that does not match is rejected and not cached", async () => {
    const m = memory(), net = serving(new Uint8Array(HRTF_ASSETS.ku100.bytes));
    expect(await loadHrtf("ku100", { cache: m.cache, fetch: net.fetch })).toBeNull();
    expect(net.calls).toEqual([HRTF_ASSETS.ku100.url]);
    expect(m.files.size).toBe(0);
  });

  test("no network and no cache: null, so the caller renders in stereo", async () => {
    const m = memory(), net = noNetwork();
    expect(await loadHrtf("ku100", { cache: m.cache, fetch: net.fetch })).toBeNull();
    expect(net.calls.length).toBe(1);
    const bad = { ok: false } as Response;
    expect(await loadHrtf("kemar", { cache: m.cache, fetch: async () => bad })).toBeNull(); // an HTTP error too
  });

  test.skipIf(!real)("the real file matches the pinned size and SHA-256", async () => {
    expect(await hrtfValid("ku100", real!)).toBe(true);
  });

  test.skipIf(!real)("a cache hit is used without fetching", async () => {
    const m = memory({ [HRTF_ASSETS.ku100.file]: real! }), net = noNetwork();
    expect(await loadHrtf("ku100", { cache: m.cache, fetch: net.fetch })).toBe(real!);
    expect(net.calls).toEqual([]);
  });

  test.skipIf(!real)("a bad cache entry is ignored: the file is fetched, checked and cached again", async () => {
    const m = memory({ [HRTF_ASSETS.ku100.file]: new Uint8Array(HRTF_ASSETS.ku100.bytes) }), net = serving(real!);
    expect(await loadHrtf("ku100", { cache: m.cache, fetch: net.fetch })).toEqual(real!);
    expect(net.calls.length).toBe(1);
    expect(m.files.get(HRTF_ASSETS.ku100.file)).toEqual(real!);
  });

  test.skipIf(!real)("a cache that cannot write still gives the file", async () => {
    const cache: HrtfCache = { get: async () => null, put: async () => { throw new Error("quota"); } };
    expect(await loadHrtf("ku100", { cache, fetch: serving(real!).fetch })).toEqual(real!);
  });

  test("the Dreepy file in the repo is exactly the pinned one", async () => {
    expect(await hrtfValid("dreepy", mine)).toBe(true);
  });

  test("Dreepy head: a hash mismatch is rejected and not cached; a good download is cached; a cache hit does not fetch; offline is null", async () => {
    const bad = mine.slice(); bad[100] ^= 1; // same size, one bit off
    const m = memory(), net = serving(bad);
    expect(await loadHrtf("dreepy", { cache: m.cache, fetch: net.fetch })).toBeNull();
    expect(net.calls).toEqual(["/hrtf/dreepy-default.sofa"]);
    expect(m.files.size).toBe(0);
    const good = serving(mine);
    expect(await loadHrtf("dreepy", { cache: m.cache, fetch: good.fetch })).toEqual(mine);
    expect(m.files.get("dreepy-default.sofa")).toEqual(mine);
    const off = noNetwork();
    expect(await loadHrtf("dreepy", { cache: m.cache, fetch: off.fetch })).toEqual(mine); // hit
    expect(off.calls).toEqual([]);
    expect(await loadHrtf("dreepy", { cache: memory().cache, fetch: off.fetch })).toBeNull(); // no cache, no network: stereo
  });
});
