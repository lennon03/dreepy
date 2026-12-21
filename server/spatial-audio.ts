// Plays a spatial (E-AC-3 / Atmos) song as a seekable float32 WAV rendered by OpenJOC while it streams (shared/spatial/).
// One OpenJOC instance and decoder pool per render, made at the first request; the AU table of a song is kept in memory.
import { statSync } from "node:fs";
import { loadOpenJoc, type OpenJoc, type SpatialRender } from "../shared/openjoc";
import { DecoderPool, parseRange, spatialWav } from "../shared/spatial/stream";
import { auTable, type Units } from "../shared/spatial/units";
import { fail } from "./http-util";
import { openJocSetup, type SetupOptions } from "./openjoc-setup";

type Engine = { render: SpatialRender; pool: DecoderPool };
let options: SetupOptions = {};
const engines = new Map<string, Promise<Engine>>();
const tables = new Map<string, Promise<Units>>();

/** Tests: where the wasm / head model come from. Forgets the engines made so far. */
export function configureSpatialAudio(o: SetupOptions = {}): void {
  options = o;
  for (const e of engines.values()) e.then((x) => x.pool.free(), () => {});
  engines.clear();
}

const wanted = (r: SpatialRender | null): SetupOptions["render"] => (r === "stereo" ? "stereo" : r === "binaural-kemar" ? "kemar" : r === "binaural-ku100" ? "ku100" : undefined);

// `want` is the song's own render, if its gain was measured; else the default (the head model when it is there, else stereo).
function engine(want: SpatialRender | null): Promise<Engine> {
  const key = want ?? "default";
  let e = engines.get(key);
  if (!e) {
    e = (async () => {
      const cfg = await openJocSetup({ ...options, render: wanted(want) ?? options.render })();
      const joc: OpenJoc = await loadOpenJoc(cfg.wasm);
      const render: SpatialRender = cfg.renderer === "binaural" ? (cfg.hrtf === "kemar" ? "binaural-kemar" : "binaural-ku100") : "stereo";
      return { render, pool: new DecoderPool(() => joc.create({ renderer: cfg.renderer, hrtf: cfg.hrtf, hrtfAsset: cfg.hrtfAsset })) };
    })();
    e.catch(() => engines.delete(key)); // a failed setup is tried again next time
    engines.set(key, e);
  }
  return e;
}

/** The song as a WAV (200, or 206 for a Range), or 416 / 500. `path` is the already checked library file. */
export async function serveSpatial(req: Request, id: number, path: string, render: SpatialRender | null): Promise<Response> {
  const file = Bun.file(path);
  const st = statSync(path);
  const key = `${id}:${st.mtimeMs}:${st.size}`;
  let table = tables.get(key);
  if (!table) {
    for (const k of tables.keys()) if (k.startsWith(`${id}:`)) tables.delete(k); // an older version of this file
    table = auTable(async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()));
    table.catch(() => tables.delete(key));
    tables.set(key, table);
  }
  let units: Units, eng: Engine;
  try {
    [units, eng] = await Promise.all([table, engine(render)]);
  } catch (e) {
    return fail(500, e instanceof Error ? e.message : "cannot play this song");
  }
  const size = 44 + units.totalSamples * 8;
  const range = parseRange(req.headers.get("range"), size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}`, "accept-ranges": "bytes" } });
  const r = spatialWav({
    units, pool: eng.pool, head: req.method === "HEAD", ...(range ?? {}),
    read: async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()),
  });
  return new Response(r.body, { status: r.status, headers: r.headers });
}
