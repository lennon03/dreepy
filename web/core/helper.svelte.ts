// The web version's link to the volume helper (helper/, or `Dreepy --volume-helper`): the system volume and the helper's switches.
// With the Chrome extension it goes through the extension (no local-network question from the browser); else straight to the
// helper on localhost, but only for someone who asked for it or has used it: reaching localhost can make the browser ask a question,
// which a music player alone must not do. The helper may come and go: the link is retried quietly and slowly, and on focus.
import { EXTENSION_ID, VOLUME_PORT, type BridgeMessage, type BridgeRequest, type GlobalPath, type HelperStatus } from "../../shared/extension";
import { globalReply, outputReply, type GlobalOutput, type GlobalReply } from "../../shared/global";
import { HELPER_PORT } from "../../shared/helper";
import type { ServerMessage, WindowsVolume } from "../../shared/types";
import { extensionRuntime, type Port } from "./extension-link";
import { systemVolumeSeen } from "./mode.svelte";

/** `connected` is reactive: `features.systemVolume` follows it on the web. */
export const helper = $state({ connected: false, via: null as "extension" | "direct" | null });

const BASE = `127.0.0.1:${HELPER_PORT}`;
const FAST = 5_000, SLOW = 30_000; // retry delay: while the helper was seen this session / when it never answered
const GONE: WindowsVolume = { available: false, db: 0, scalar: 0, muted: false, minDb: -60, maxDb: 0 };

/** The helper has worked in this browser before: the gear specs the user set are kept while it is briefly away. */
export const helperSeen = (): boolean => { try { return localStorage.getItem("dreepy.helperSeen") === "1"; } catch { return false; } };

const WANTED = "dreepy.helperWanted";
const directAllowed = (): boolean => { try { return helperSeen() || localStorage.getItem(WANTED) === "1"; } catch { return false; } };

/** The user asked for the helper (Loudness, bit-perfect): connect now, and on later visits. */
export function useHelper(): void {
  try { localStorage.setItem(WANTED, "1"); } catch {}
  delay = FAST;
  if (started) later(500);
}

let started = false;
let emit: (m: ServerMessage) => void = () => {};
let port: Port | null = null;
let sock: WebSocket | null = null;
let delay = SLOW;
let timer: ReturnType<typeof setTimeout> | null = null;
let ids = 0;
const waiting = new Map<number, (r: Extract<BridgeMessage, { type: "reply" }> | null) => void>();

function got(volume: WindowsVolume, via: "extension" | "direct") {
  helper.connected = true;
  helper.via = via;
  delay = FAST;
  try { localStorage.setItem("dreepy.helperSeen", "1"); } catch {}
  systemVolumeSeen(volume.available);
  emit({ type: "windowsVolume", volume });
}
function lost() {
  if (!helper.connected) return;
  helper.connected = false;
  helper.via = null;
  systemVolumeSeen(false);
  emit({ type: "windowsVolume", volume: GONE });
  emit({ type: "global", status: null });
}
const later = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(connect, ms); };

/** false: there is no extension to ask. A missing or older one disconnects at once, and the direct link takes over. */
function bridge(): boolean {
  const rt = extensionRuntime();
  if (!rt?.connect) return false;
  let p: Port;
  try { p = rt.connect(EXTENSION_ID, { name: VOLUME_PORT }); } catch { return false; }
  port = p;
  let answered = false;
  const ping = setInterval(() => { try { p.postMessage({ type: "ping" } satisfies BridgeRequest); } catch {} }, 20_000);
  p.onMessage.addListener((raw) => {
    const m = raw as BridgeMessage;
    answered = true;
    if (m.type === "windowsVolume") got(m.volume, "extension");
    else if (m.type === "global") emit(m);
    else if (m.type === "helper") lost();
    else { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  });
  p.onDisconnect.addListener(() => {
    void rt.lastError;
    clearInterval(ping);
    port = null;
    for (const done of waiting.values()) done(null);
    waiting.clear();
    lost();
    if (answered) later(1_000); // the extension's worker restarted
    else direct();
  });
  return true;
}

function direct() {
  if (sock || port || !directAllowed()) return;
  let s: WebSocket;
  try { s = new WebSocket(`ws://${BASE}/ws`); } catch { return later(delay); }
  sock = s;
  s.onmessage = (ev) => {
    let m: ServerMessage;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === "windowsVolume") got(m.volume, "direct");
    else if (m.type === "global") emit(m);
  };
  s.onclose = () => { sock = null; if (!port) { lost(); later(delay); } };
  s.onerror = () => { try { s.close(); } catch {} };
}

function connect() {
  timer = null;
  if (port || sock) return;
  if (document.visibilityState === "hidden") return later(delay); // a hidden page waits
  if (!bridge()) direct();
}

export function startHelper(on: (m: ServerMessage) => void): void {
  if (started) return;
  started = true;
  emit = on;
  const wake = () => { if (!port && !sock && document.visibilityState !== "hidden") later(0); };
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  connect();
}

type Ask = { type: "set"; body: { db: number } | { scalar: number } } | { type: "status" } | { type: "autostart"; on: boolean }
  | { type: "global"; method: "GET" | "PUT"; path: GlobalPath; body?: unknown };
function ask(req: Ask): Promise<Extract<BridgeMessage, { type: "reply" }> | null> {
  const p = port;
  if (!p) return Promise.resolve(null);
  const id = ++ids;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(null); }, req.type === "global" && req.path === "/api/global/convolution" ? 60_000 : 5_000);
    p.postMessage({ ...req, id });
  });
}

const put = (path: string, body: unknown) =>
  fetch(`http://${BASE}${path}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Sets the Windows volume through the helper (PUT /api/system-volume). */
export async function helperPutVolume(body: { db: number } | { scalar: number }): Promise<void> {
  if (!helper.connected) throw new Error("the volume helper is not running");
  const ok = helper.via === "extension" ? (await ask({ type: "set", body }))?.ok : (await put("/api/system-volume", body)).ok;
  if (!ok) throw new Error("the system volume cannot be set");
}

/** null: not running, or the older `Dreepy --volume-helper`, which has no switches. */
export async function helperInfo(): Promise<HelperStatus | null> {
  if (!helper.connected) return null;
  if (helper.via === "extension") return (await ask({ type: "status" }))?.status ?? null;
  try {
    const r = await fetch(`http://${BASE}/api/status`);
    return r.ok ? ((await r.json()) as HelperStatus) : null;
  } catch { return null; }
}

export async function helperAutostart(on: boolean): Promise<boolean> {
  if (helper.via === "extension") return !!(await ask({ type: "autostart", on }))?.ok;
  try { return (await put("/api/autostart", { enabled: on })).ok; } catch { return false; }
}

/** One of the helper's global routes (all system sound), through the extension or straight. Never throws. */
export async function helperGlobal(method: "GET" | "PUT", path: GlobalPath, body?: unknown): Promise<GlobalReply> {
  const r = await askGlobal(method, path, body);
  return globalReply(r.http, r.data);
}
/** What the helper last gave the EQ software. */
export async function helperOutput(): Promise<GlobalOutput | "none" | "old"> {
  const r = await askGlobal("GET", "/api/global/output");
  return outputReply(r.http, r.data);
}
async function askGlobal(method: "GET" | "PUT", path: GlobalPath, body?: unknown): Promise<{ http: number; data: unknown }> {
  if (!helper.connected) return { http: 0, data: null };
  if (helper.via === "extension") {
    const r = await ask({ type: "global", method, path, body });
    return { http: r?.http ?? 0, data: r?.data ?? null };
  }
  try {
    const r = await fetch(`http://${BASE}${path}`, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { http: r.status, data: await r.json().catch(() => null) };
  } catch { return { http: 0, data: null }; }
}
