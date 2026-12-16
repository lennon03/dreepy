// The extension's link to the volume helper (localhost): a WebSocket for the system volume, plus its HTTP routes.
import type { HelperStatus } from "../shared/extension";
import type { GlobalStatus } from "../shared/global";
import { HELPER_PORT } from "../shared/helper";
import type { ServerMessage, WindowsVolume } from "../shared/types";

const BASE = `127.0.0.1:${HELPER_PORT}`;

/** Connects while wanted and retries. `on(null)`: the helper is not there. Returns the closer. */
export function watchVolume(on: (v: WindowsVolume | null) => void, retryMs = 3000, onGlobal: (s: GlobalStatus | null) => void = () => {}): () => void {
  let sock: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const connect = () => {
    const s = new WebSocket(`ws://${BASE}/ws`);
    sock = s;
    s.onmessage = (ev) => {
      let m: ServerMessage;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === "windowsVolume") on(m.volume);
      else if (m.type === "global") onGlobal(m.status);
    };
    s.onclose = () => {
      if (closed) return;
      on(null);
      onGlobal(null);
      timer = setTimeout(connect, retryMs);
    };
  };
  connect();
  return () => { closed = true; if (timer) clearTimeout(timer); sock?.close(); };
}

export async function helperStatus(): Promise<HelperStatus | null> {
  try {
    const r = await fetch(`http://${BASE}/api/status`);
    return r.ok ? ((await r.json()) as HelperStatus) : null;
  } catch { return null; }
}

const put = async (path: string, body: unknown): Promise<boolean> => {
  try { return (await fetch(`http://${BASE}${path}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).ok; }
  catch { return false; }
};
export const setVolume = (body: { db: number } | { scalar: number }) => put("/api/system-volume", body);
export const setAutostart = (enabled: boolean) => put("/api/autostart", { enabled });

/** One of the helper's global routes (see GLOBAL_PATHS): its HTTP status (0 when nothing answered) and JSON body. */
export async function globalCall(method: "GET" | "PUT", path: string, body?: unknown): Promise<{ http: number; data?: unknown }> {
  try {
    const r = await fetch(`http://${BASE}${path}`, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    let data: unknown;
    try { data = await r.json(); } catch { /* no body */ }
    return { http: r.status, data };
  } catch { return { http: 0 }; }
}
