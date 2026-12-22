// The player's impulse response on the whole computer too (shared/convolution.ts): sent to the helper when it does not have it, switched
// with the player's own switch and "All effects", and held back while the player renders an Atmos song for headphones itself.
import { irPeakDb, irWav, IR_RATES, trimIr, wavRate, type Convolution } from "../../shared/convolution";
import { globalActive, IR_HOLD_MS } from "../../shared/global";
import { linux } from "../eq/globalText";
import { backend } from "./backend";
import { brir, brirFile, brirOn, pushBrir } from "./brir.svelte";
import { globalMode, onGlobalStatus } from "./global.svelte";
import { engine, player } from "./store.svelte";

/** `error`: why the computer does not have the file. */
export const computerConv = $state({ sending: false, error: null as string | null });
/** The helper convolves all sound (or holds it back for this player): the player's own convolution is off. */
export const convolvesComputer = (): boolean => { const s = globalMode.status, c = s?.convolution; return globalActive(s) && !!c?.on && !!c.id && !c.problem; };

const hex = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
async function base64(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(new Blob([b])); });
  return url.slice(url.indexOf(",") + 1);
}
async function decode(raw: ArrayBuffer, rate: number): Promise<Float32Array[]> {
  const a = await new OfflineAudioContext(1, 1, rate).decodeAudioData(raw.slice(0));
  return trimIr(Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i)), rate, wavRate(raw, rate));
}

async function send(raw: ArrayBuffer, id: string): Promise<Convolution> {
  const ch = await decode(raw, 48000);
  const c: Convolution = { id, name: brir.name!, channels: ch.length, peakDb: irPeakDb(ch), on: brirOn() };
  // EasyEffects resamples the 48 kHz file; Equalizer APO needs one for the device's own rate
  for (const rate of linux ? [48000] : [48000, ...IR_RATES.filter((r) => r !== 48000)]) {
    const r = await backend.globalIr({ id, rate, data: await base64(irWav(rate === 48000 ? ch : await decode(raw, rate), rate)) });
    if (!r.ok) throw new Error(r.reason === "error" ? r.message : "The helper did not answer.");
  }
  return c;
}

let known: { raw: ArrayBuffer; id: string } | null = null;
let running = false, again = false, failed = "";
/** Makes the helper's response the player's. One at a time; a file that failed is not sent again until something changes. */
async function sync(): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      const have = globalMode.status?.convolution, raw = brirFile();
      if (!have || !raw || !brir.name) { computerConv.error = null; continue; } // nothing to send; another browser's file stays
      if (known?.raw !== raw) known = { raw, id: await hex(raw) };
      if (have.id !== known.id) {
        if (!brir.enabled || failed === known.id) continue;
        failed = known.id;
        computerConv.sending = true;
        const r = await backend.globalSet({ convolution: await send(raw, known.id) });
        if (!r.ok || r.status.convolution?.id !== known.id) throw new Error(r.ok || r.reason !== "error" ? "The helper did not keep the file." : r.message);
        failed = ""; computerConv.error = null;
        onGlobalStatus(r.status);
      } else if (have.on !== brirOn()) {
        const ch = await decode(raw, 48000);
        const r = await backend.globalSet({ convolution: { id: known.id, name: brir.name, channels: ch.length, peakDb: irPeakDb(ch), on: brirOn() } });
        if (r.ok) onGlobalStatus(r.status);
      }
    } while (again);
  } catch (e) { computerConv.error = (e as Error).message; }
  finally { computerConv.sending = false; running = false; }
}
/** Try a failed file once more. */
export function resend(): void { failed = ""; void sync(); }
/** The user removed the file: from the computer as well. */
export async function removeFromComputer(): Promise<void> {
  failed = ""; computerConv.error = null;
  if (!globalMode.status?.convolution?.id) return;
  const r = await backend.globalSet({ convolution: null });
  if (r.ok) onGlobalStatus(r.status);
}

export function startConvolution(): void {
  $effect.root(() => {
    $effect(() => { if (!globalMode.status?.convolution) failed = ""; }); // a helper that comes back gets another try
    $effect(() => { void [globalMode.status?.convolution?.id, globalMode.status?.convolution?.on, brir.name, brir.enabled, brirOn()]; void sync(); });
    $effect(() => { void brirOn(); void pushBrir().catch(() => {}); }); // "All effects" takes the convolution along
    $effect(() => engine.setBrirElsewhere(convolvesComputer()));
    const hold = $derived(player.playing && player.forHeadphones && convolvesComputer());
    $effect(() => {
      if (!hold) return;
      const say = (on: boolean) => void backend.globalSet({ convolutionHold: on });
      say(true);
      const t = setInterval(() => say(true), IR_HOLD_MS / 3);
      return () => { clearInterval(t); say(false); };
    });
  });
}
