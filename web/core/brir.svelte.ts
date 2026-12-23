// BRIR stereo convolution: the file and options live in IndexedDB; the audio chain does the convolving.
import { Engine } from "./engine";
import { app, engine } from "./store.svelte";
import { idb } from "./web/idb";

export const brir = $state({ name: null as string | null, enabled: false, gainDb: 0 });
let raw: ArrayBuffer | null = null;
export const brirFile = (): ArrayBuffer | null => raw;

/** What is applied, here and on the whole computer: the stored choice, but nothing while it is still to be switched off (Settings.roomOff). */
export const brirOn = (): boolean => brir.enabled && !app.settings.roomOff;
const push = () => {
  app.convolving = brirOn() && raw !== null;
  return engine.setBrir(raw, brirOn(), 0); // no trim: the level is set with the EQ preamp
};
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
  await dropRoom();
}

// One after another: with two quick choices the last one stays, and a switch in between reads what is really stored.
let last: Promise<unknown> = Promise.resolve();
const inTurn = (run: () => Promise<void>): Promise<void> => { const p = last.then(run); last = p.catch(() => {}); return p; };

/** Settings that had all effects off: the room file is switched off, once. */
export const dropRoom = (): Promise<void> => inTurn(async () => {
  if (!app.settings.roomOff) return;
  const cur = await webState();
  await idb.put("brir", { enabled: false, gainDb: cur.gainDb }, "opts");
  take(await webState());
  delete app.settings.roomOff;
  await push();
});

/** Choose a WAV: checked here, then stored and switched on. When either fails, the old one stays. */
export const chooseBrir = (file: File): Promise<void> => inTurn(async () => {
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 44 || bytes.byteLength > MAX_BYTES) throw new Error("The file is empty or larger than 15 MB");
  await Engine.brirChannels(bytes); // throws if it is not audio we can use
  await idb.putAll("brir", [["file", { name: file.name.slice(0, 200) || "impulse.wav", bytes }], ["opts", { enabled: true, gainDb: brir.gainDb }]])
    .catch(() => { throw new Error("There is no room to keep this file. Free some space and try again."); });
  delete app.settings.roomOff; // a new file is a new choice
  raw = bytes; // before the state: what follows the state reads it
  brir.name = null; // the same name may be another file
  take(await webState());
  await push();
});

export const removeBrir = (): Promise<void> => inTurn(async () => {
  await idb.del("brir", "file");
  await idb.put("brir", { enabled: false, gainDb: brir.gainDb }, "opts");
  take(await webState());
  raw = null;
  await push();
});

/** Switch on or off, or change the trim (dB). */
export const setBrir = (p: { enabled?: boolean; gainDb?: number }): Promise<void> => inTurn(async () => {
  const cur = await webState();
  if (p.enabled) delete app.settings.roomOff;
  await idb.put("brir", { enabled: typeof p.enabled === "boolean" ? p.enabled && cur.name !== null : cur.enabled, gainDb: typeof p.gainDb === "number" && Number.isFinite(p.gainDb) ? clampDb(p.gainDb) : cur.gainDb }, "opts");
  take(await webState());
  await push();
});
