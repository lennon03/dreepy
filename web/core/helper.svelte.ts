// The web version's link to the volume helper (`Dreepy --volume-helper`, ARCHITECTURE.md): the system volume over a localhost WebSocket.
// The helper may come and go: the link is retried quietly and slowly, and on focus. Without it nothing changes.
import type { ServerMessage } from "../../shared/types";
import { HELPER_PORT } from "../../shared/helper";

/** `connected` is reactive: `features.systemVolume` follows it on the web. */
export const helper = $state({ connected: false });

const BASE = `127.0.0.1:${HELPER_PORT}`;
const FAST = 5_000, SLOW = 30_000; // retry delay: while the helper was seen this session / when it never answered

let started = false;
export function startHelper(on: (m: ServerMessage) => void): void {
  if (started) return;
  started = true;
  let sock: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let delay = SLOW;
  const later = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(connect, ms); };
  const connect = () => {
    timer = null;
    if (sock || document.visibilityState === "hidden") return later(delay); // a hidden page waits
    let s: WebSocket;
    try { s = new WebSocket(`ws://${BASE}/ws`); } catch { return later(delay); }
    sock = s;
    s.onopen = () => { delay = FAST; };
    s.onmessage = (ev) => {
      let m: ServerMessage;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type !== "windowsVolume") return;
      helper.connected = true;
      on(m);
    };
    s.onclose = () => {
      sock = null;
      if (helper.connected) {
        helper.connected = false;
        on({ type: "windowsVolume", volume: { available: false, db: 0, scalar: 0, muted: false, minDb: -60, maxDb: 0 } });
      }
      later(delay);
    };
    s.onerror = () => { try { s.close(); } catch {} };
  };
  const wake = () => { if (!sock && document.visibilityState !== "hidden") later(0); };
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  connect();
}

/** Sets the Windows volume through the helper (the same body as the desktop's PUT /api/system-volume). */
export async function helperPutVolume(body: { db: number } | { scalar: number }): Promise<void> {
  if (!helper.connected) throw new Error("the volume helper is not running");
  const r = await fetch(`http://${BASE}/api/system-volume`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("the system volume cannot be set");
}
