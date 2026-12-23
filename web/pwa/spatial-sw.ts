// Spatial (E-AC-3 / Atmos) songs in the service worker: GET / HEAD /spatial/<trackId>.wav answers with the seekable float32 WAV of
// shared/spatial/. Pure: what it needs from the browser (the song file, the wasm, the head model) is injected, so it is tested
// as a plain function. spatial-sw-entry.ts wires it to the worker.
import { loadOpenJoc, type OpenJoc, type Solo, type SpatialRender } from "../../shared/openjoc";
import type { HrtfId } from "../../shared/openjoc-hrtf";
import { DEFAULT_SPATIAL_MODE, hrtfOf, isWide, withWide } from "../../shared/spatial/config";
import { DecoderPool, parseRange, spatialWav, wavSize } from "../../shared/spatial/stream";
import { auTable, type Units } from "../../shared/spatial/units";

/** What the page hands over before it plays a song, and what it answers when the worker asks again. */
export type SongOffer = { id: number; file: File; render: SpatialRender | null; /** Only some objects or speakers. */ solo?: Solo | null; /** A binaural render goes out as its virtual speakers: the page makes the ears, turning the head. */ turn?: boolean };

export interface SpatialDeps {
  /** Asks the page that made the request for a song the worker does not know (it was restarted). null: no answer. */
  ask(clientId: string, id: number): Promise<SongOffer | null>;
  wasm(): Promise<BufferSource>;
  /** The cached head model, checked; null when it is not there (the worker never downloads it). */
  hrtf(id: HrtfId): Promise<Uint8Array | null>;
  /** How long to wait for the page's answer. Default 3000. */
  askMs?: number;
  /** Songs kept at once. Default 4. */
  keep?: number;
}

type Song = { file: File; render: SpatialRender | null; solo: Solo | null; turn: boolean; key: string };
type Engine = { render: SpatialRender; pool: DecoderPool; channels?: number };

const PATH = /^\/spatial\/(\d+)\.wav$/;
const text = (status: number, msg: string) => new Response(msg, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

export function spatialHandler(deps: SpatialDeps) {
  const songs = new Map<number, Song>(); // oldest first
  const tables = new Map<string, Promise<Units>>(); // by id + size + lastModified
  const engines = new Map<string, Promise<Engine>>(); // by render
  let joc: Promise<OpenJoc> | null = null;

  function add(o: SongOffer): void {
    const key = `${o.id}:${o.file.size}:${o.file.lastModified}`;
    songs.delete(o.id);
    songs.set(o.id, { file: o.file, render: o.render, solo: o.solo ?? null, turn: !!o.turn, key });
    while (songs.size > (deps.keep ?? 4)) songs.delete(songs.keys().next().value!);
    const live = new Set([...songs.values()].map((s) => s.key));
    for (const k of tables.keys()) if (!live.has(k)) tables.delete(k);
  }

  const table = (s: Song): Promise<Units> => {
    let t = tables.get(s.key);
    if (!t) {
      t = auTable(async (o, n) => new Uint8Array(await s.file.slice(o, o + n).arrayBuffer()));
      t.catch(() => tables.delete(s.key));
      tables.set(s.key, t);
    }
    return t;
  };

  // The wanted render, or by default the head model when it is cached, else stereo. One pool per render, one decoder made ahead.
  function engine(want: SpatialRender | null): Promise<Engine> {
    const key = want ?? "default";
    let e = engines.get(key);
    if (!e) {
      e = (async () => {
        joc ??= deps.wasm().then(loadOpenJoc);
        const hrtf: HrtfId = hrtfOf(want ?? DEFAULT_SPATIAL_MODE) ?? "dreepy"; // no wanted render: the default head model
        const [m, bytes] = await Promise.all([joc.catch((x) => { joc = null; throw x; }), want === "stereo" ? null : deps.hrtf(hrtf)]);
        // a head model that is not there yet: the stereo engine, for this request only. Kept, the head would stay stereo until the worker restarts.
        if (!bytes && want !== "stereo") { engines.delete(key); return engine("stereo"); }
        const render: SpatialRender = bytes ? (want ?? DEFAULT_SPATIAL_MODE) : "stereo";
        const make = () => m.create(bytes ? { renderer: "binaural", hrtf, hrtfAsset: bytes, wide: isWide(render) } : { renderer: "stereo" });
        const pool = new DecoderPool(make);
        pool.release(make());
        return { render, pool };
      })();
      e.catch(() => engines.delete(key));
      engines.set(key, e);
    }
    return e;
  }

  // the speakers of the Spatial audio view alone, for a song that plays in stereo: decoded for 7.1.4, mixed down by stream.ts
  let speakers: Promise<Engine> | null = null;
  function speakerEngine(): Promise<Engine> {
    joc ??= deps.wasm().then(loadOpenJoc);
    speakers ??= joc.then((m) => ({ render: "stereo" as const, pool: new DecoderPool(() => m.create({ renderer: "speaker", layout: "7.1.4" })) }));
    speakers.catch(() => { speakers = joc = null; });
    return speakers;
  }
  // the virtual speakers of a head that turns: 7.1.4 or 9.1.6, whichever head it is
  const virtual = new Map<boolean, Promise<Engine>>();
  function virtualEngine(render: SpatialRender): Promise<Engine> {
    const wide = isWide(render);
    let e = virtual.get(wide);
    if (!e) {
      joc ??= deps.wasm().then(loadOpenJoc);
      e = joc.then((m) => ({ render, pool: new DecoderPool(() => m.create({ renderer: "virtual", wide })), channels: wide ? 16 : 12 }));
      e.catch(() => { virtual.delete(wide); joc = null; });
      virtual.set(wide, e);
    }
    return e.then((x) => ({ ...x, render }));
  }
  async function engineFor(s: Song, u: Units): Promise<Engine> {
    // a WAV's sizes are 32 bit: a song too long for its speakers there (more than 20 minutes) stays two ears
    if (s.turn && s.render && s.render !== "stereo") {
      const render = s.solo?.speakers ? withWide(s.render, false) : s.render;
      if (wavSize(u, isWide(render) ? 16 : 12) < 2 ** 32) return virtualEngine(render);
    }
    if (!s.solo?.speakers) return engine(s.render);
    if (s.render === "stereo") return speakerEngine();
    const e = await engine(s.render && withWide(s.render, false)); // the view's speakers are those of 7.1.4
    return e.render === "stereo" ? speakerEngine() : e;
  }

  /** The response for a request, or null when it is not a spatial one (the worker's other handlers go on). */
  async function handle(req: Request, clientId: string): Promise<Response | null> {
    const m = PATH.exec(new URL(req.url).pathname);
    if (!m || (req.method !== "GET" && req.method !== "HEAD")) return null;
    const id = Number(m[1]);
    let song = songs.get(id);
    if (!song) {
      const offer = await Promise.race([
        deps.ask(clientId, id).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), deps.askMs ?? 3000)),
      ]);
      if (offer && offer.id === id) add(offer);
      song = songs.get(id);
    }
    if (!song) return text(404, "The page did not hand over this song");
    const s = song;
    let units: Units, eng: Engine;
    try {
      units = await table(s);
      eng = await engineFor(s, units);
    } catch (e) {
      return text(500, e instanceof Error ? e.message : "cannot play this song");
    }
    const size = wavSize(units, eng.channels);
    const range = parseRange(req.headers.get("range"), size);
    const extra = { "x-spatial-render": eng.render };
    if (range === "invalid") return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}`, "accept-ranges": "bytes", ...extra } });
    const r = spatialWav({
      units, pool: eng.pool, channels: eng.channels, solo: s.solo, head: req.method === "HEAD", ...(range ?? {}),
      read: async (o, n) => new Uint8Array(await s.file.slice(o, o + n).arrayBuffer()),
    });
    return new Response(r.body, { status: r.status, headers: { ...r.headers, ...extra } });
  }

  return { add, handle, has: (id: number) => songs.has(id), free: () => { for (const e of [...engines.values(), ...virtual.values()]) e.then((x) => x.pool.free(), () => {}); engines.clear(); virtual.clear(); } };
}
