import { readFileSync } from "node:fs";
import type { ServerMessage } from "../shared/types";
import { DATA_DIR, DEV, HOST, NO_WINDOW, PORT } from "./config";
import { build, embedded } from "./embedded.gen";
import { fail, isLocalHost, isLocalOrigin, json, parseRange } from "./http-util";
import { openWindow, pickFolder } from "./window";

const URL_BASE = `http://${HOST}:${PORT}/`;
const IS_EXE = embedded !== null;
const UPDATED = process.argv.includes("--updated"); // started by the app itself after an update

// ---------- child processes: the version, the folder dialog, and the loudness of one file ----------
if (process.argv.includes("--version")) {
  process.stdout.write(JSON.stringify(build) + "\n");
  process.exit(0);
}
if (process.argv.includes("--pick-folder")) {
  const { runFolderDialog } = await import("./folder-dialog");
  process.exit(runFolderDialog());
}
if (process.argv.includes("--measure")) {
  const { runMeasure } = await import("./decode-measure");
  process.exit(await runMeasure(process.argv[process.argv.indexOf("--measure") + 1] ?? "", process.argv.includes("--profile")));
}

if (process.argv.includes("--volume-helper")) {
  const startup = process.argv.includes("--install-startup") ? true : process.argv.includes("--uninstall-startup") ? false : null;
  if (startup !== null) process.exit((await import("./helper-startup")).runHelperStartup(startup)); // opt-in start at login, then exit
  // Only the system volume on localhost for the web version and the extension; no window, database or main server.
  await (await import("./volume-helper")).runVolumeHelper(process.argv, process.env);
  await new Promise(() => {}); // runs until it is closed
}

// ---------- an instance is already running: just open a window to it ----------
async function instanceRunning(): Promise<boolean> {
  try {
    const r = await fetch(`${URL_BASE}api/settings`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return false;
    const s = (await r.json()) as { version?: number };
    return s.version === 1;
  } catch {
    return false;
  }
}
if (!UPDATED && await instanceRunning()) {
  if (!NO_WINDOW) openWindow(URL_BASE, DATA_DIR);
  process.exit(0);
}

// Heavy modules are loaded only now, so a second launch exits quickly and never opens the database.
const { loadSettings, getSettings, putSettings, validateSettings, errorMessage } = await import("./settings");
const { thumb } = await import("./thumbs");
const { addFolder, removeFolder, listFolders, listTracks, startScan, getScanStatus, onScanStatus, resolveTrackFile, getArt, MIME } = await import("./library");
const { listPlaylists, createPlaylist, updatePlaylist, deletePlaylist } = await import("./playlists");
const { listCurves, getCurve, addCurve } = await import("./curves");
const { replayGainStatus, startMeasuring, cancelMeasuring, measureTrack, trackProfile } = await import("./measure");
const { startSystemVolume, getSystemVolume, setSystemVolume, setSystemVolumeScalar } = await import("./system-volume");
const { buildWeb } = await import("../build-web");
const update = await import("./update");
const globalLink = await import("./global-link");
const brir = await import("./brir");

loadSettings();

// ---------- web assets ----------
type Asset = { type: string; read: () => Promise<Uint8Array> };
const assets = new Map<string, Asset>();
if (embedded) {
  for (const [url, e] of Object.entries(embedded.web)) {
    assets.set(url, { type: e.type, read: async () => new Uint8Array(readFileSync(e.file)) });
  }
} else {
  const files = await buildWeb({ minify: false, dev: DEV });
  for (const [url, f] of files) assets.set(url, { type: f.type, read: async () => f.bytes });
}
assets.set("/index.html", assets.get("/")!);

// ---------- websocket ----------
let sockets = 0;
let everConnected = false;
let quitTimer: ReturnType<typeof setTimeout> | null = null;
const autoQuit = IS_EXE && !NO_WINDOW;
function armQuit(ms: number) {
  if (!autoQuit) return;
  if (quitTimer) clearTimeout(quitTimer);
  quitTimer = setTimeout(() => { if (sockets === 0) process.exit(0); }, ms);
}

function publish(m: ServerMessage) { server.publish("all", JSON.stringify(m)); }

// ---------- helpers ----------
const idParam = (s: string | undefined): number | null => (s && /^\d{1,15}$/.test(s) ? Number(s) : null);
async function body(req: Request): Promise<Record<string, unknown>> {
  let b: unknown;
  try { b = await req.json(); } catch { throw new HttpError(400, "body must be JSON"); }
  if (typeof b !== "object" || b === null || Array.isArray(b)) throw new HttpError(400, "body must be an object");
  return b as Record<string, unknown>;
}
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function serveAudio(req: Request, id: number): Promise<Response> {
  const t = resolveTrackFile(id);
  if (!t) return fail(404, "not found");
  const file = Bun.file(t.path);
  const size = file.size;
  const type = MIME[t.format] ?? "application/octet-stream";
  const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
  const range = parseRange(req.headers.get("range"), size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${size}` } });
  const head = req.method === "HEAD";
  if (!range) return new Response(head ? null : file, { status: 200, headers: { ...base, "content-length": String(size) } });
  const len = range.end - range.start + 1;
  return new Response(head ? null : file.slice(range.start, range.end + 1), {
    status: 206,
    headers: { ...base, "content-length": String(len), "content-range": `bytes ${range.start}-${range.end}/${size}` },
  });
}

async function route(req: Request, url: URL): Promise<Response> {
  const path = url.pathname;
  const m = req.method;
  const seg = path.split("/").filter(Boolean); // ["api", "tracks", "5", "audio"]

  if (path === "/ws") {
    if (server.upgrade(req, { data: {} })) return undefined as unknown as Response;
    return fail(400, "websocket upgrade required");
  }
  if (seg[0] !== "api") {
    if (m !== "GET" && m !== "HEAD") return fail(405, "method not allowed");
    const a = assets.get(path);
    if (!a) return fail(404, "not found");
    return new Response(m === "HEAD" ? null : ((await a.read()) as Uint8Array<ArrayBuffer>), { headers: { "content-type": a.type, "cache-control": "no-store" } });
  }

  const [, res, p1, p2] = seg;
  switch (res) {
    case "settings":
      if (m === "GET") return json(getSettings());
      if (m === "PUT") {
        let s;
        try { s = validateSettings(await req.json()); } catch (e) { return fail(400, errorMessage(e)); }
        putSettings(s);
        return json(s);
      }
      break;
    case "folders":
      if (!p1) {
        if (m === "GET") return json(listFolders());
        if (m === "POST") {
          const b = await body(req);
          if (typeof b.path !== "string" || !b.path) return fail(400, "path required");
          try { return json(addFolder(b.path)); } catch (e) { return fail(400, errorMessage(e)); }
        }
      } else if (p1 === "pick" && m === "POST") {
        let picked: string | null;
        try { picked = await pickFolder(); } catch (e) { return fail(409, errorMessage(e)); }
        if (!picked) return json(null);
        try { return json(addFolder(picked)); } catch (e) { return fail(400, errorMessage(e)); }
      } else if (m === "DELETE") {
        const id = idParam(p1);
        if (id === null) return fail(400, "bad id");
        if (!removeFolder(id)) return fail(404, "not found");
        return json({ ok: true });
      }
      break;
    case "replaygain":
      if (m === "GET") return json(replayGainStatus());
      if (m === "DELETE") { cancelMeasuring(); return json(replayGainStatus()); }
      if (m === "POST") { try { return json(startMeasuring()); } catch (e) { return fail(409, errorMessage(e)); } }
      break;
    case "scan":
      if (m === "POST") { void startScan(); return json(getScanStatus()); }
      break;
    case "tracks":
      if (!p1 && m === "GET") return json(listTracks());
      if (p1 && p2 === "gain" && m === "POST") { // the gain of a song, measured first if it has none
        const id = idParam(p1);
        if (id === null) return fail(400, "bad id");
        if (!resolveTrackFile(id)) return fail(404, "not found");
        try { return json(await measureTrack(id)); } catch (e) { return fail(500, errorMessage(e)); }
      }
      if (p1 && p2 === "profile" && m === "POST") { // the loudness lab's scan-ahead profile of a song, analysed first if it has none (cached)
        const id = idParam(p1);
        if (id === null) return fail(400, "bad id");
        if (!resolveTrackFile(id)) return fail(404, "not found");
        try { return json(await trackProfile(id)); } catch (e) { return fail(500, errorMessage(e)); }
      }
      if (p1 && (m === "GET" || m === "HEAD")) {
        const id = idParam(p1);
        if (id === null) return fail(400, "bad id");
        if (p2 === "audio") return serveAudio(req, id);
        if (p2 === "art") {
          const art = await getArt(id);
          if (!art) return fail(404, "no art");
          const size = Number(new URL(req.url).searchParams.get("size"));
          if (size === 96 || size === 512) {
            const t = await thumb(art, size);
            const h = { "content-type": "image/webp", "cache-control": "max-age=3600" };
            if (typeof t === "string") return new Response(Bun.file(t), { headers: h });
            if (t) return new Response(t as Uint8Array<ArrayBuffer>, { headers: h });
          }
          const headers = { "content-type": art.type, "cache-control": "max-age=3600" };
          if (art.file) return new Response(Bun.file(art.file), { headers });
          return new Response(art.bytes as Uint8Array<ArrayBuffer>, { headers });
        }
      }
      break;
    case "playlists":
      if (!p1) {
        if (m === "GET") return json(listPlaylists());
        if (m === "POST") {
          const b = await body(req);
          if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 200) return fail(400, "name required");
          return json(createPlaylist(b.name.trim()));
        }
      } else {
        const id = idParam(p1);
        if (id === null) return fail(400, "bad id");
        if (m === "PUT") {
          const b = await body(req);
          const patch: { name?: string; trackIds?: number[] } = {};
          if (b.name !== undefined) {
            if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 200) return fail(400, "bad name");
            patch.name = b.name.trim();
          }
          if (b.trackIds !== undefined) {
            if (!Array.isArray(b.trackIds) || b.trackIds.length > 100000 || !b.trackIds.every((x) => Number.isInteger(x))) return fail(400, "bad trackIds");
            patch.trackIds = b.trackIds as number[];
          }
          const p = updatePlaylist(id, patch);
          return p ? json(p) : fail(404, "not found");
        }
        if (m === "DELETE") return deletePlaylist(id) ? json({ ok: true }) : fail(404, "not found");
      }
      break;
    case "system-volume":
      if (m === "PUT") {
        const b = await body(req);
        if (typeof b?.scalar === "number") return setSystemVolumeScalar(b.scalar) ? json(getSystemVolume()) : fail(409, "the system volume cannot be set");
        if (typeof b?.db !== "number" || !Number.isFinite(b.db)) return fail(400, "db must be a number");
        return setSystemVolume(b.db) ? json(getSystemVolume()) : fail(409, "the system volume cannot be set");
      }
      break;
    case "global": // all system sound: forwarded to the helper (docs/next/GLOBAL.md)
      if (!p1) return globalLink.forwardGlobal(req, "/api/global");
      if (p1 === "table" && !p2) return globalLink.forwardGlobal(req, "/api/global/table");
      break;
    case "update":
      if (!p1) {
        if (m === "GET") return json(update.getUpdateStatus());
        if (m === "PUT") {
          const b = await body(req);
          try { update.setUpdateConfig(b); } catch (e) { return fail(400, errorMessage(e)); }
          return json(update.getUpdateStatus());
        }
      } else if (p1 === "check" && m === "POST") {
        if (!update.getUpdateStatus().supported) return fail(409, update.getUpdateStatus().reason ?? "updates are not available");
        update.checkNow();
        return json(update.getUpdateStatus());
      } else if (p1 === "install" && m === "POST") {
        if (!update.installNow()) return fail(409, "there is no update to install");
        return json(update.getUpdateStatus());
      } else if (p1 === "restart" && m === "POST") {
        if (!update.restartNow((): Promise<unknown> => server.stop(true))) return fail(409, "no update is installed yet");
        return json({ ok: true });
      }
      break;
    case "curves":
      if (!p1) {
        if (m === "GET") return json(listCurves());
        if (m === "POST") {
          const b = await body(req);
          if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 200) return fail(400, "name required");
          if (b.kind !== "iem" && b.kind !== "target") return fail(400, "kind must be iem or target");
          if (typeof b.text !== "string" || b.text.length > 5_000_000) return fail(400, "text required");
          try {
            const info = addCurve(b.name.trim(), b.kind, b.text);
            publish({ type: "curves" });
            return json(info);
          } catch (e) { return fail(400, errorMessage(e)); }
        }
      } else if (m === "GET") {
        const c = getCurve(decodeURIComponent(p1));
        return c ? json(c) : fail(404, "not found");
      }
      break;
    case "brir":
      if (!p1) {
        if (m === "GET") return json(brir.getBrir());
        if (m === "PUT") return json(brir.putBrirOptions(await body(req)));
        if (m === "DELETE") return json(brir.removeBrir());
        if (m === "POST") {
          try { return json(brir.setBrirFile(url.searchParams.get("name") ?? "", new Uint8Array(await req.arrayBuffer()))); } catch (e) { return fail(400, errorMessage(e)); }
        }
      } else if (p1 === "file" && m === "GET") {
        const f = brir.brirFile();
        return f ? new Response(f, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } }) : fail(404, "not found");
      }
      break;
  }
  return fail(res && ["settings", "folders", "replaygain", "scan", "tracks", "playlists", "curves", "update", "brir"].includes(res) ? 405 : 404, "not found");
}

const listen = () => Bun.serve<Record<string, never>>({
  hostname: HOST,
  port: PORT,
  maxRequestBodySize: 16 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);
    // Keep other websites out: Host must be us (DNS rebinding) and Origin must be us (CSRF, cross-site websockets).
    if (!isLocalHost(req.headers.get("host"), PORT) || !isLocalOrigin(req.headers.get("origin"), PORT) || req.headers.get("sec-fetch-site") === "cross-site") {
      return fail(403, "forbidden");
    }
    try {
      return await route(req, url);
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, "internal error");
    }
  },
  websocket: {
    open(ws) {
      sockets++;
      everConnected = true;
      if (quitTimer) { clearTimeout(quitTimer); quitTimer = null; }
      ws.subscribe("all");
      ws.send(JSON.stringify({ type: "windowsVolume", volume: getSystemVolume() } satisfies ServerMessage));
      ws.send(JSON.stringify({ type: "global", status: globalLink.globalStatus() } satisfies ServerMessage));
      ws.send(JSON.stringify({ type: "scan", status: getScanStatus() } satisfies ServerMessage));
      ws.send(JSON.stringify({ type: "update", status: update.getUpdateStatus() } satisfies ServerMessage));
    },
    close() {
      sockets = Math.max(0, sockets - 1);
      if (sockets === 0) armQuit(10_000);
    },
    message() {},
  },
});
// The old copy may still be letting go of the port for a moment after an update.
let server!: ReturnType<typeof listen>;
for (let tries = 0; !server; tries++) {
  try { server = listen(); } catch (e) {
    if (!UPDATED || (e as { code?: string }).code !== "EADDRINUSE" || tries >= 50) throw e;
    await Bun.sleep(200);
  }
}

console.log(`Dreepy on ${URL_BASE} (data: ${DATA_DIR})`);
onScanStatus((status) => publish({ type: "scan", status }));
startSystemVolume((volume) => publish({ type: "windowsVolume", volume }));
globalLink.startGlobalLink((status) => publish({ type: "global", status }));
update.onUpdateStatus((status) => publish({ type: "update", status }));
update.initUpdates();
void startScan();
if (!NO_WINDOW && !UPDATED) openWindow(URL_BASE, DATA_DIR); // after an update the open page reconnects by itself
if (autoQuit && process.platform === "win32") (await import("./window-icon")).keepWindowIcon("Dreepy");
armQuit(45_000); // the window has this long to connect for the first time
void everConnected;
