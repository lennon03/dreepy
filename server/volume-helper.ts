// The helper (`server/main.ts`): serves the system volume on localhost, for the web version (PWA) and the extension, which cannot read it. Safety: the volume is set only on Windows, only by PUT /api/system-volume (the Gain feature).
import type { ServerMessage } from "../shared/types";
import { IR_MAX_BODY } from "../shared/convolution";
import { LIVE_MAX_BYTES, type OutputCommand } from "../shared/output";
import { createOutput, SONG_MAX } from "./output";
import { GLOBAL_MAX_BODY, parseGlobalTable, type GlobalOutput, type GlobalPatch, type GlobalStatus } from "../shared/global";
import { homedir } from "node:os";
import { join } from "node:path";
import { HELPER_PORT, helperOriginAllowed } from "../shared/helper";
import { fail, isLocalHost, json } from "./http-util";
import { DATA_DIR } from "./config";
import { getSystemVolume, setSystemVolume, setSystemVolumeScalar, startSystemVolume } from "./system-volume";

const HOST = "127.0.0.1";
const SMALL_BODY = 1024;

const UNSUPPORTED: GlobalStatus = {
  supported: false, backend: null, enabled: false, loudness: true, eq: true, active: false,
  problem: "All system sound needs Windows with Equalizer APO, or Linux with EasyEffects.", lufs: null, correctionDb: 0, gainDb: 0, peakDb: null,
};

/** Extra allowed origins from `--allow-origin=<origin>` (repeatable) and the env var DREEPY_HELPER_ORIGINS (comma separated). */
export function extraOrigins(argv: string[], env: Record<string, string | undefined>): string[] {
  const fromFlags = argv.filter((a) => a.startsWith("--allow-origin=")).map((a) => a.slice("--allow-origin=".length));
  return [...fromFlags, ...(env.DREEPY_HELPER_ORIGINS ?? "").split(",")].map((s) => s.trim()).filter(Boolean);
}

export async function runVolumeHelper(argv: string[], env: Record<string, string | undefined>): Promise<void> {
  const port = Number(env.SEV_HELPER_PORT) || HELPER_PORT;
  const extra = extraOrigins(argv, env);
  // Global mode: Linux only (EasyEffects); on other systems the routes answer supported:false
  let ctl: import("./global-linux").GlobalController | null = null;
  if (process.platform === "linux") {
    const { GlobalController } = await import("./global-linux");
    const { socketPath, unixTransport } = await import("./easyeffects");
    const { startCapture } = await import("./linux-capture");
    const { statSync } = await import("node:fs");
    const sock = socketPath(env);
    ctl = new GlobalController({
      dataDir: DATA_DIR,
      transport: sock ? unixTransport(sock) : null,
      socketId: () => { try { const st = sock ? statSync(sock) : null; return st ? `${st.ino}:${st.ctimeMs}` : null; } catch { return null; } },
      capture: startCapture,
      volumeDb: () => getSystemVolume().db,
      irDir: join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "easyeffects", "irs"),
    });
  }
  const globalStatus = (): GlobalStatus => ctl?.status() ?? UNSUPPORTED;
  const globalMsg = () => JSON.stringify({ type: "global", status: globalStatus() });
  const msg = () => JSON.stringify({ type: "windowsVolume", volume: getSystemVolume() } satisfies ServerMessage);

  // CORS for an allowed origin; Private Network Access: an https page may reach localhost when the (pre)flight says so.
  const cors = (origin: string): Record<string, string> => ({
    "access-control-allow-origin": origin,
    "access-control-allow-private-network": "true",
    "access-control-allow-methods": "GET, PUT, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  });
  const withCors = (r: Response, origin: string) => { for (const [k, v] of Object.entries(cors(origin))) r.headers.set(k, v); return r; };

  // bit-perfect playback; `client` is set on the sockets of a page that plays through it
  const output = createOutput({ dataDir: DATA_DIR, env, platform: process.platform, publish: (m) => server.publish("output", m) });
  const clients = new Map<string, number>(); // open sockets per page

  let server: ReturnType<typeof Bun.serve<{ client: string | null }>>;
  try {
    server = Bun.serve<{ client: string | null }>({
      hostname: HOST,
      port,
      maxRequestBodySize: SONG_MAX, // for PUT /api/output/song only: the other routes are held to their own limits below
      async fetch(req, srv) {
        const origin = req.headers.get("origin");
        // Host must be us (DNS rebinding); Origin must be listed (other websites stay out).
        if (!isLocalHost(req.headers.get("host"), port) || !helperOriginAllowed(origin, extra)) return fail(403, "forbidden");
        const o = origin!;
        const url = new URL(req.url), path = url.pathname;
        if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
        if (path === "/ws" || path === "/ws/output") {
          const client = path === "/ws/output" ? (url.searchParams.get("client") ?? "").slice(0, 64) : null;
          if (srv.upgrade(req, { data: { client } })) return undefined as unknown as Response;
          return withCors(fail(400, "websocket upgrade required"), o);
        }
        if (path === "/api/global" && req.method === "GET") return withCors(json(globalStatus()), o);
        if (path === "/api/global/output" && req.method === "GET") return withCors(json(ctl?.output() ?? { backend: null, on: false, secondsAgo: null, pregain: null, filters: [], convolution: null, texts: [] } satisfies GlobalOutput), o);
        if (path === "/api/global" && req.method === "PUT") {
          const b = await readJson(req, SMALL_BODY);
          if (typeof b === "string" || Array.isArray(b)) return withCors(fail(400, typeof b === "string" ? b : "body must be an object"), o);
          const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
          if (ctl) await ctl.set({ enabled: bool(b.enabled), loudness: bool(b.loudness), eq: bool(b.eq), convolution: b.convolution as GlobalPatch["convolution"], convolutionHold: bool(b.convolutionHold) });
          return withCors(json(globalStatus()), o);
        }
        if (path === "/api/global/table" && req.method === "PUT") {
          const b = await readJson(req, GLOBAL_MAX_BODY);
          if (typeof b === "string") return withCors(fail(400, b), o);
          const error = ctl ? ctl.setTable(b) : typeof parseGlobalTable(b) === "string" ? (parseGlobalTable(b) as string) : null;
          return withCors(error ? fail(400, error) : json(globalStatus()), o);
        }
        if (path === "/api/global/convolution" && req.method === "PUT") {
          const b = await readJson(req, IR_MAX_BODY);
          const error = typeof b === "string" ? b : ctl ? ctl.storeIr(b) : null;
          return withCors(error ? fail(400, error) : json(globalStatus()), o);
        }
        if (path === "/api/system-volume" && req.method === "PUT") {
          const b = await readJson(req, SMALL_BODY);
          if (typeof b === "string" || Array.isArray(b)) return withCors(fail(400, typeof b === "string" ? b : "body must be an object"), o);
          let ok: boolean;
          if (typeof b.scalar === "number" && Number.isFinite(b.scalar)) ok = setSystemVolumeScalar(b.scalar);
          else if (typeof b.db === "number" && Number.isFinite(b.db)) ok = setSystemVolume(b.db);
          else return withCors(fail(400, "db or scalar must be a number"), o);
          return withCors(ok ? json(getSystemVolume()) : fail(409, "the system volume cannot be set"), o);
        }
        if (path === "/api/output" && req.method === "GET") return withCors(json(await output.info()), o);
        if (path === "/api/output" && req.method === "PUT") {
          const b = await readJson(req, SMALL_BODY);
          const error = typeof b === "string" || Array.isArray(b) ? "body must be an object" : await output.command(b as unknown as OutputCommand);
          return withCors(error ? fail(400, error) : json({}), o);
        }
        if (path === "/api/output/song" && req.method === "PUT") {
          const error = await output.load(req, url.searchParams);
          return withCors(error ? fail(400, error) : json({}), o);
        }
        return withCors(fail(404, "not found"), o);
      },
      websocket: {
        open(ws) {
          const { client } = ws.data;
          if (client === null) { ws.subscribe("volume"); ws.send(msg()); ws.send(globalMsg()); return; }
          clients.set(client, (clients.get(client) ?? 0) + 1);
          ws.subscribe("output");
        },
        maxPayloadLength: LIVE_MAX_BYTES,
        // only the output's sockets say anything: live sound (Direct to DAC). The upgrade has passed the Host and Origin checks.
        message(ws, message) { if (ws.data.client !== null) output.live(ws.data.client, message); },
        close(ws) {
          const { client } = ws.data;
          if (client === null) return;
          const left = (clients.get(client) ?? 1) - 1;
          if (left > 0) clients.set(client, left);
          else { clients.delete(client); output.left(client); }
        },
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") process.exit(0); // another helper is already running
    throw e;
  }
  startSystemVolume(() => server.publish("volume", msg()));
  if (ctl) {
    // the status of global mode, when it changed and at most twice a second
    let lastMsg = "";
    setInterval(() => { const m = globalMsg(); if (m !== lastMsg) { lastMsg = m; server.publish("volume", m); } }, 500);
    await ctl.start();
    // the EQ goes flat on a signal and on an unhandled error (a normal exit has no async step: the signal path is the exit path)
    const quit = (code: number) => () => { void ctl!.shutdown().finally(() => process.exit(code)); };
    process.on("SIGINT", quit(0));
    process.on("SIGTERM", quit(0));
    process.on("SIGHUP", quit(0));
    process.on("uncaughtException", (e) => { console.error(e); quit(1)(); });
  }
  console.log(`Dreepy volume helper on ws://${HOST}:${port}/ws`);
}

/** The JSON body of a request, at most `limit` bytes; a sentence when it is not fine. */
async function readJson(req: Request, limit: number): Promise<Record<string, unknown> | unknown[] | string> {
  if (Number(req.headers.get("content-length") ?? 0) > limit) return "body too large";
  const text = await req.text();
  if (text.length > limit) return "body too large";
  try {
    const b = JSON.parse(text) as unknown;
    return typeof b === "object" && b !== null ? (b as Record<string, unknown>) : "body must be an object";
  } catch { return "body must be JSON"; }
}
