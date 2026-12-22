// BRIR stereo convolution: the file and options live in IndexedDB; the audio chain does the convolving.
import { Engine } from "./engine";
import { engine } from "./store.svelte";
import { idb } from "./web/idb";

export const brir = $state({ name: null as string | null, enabled: false, gainDb: 0 });
let raw: ArrayBuffer | null = null;
export const brirFile = (): ArrayBuffer | null => raw;

const push = () => engine.setBrir(raw, brir.enabled, 0); // no trim: the level is set with the EQ preamp
const take = (s: { name: string | null; enabled: boolean; gainDb: number }) => { brir.name = s.name; brir.enabled = s.enabled; brir.gainDb = s.gainDb; };
const clampDb = (x: number) => Math.min(24, Math.max(-24, x));

const MAX_BYTES = 15 * 1024 * 1024;
async function webState(): Promise<{ name: string | null; enabled: boolean; gainDb: number }> {
  const [file, opts] = await Promise.all([idb.get<{ name: string; bytes: ArrayBuffer }>("brir", "file"), idb.get<{ enabled?: boolean; gainDb?: number }>("brir", "opts")]);
  return { name: file?.name ?? null, enabled: !!file && opts?.enabled === true, gainDb: typeof opts?.gainDb === "number" && Number.isFinite(opts.gainDb) ? clampDb(opts.gainDb) : 0 };
}

export async function loadBrir(): Promise<void> {
  take(await webState());
  raw = brir.name ? (await idb.get<{ bytes: ArrayBuffer }>("brir", "file"))?.bytes ?? null : null;
  await push();
}

/** Choose a WAV: checked here, then stored and switched on. */
export async function chooseBrir(file: File): Promise<void> {
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 44 || bytes.byteLength > MAX_BYTES) throw new Error("The file is empty or larger than 15 MB");
  await Engine.brirChannels(bytes); // throws if it is not audio we can use
  await idb.put("brir", { name: file.name.slice(0, 200) || "impulse.wav", bytes }, "file");
  await idb.put("brir", { enabled: true, gainDb: brir.gainDb }, "opts");
  raw = bytes; // before the state: what follows the state reads it
  brir.name = null; // the same name may be another file
  take(await webState());
  await push();
}

export async function removeBrir(): Promise<void> {
  await idb.del("brir", "file");
  await idb.put("brir", { enabled: false, gainDb: brir.gainDb }, "opts");
  take(await webState());
  raw = null;
  await push();
}

/** Switch on or off, or change the trim (dB). */
export async function setBrir(p: { enabled?: boolean; gainDb?: number }): Promise<void> {
  const cur = await webState();
  await idb.put("brir", { enabled: typeof p.enabled === "boolean" ? p.enabled && cur.name !== null : cur.enabled, gainDb: typeof p.gainDb === "number" && Number.isFinite(p.gainDb) ? clampDb(p.gainDb) : cur.gainDb }, "opts");
  take(await webState());
  await push();
}
