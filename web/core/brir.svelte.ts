// BRIR stereo convolution: the file and options live on the server (/api/brir); the audio chain does the convolving.
import { Engine } from "./engine";
import { engine } from "./store.svelte";
import { request } from "./http";

export const brir = $state({ name: null as string | null, enabled: false, gainDb: 0 });
let raw: ArrayBuffer | null = null;

const push = () => engine.setBrir(raw, brir.enabled, 0); // no trim: the level is set with the EQ preamp
const take = (s: { name: string | null; enabled: boolean; gainDb: number }) => { brir.name = s.name; brir.enabled = s.enabled; brir.gainDb = s.gainDb; };

export async function loadBrir(): Promise<void> {
  take(await request("GET", "/api/brir"));
  if (brir.name) raw = await (await fetch("/api/brir/file")).arrayBuffer();
  await push();
}

/** Choose a WAV: checked here, then stored on the server and switched on. */
export async function chooseBrir(file: File): Promise<void> {
  const bytes = await file.arrayBuffer();
  await Engine.brirChannels(bytes); // throws if it is not audio we can use
  const res = await fetch(`/api/brir?name=${encodeURIComponent(file.name)}`, { method: "POST", body: bytes });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error ?? "Could not store the file");
  take(j);
  raw = bytes;
  await push();
}

export async function removeBrir(): Promise<void> {
  take(await request("DELETE", "/api/brir"));
  raw = null;
  await push();
}

/** Switch on or off, or change the trim (dB). */
export async function setBrir(p: { enabled?: boolean; gainDb?: number }): Promise<void> {
  take(await request("PUT", "/api/brir", p));
  await push();
}
