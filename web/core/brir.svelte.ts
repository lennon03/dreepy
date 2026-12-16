// BRIR stereo convolution: the file and options live on the server (/api/brir, desktop) or in IndexedDB (web); the audio chain does the convolving.
import { Engine } from "./engine";
import { engine } from "./store.svelte";
import { request } from "./http";
import { isWeb } from "./platform";
import { idb } from "./web/idb";

export const brir = $state({ name: null as string | null, enabled: false, gainDb: 0 });
let raw: ArrayBuffer | null = null;

const push = () => engine.setBrir(raw, brir.enabled, 0); // no trim: the level is set with the EQ preamp
const take = (s: { name: string | null; enabled: boolean; gainDb: number }) => { brir.name = s.name; brir.enabled = s.enabled; brir.gainDb = s.gainDb; };
const clampDb = (x: number) => Math.min(24, Math.max(-24, x));

// web: no server, so the file is kept in the browser (same rules as server/brir.ts)
const MAX_BYTES = 15 * 1024 * 1024;
async function webState(): Promise<{ name: string | null; enabled: boolean; gainDb: number }> {
  const [file, opts] = await Promise.all([idb.get<{ name: string; bytes: ArrayBuffer }>("brir", "file"), idb.get<{ enabled?: boolean; gainDb?: number }>("brir", "opts")]);
  return { name: file?.name ?? null, enabled: !!file && opts?.enabled === true, gainDb: typeof opts?.gainDb === "number" && Number.isFinite(opts.gainDb) ? clampDb(opts.gainDb) : 0 };
}

export async function loadBrir(): Promise<void> {
  if (isWeb) {
    take(await webState());
    raw = brir.name ? (await idb.get<{ bytes: ArrayBuffer }>("brir", "file"))?.bytes ?? null : null;
  } else {
    take(await request("GET", "/api/brir"));
    if (brir.name) raw = await (await fetch("/api/brir/file")).arrayBuffer();
  }
  await push();
}

/** Choose a WAV: checked here, then stored (server or browser) and switched on. */
export async function chooseBrir(file: File): Promise<void> {
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 44 || bytes.byteLength > MAX_BYTES) throw new Error("The file is empty or larger than 15 MB");
  await Engine.brirChannels(bytes); // throws if it is not audio we can use
  if (isWeb) {
    await idb.put("brir", { name: file.name.slice(0, 200) || "impulse.wav", bytes }, "file");
    await idb.put("brir", { enabled: true, gainDb: brir.gainDb }, "opts");
    take(await webState());
  } else {
    const res = await fetch(`/api/brir?name=${encodeURIComponent(file.name)}`, { method: "POST", body: bytes });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? "Could not store the file");
    take(j);
  }
  raw = bytes;
  await push();
}

export async function removeBrir(): Promise<void> {
  if (isWeb) { await idb.del("brir", "file"); await idb.put("brir", { enabled: false, gainDb: brir.gainDb }, "opts"); take(await webState()); }
  else take(await request("DELETE", "/api/brir"));
  raw = null;
  await push();
}

/** Switch on or off, or change the trim (dB). */
export async function setBrir(p: { enabled?: boolean; gainDb?: number }): Promise<void> {
  if (isWeb) {
    const cur = await webState();
    await idb.put("brir", { enabled: typeof p.enabled === "boolean" ? p.enabled && cur.name !== null : cur.enabled, gainDb: typeof p.gainDb === "number" && Number.isFinite(p.gainDb) ? clampDb(p.gainDb) : cur.gainDb }, "opts");
    take(await webState());
  } else take(await request("PUT", "/api/brir", p));
  await push();
}
