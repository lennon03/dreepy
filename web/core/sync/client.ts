// The computer's side of the connection to the phone's server (android/.../sync/SyncServer.java).

export const PHONE_PORT = 47800;

export type Trouble = "code" | "locked" | "unreachable" | "permission" | "server" | "cancelled";
export class SyncError extends Error {
  constructor(readonly trouble: Trouble, message: string) { super(message); this.name = "SyncError"; }
}

/** "192.168.1.20" or with a port, as the phone shows it. Only addresses of the own network. */
export function parseAddress(text: string): string | null {
  const m = text.trim().replace(/^http:\/\//i, "").replace(/\/+$/, "").match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/);
  if (!m) return null;
  const [a, b, c, d] = m.slice(1, 5).map(Number) as [number, number, number, number], port = Number(m[5] ?? PHONE_PORT);
  const local = a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
  return local && Math.max(a, b, c, d) < 256 && port > 0 && port < 65536 ? `${a}.${b}.${c}.${d}:${port}` : null;
}

/** Whether this browser was told not to let the page reach the local network. */
async function refused(): Promise<boolean> {
  for (const name of ["local-network-access", "local-network", "loopback-network"]) {
    try { if ((await navigator.permissions.query({ name: name as PermissionName })).state === "denied") return true; } catch {} // a name this browser does not know
  }
  return false;
}

export function phoneClient(address: string, code: string, signal?: AbortSignal) {
  async function call(path: string, init: RequestInit = {}, timeoutMs = 0): Promise<Response> {
    const signals = [signal, timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined].filter((s) => s !== undefined);
    let res: Response;
    try {
      // targetAddressSpace: an https page may then ask the browser to reach an http server on the local network
      res = await fetch(`http://${address}${path}`, { ...init, headers: { "x-dreepy-code": code }, cache: "no-store", ...(signals.length ? { signal: AbortSignal.any(signals) } : {}), targetAddressSpace: "local" } as RequestInit);
    } catch (e) {
      if (signal?.aborted) throw new SyncError("cancelled", "Cancelled.");
      if (await refused()) throw new SyncError("permission", "This browser does not let the page reach your local network. Allow it in the site settings (the icon left of the address), then try again.");
      throw new SyncError("unreachable", "Could not reach the phone. Check that the Sync screen is open, that the address is right and that both are on the same Wi-Fi. Guest and office Wi-Fi often keep devices from seeing each other.");
    }
    if (res.ok) return res;
    if (res.status === 401) throw new SyncError("code", "Wrong code. Use the one the phone shows now.");
    if (res.status === 429) throw new SyncError("locked", "Too many wrong codes. The phone shows a new one: wait half a minute, then enter it.");
    const why = await res.json().then((j) => String(j.error), () => `the phone answered ${res.status}`);
    throw new SyncError("server", why);
  }
  const at = (path: string, replace?: boolean) => `/v1/file?path=${encodeURIComponent(path)}${replace ? "&replace=1" : ""}`;
  return {
    hello: async () => (await call("/v1/hello", {}, 15_000)).json() as Promise<{ app: string; v: number; writable: boolean }>,
    app: async <T>(name: "manifest" | "prints" | "apply", body: unknown = {}): Promise<T> => (await call(`/v1/app/${name}`, { method: "POST", body: JSON.stringify(body) })).json() as Promise<T>,
    get: (path: string) => call(at(path)),
    put: async (path: string, file: Blob, replace: boolean) => { await call(at(path, replace), { method: "PUT", body: file }); },
  };
}
export type PhoneClient = ReturnType<typeof phoneClient>;
