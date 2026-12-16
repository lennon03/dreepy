// The desktop app's link to the helper's global mode (all system sound, shared/global.ts): the helper (the Windows tray program, port 4478)
// does the work; this forwards the three routes to it and passes its status on to the page over the app's own /ws.
// The helper only answers an allowed Origin, so every request names the PWA's. Nothing here touches audio or files.
import { GLOBAL_MAX_BODY, parseGlobalTable, type GlobalStatus } from "../shared/global";
import { HELPER_PORT, HELPER_PWA_ORIGINS } from "../shared/helper";
import { embedded } from "./embedded.gen";
import { fail, json } from "./http-util";
import { join } from "node:path";

const port = () => Number(process.env.SEV_HELPER_PORT) || HELPER_PORT;
const ORIGIN = HELPER_PWA_ORIGINS[0]!;

let last: GlobalStatus | null = null;
export const globalStatus = (): GlobalStatus | null => last;

/** Keeps a WebSocket to the helper (retried: quickly once it was seen, else slowly) and reports its status; null when it is gone. */
export function startGlobalLink(on: (s: GlobalStatus | null) => void): void {
  let seen = false;
  const set = (s: GlobalStatus | null) => { last = s; on(s); };
  const connect = () => {
    let sock: WebSocket;
    try { sock = new WebSocket(`ws://127.0.0.1:${port()}/ws`, { headers: { origin: ORIGIN } } as unknown as string[]); } catch { return void setTimeout(connect, 15_000); }
    sock.onmessage = (ev) => {
      try {
        const m = JSON.parse(String(ev.data));
        if (m?.type === "global" && m.status) { seen = true; set(m.status as GlobalStatus); }
      } catch { /* ignore */ }
    };
    sock.onclose = () => {
      if (last) set(null);
      setTimeout(connect, seen ? 3_000 : 15_000);
    };
    sock.onerror = () => { try { sock.close(); } catch { /* gone */ } };
  };
  connect();
}

/** Linux: the app's own `--volume-helper` does global mode (EasyEffects). When the user turns it on and nothing answers on the port, start one,
 * detached so it goes on with the browser and this app closed. The AppImage's own path is used when there is one ($APPIMAGE). */
async function ensureLinuxHelper(): Promise<void> {
  const up = () => fetch(`http://127.0.0.1:${port()}/api/global`, { headers: { origin: ORIGIN }, signal: AbortSignal.timeout(800) }).then(() => true, () => false);
  if (process.platform !== "linux" || await up()) return;
  const cmd = embedded !== null ? [process.env.APPIMAGE || process.execPath, "--volume-helper"] : [process.execPath, "run", join(import.meta.dir, "main.ts"), "--volume-helper"];
  try { Bun.spawn(cmd, { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true }).unref(); } catch { return; }
  for (let i = 0; i < 12 && !(await up()); i++) await Bun.sleep(250);
}

/** GET /api/global, PUT /api/global and PUT /api/global/table, forwarded to the helper. 503: it is not running; 501: it has no such route (older). */
export async function forwardGlobal(req: Request, path: "/api/global" | "/api/global/table"): Promise<Response> {
  let body: string | undefined;
  if (req.method === "PUT") {
    body = await req.text();
    if (body.length > GLOBAL_MAX_BODY) return fail(413, "the table is too large");
    if (path === "/api/global/table") {
      let raw: unknown;
      try { raw = JSON.parse(body); } catch { return fail(400, "body must be JSON"); }
      const t = parseGlobalTable(raw);
      if (typeof t === "string") return fail(400, t);
    }
  } else if (req.method !== "GET") return fail(405, "method not allowed");
  if (path === "/api/global" && body && /"enabled"\s*:\s*true/.test(body)) await ensureLinuxHelper();
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${port()}${path}`, {
      method: req.method, headers: { origin: ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body, signal: AbortSignal.timeout(5000),
    });
  } catch { return fail(503, "The helper is not running."); }
  if (r.status === 404 || r.status === 405) return fail(501, "The helper needs an update.");
  const text = await r.text();
  if (r.ok) { try { const s = JSON.parse(text) as GlobalStatus; if (typeof s.supported === "boolean") last = s; } catch { /* keep */ } }
  return new Response(text, { status: r.status, headers: { "content-type": "application/json" } });
}
