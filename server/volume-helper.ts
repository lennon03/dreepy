// `Dreepy --volume-helper`: serves only the system volume on localhost, for the web version (PWA) and the extension, which cannot read it.
// No window, no library, no main server. Safety: the volume is set only on Windows, only by PUT /api/system-volume (the Gain feature).
import type { ServerMessage } from "../shared/types";
import { HELPER_PORT, helperOriginAllowed } from "../shared/helper";
import { fail, isLocalHost, json } from "./http-util";
import { getSystemVolume, setSystemVolume, setSystemVolumeScalar, startSystemVolume } from "./system-volume";

const HOST = "127.0.0.1";

/** Extra allowed origins from `--allow-origin=<origin>` (repeatable) and the env var DREEPY_HELPER_ORIGINS (comma separated). */
export function extraOrigins(argv: string[], env: Record<string, string | undefined>): string[] {
  const fromFlags = argv.filter((a) => a.startsWith("--allow-origin=")).map((a) => a.slice("--allow-origin=".length));
  return [...fromFlags, ...(env.DREEPY_HELPER_ORIGINS ?? "").split(",")].map((s) => s.trim()).filter(Boolean);
}

export async function runVolumeHelper(argv: string[], env: Record<string, string | undefined>): Promise<void> {
  const port = Number(env.SEV_HELPER_PORT) || HELPER_PORT;
  const extra = extraOrigins(argv, env);
  const msg = () => JSON.stringify({ type: "windowsVolume", volume: getSystemVolume() } satisfies ServerMessage);

  // CORS for an allowed origin; Private Network Access: an https page may reach localhost when the (pre)flight says so.
  const cors = (origin: string): Record<string, string> => ({
    "access-control-allow-origin": origin,
    "access-control-allow-private-network": "true",
    "access-control-allow-methods": "PUT, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  });
  const withCors = (r: Response, origin: string) => { for (const [k, v] of Object.entries(cors(origin))) r.headers.set(k, v); return r; };

  let server: ReturnType<typeof Bun.serve<Record<string, never>>>;
  try {
    server = Bun.serve<Record<string, never>>({
      hostname: HOST,
      port,
      maxRequestBodySize: 1024,
      async fetch(req, srv) {
        const origin = req.headers.get("origin");
        // Host must be us (DNS rebinding); Origin must be listed (other websites stay out).
        if (!isLocalHost(req.headers.get("host"), port) || !helperOriginAllowed(origin, extra)) return fail(403, "forbidden");
        const o = origin!;
        const path = new URL(req.url).pathname;
        if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
        if (path === "/ws") {
          if (srv.upgrade(req, { data: {} })) return undefined as unknown as Response;
          return withCors(fail(400, "websocket upgrade required"), o);
        }
        if (path === "/api/system-volume" && req.method === "PUT") {
          let b: Record<string, unknown>;
          try { b = (await req.json()) as Record<string, unknown>; } catch { return withCors(fail(400, "body must be JSON"), o); }
          if (typeof b !== "object" || b === null) return withCors(fail(400, "body must be an object"), o);
          let ok: boolean;
          if (typeof b.scalar === "number" && Number.isFinite(b.scalar)) ok = setSystemVolumeScalar(b.scalar);
          else if (typeof b.db === "number" && Number.isFinite(b.db)) ok = setSystemVolume(b.db);
          else return withCors(fail(400, "db or scalar must be a number"), o);
          return withCors(ok ? json(getSystemVolume()) : fail(409, "the system volume cannot be set"), o);
        }
        return withCors(fail(404, "not found"), o);
      },
      websocket: {
        open(ws) { ws.subscribe("volume"); ws.send(msg()); },
        message() {},
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") process.exit(0); // another helper is already running
    throw e;
  }
  startSystemVolume(() => server.publish("volume", msg()));
  console.log(`Dreepy volume helper on ws://${HOST}:${port}/ws`);
}
