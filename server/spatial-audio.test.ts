import { afterAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A throwaway data folder; nothing here plays audio or reaches the network (the head model comes from vendor/, if it is there).
process.env.SEV_DATA_DIR = mkdtempSync(join(tmpdir(), "sev-spatial-"));
const { addFolder, removeFolder, listTracks, startScan, storeMeasured } = await import("./library");
const { serveAudio } = await import("./serve-audio");
const { configureSpatialAudio } = await import("./spatial-audio");
const { loadOpenJoc } = await import("../shared/openjoc");
const { auTable } = await import("../shared/spatial/units");
const { reference } = await import("../shared/spatial/test-util");

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const WASM = path("../vendor/openjoc/openjoc.wasm"); // committed (external build)
const ASSET = path("../vendor/openjoc/sadie-ii-d1-ku100.ojhrtf"); // not in git
const fixture = (name: string) => path(`../shared/fixtures/openjoc/${name}`);
const offline = async (): Promise<Response> => { throw new Error("offline"); };

const dir = mkdtempSync(join(tmpdir(), "sev-music-"));
mkdirSync(join(dir, "a"));
copyFileSync(fixture("joc.lifecycle.ec3"), join(dir, "a", "Raw.ec3"));
copyFileSync(fixture("joc.m4a"), join(dir, "a", "Box.m4a"));
const folder = addFolder(dir);
await startScan();
const idOf = (title: string) => listTracks().find((t) => t.title === title)!.id;

// the real server entry is main.ts (a window, a port); this serves the same handler on a random port
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => serveAudio(req, Number(new URL(req.url).pathname.split("/")[3])) });
afterAll(() => {
  server.stop(true);
  configureSpatialAudio();
  removeFolder(folder.id); // the library is shared with the other test files
});
const get = (id: number, headers: Record<string, string> = {}, method = "GET") => fetch(`http://127.0.0.1:${server.port}/api/tracks/${id}/audio`, { method, headers });

async function refFor(opts: Parameters<Awaited<ReturnType<typeof loadOpenJoc>>["create"]>[0], file: string) {
  const joc = await loadOpenJoc(readFileSync(WASM));
  const bytes = new Uint8Array(readFileSync(fixture(file)));
  return reference(joc, opts, await auTable(async (o, n) => bytes.slice(o, o + n)), bytes);
}

describe("GET /api/tracks/:id/audio for a spatial song (stereo)", () => {
  test("a whole request is a 200 WAV that equals a continuous decode; Range gives 206 with the same bytes; HEAD has no body", async () => {
    configureSpatialAudio({ wasm: WASM, cacheDir: mkdtempSync(join(tmpdir(), "sev-hrtf-")), fetch: offline, render: "stereo" });
    const id = idOf("Raw");
    const ref = await refFor({ renderer: "stereo" }, "joc.lifecycle.ec3");
    const all = await get(id);
    expect(all.status).toBe(200);
    expect(all.headers.get("content-type")).toBe("audio/wav");
    expect(all.headers.get("accept-ranges")).toBe("bytes");
    // (Bun sends a streamed body chunked and drops content-length; a 206 still says the total in content-range)
    expect(new Uint8Array(await all.arrayBuffer())).toEqual(ref);

    const part = await get(id, { range: "bytes=40969-90000" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 40969-90000/${ref.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(ref.subarray(40969, 90001));

    const open = await get(id, { range: `bytes=${ref.length - 100}-` });
    expect(new Uint8Array(await open.arrayBuffer())).toEqual(ref.subarray(ref.length - 100));

    const head = await get(id, { range: "bytes=0-" }, "HEAD");
    expect(head.status).toBe(206);
    expect(head.headers.get("content-length")).toBe(String(ref.length));
    expect(head.headers.get("content-range")).toBe(`bytes 0-${ref.length - 1}/${ref.length}`);
    expect((await head.arrayBuffer()).byteLength).toBe(0);

    expect((await get(id, { range: `bytes=${ref.length}-` })).status).toBe(416);
    expect((await get(99999)).status).toBe(404);
  });

  test("an m4a song is served too", async () => {
    const r = await get(idOf("Box"), { range: "bytes=0-43" });
    expect(r.status).toBe(206);
    expect(new TextDecoder().decode(new Uint8Array(await r.arrayBuffer()).subarray(0, 4))).toBe("RIFF");
  });
});

(existsSync(ASSET) ? describe : describe.skip)("binaural", () => {
  test("the song's measured render picks the head model; the default does too when it is cached", async () => {
    const cache = mkdtempSync(join(tmpdir(), "sev-hrtf-"));
    copyFileSync(ASSET, join(cache, "sadie-ii-d1-ku100.ojhrtf"));
    configureSpatialAudio({ wasm: WASM, cacheDir: cache, fetch: offline });
    const joc = await loadOpenJoc(readFileSync(WASM));
    const bytes = new Uint8Array(readFileSync(fixture("joc.lifecycle.ec3")));
    const u = await auTable(async (o, n) => bytes.slice(o, o + n));
    const bin = reference(joc, { renderer: "binaural", hrtf: "ku100", hrtfAsset: new Uint8Array(readFileSync(ASSET)) }, u, bytes);
    const id = idOf("Raw");
    const range = { range: "bytes=4096000-4400001" };
    expect(new Uint8Array(await (await get(id, range)).arrayBuffer())).toEqual(bin.subarray(4096000, 4400002)); // default: binaural
    storeMeasured(id, -3, -15, "stereo");
    const st = await refFor({ renderer: "stereo" }, "joc.lifecycle.ec3");
    expect(new Uint8Array(await (await get(id, range)).arrayBuffer())).toEqual(st.subarray(4096000, 4400002)); // measured as stereo: stereo
  });
});
