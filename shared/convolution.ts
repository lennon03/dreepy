// Convolution on all sound of the computer: the impulse response as Equalizer APO and EasyEffects take it. The page prepares it (every
// sample rate as its own float WAV, since Equalizer APO does not resample); a helper checks the files, stores them and points the EQ
// software at them. Channels: 4 (L to L, L to R, R to L, R to R) or 2 (L to L, R to R), as in the player (web/core/engine.ts setBrir).

/** Equalizer APO loads the file of the output device's rate; EasyEffects resamples the 48 kHz one itself. */
export const IR_RATES = [44100, 48000, 88200, 96000, 176400, 192000] as const;
export const IR_MAX_SEC = 3;
/** PUT /api/global/convolution: one file as base64. */
export const IR_MAX_BODY = 18 * 1024 * 1024;

/** The response a helper has. `peakDb`: how much louder it makes the sound at most, kept as headroom. */
export interface Convolution { id: string; name: string; channels: number; peakDb: number; on: boolean }
export interface ConvolutionStatus { id: string | null; name: string | null; on: boolean; active: boolean; problem: string | null }
/** One file of a response. */
export interface IrUpload { id: string; rate: number; data: string }

const ID = /^[0-9a-f]{16}$/;

/** Checks what a page sent; null when it is not fine. The helpers apply the same limits. */
export function parseConvolution(raw: unknown): Convolution | null {
  const c = raw as Partial<Convolution> | null;
  if (!c || typeof c !== "object" || typeof c.id !== "string" || !ID.test(c.id) || typeof c.name !== "string") return null;
  if ((c.channels !== 2 && c.channels !== 4) || typeof c.peakDb !== "number" || !(c.peakDb >= 0 && c.peakDb <= 24) || typeof c.on !== "boolean") return null;
  return { id: c.id, name: c.name.slice(0, 100), channels: c.channels, peakDb: c.peakDb, on: c.on };
}
/** The bytes of an uploaded file, or a sentence. The id is part of a file name, so nothing but its own form passes. */
export function parseIrUpload(raw: unknown): { id: string; rate: number; bytes: Uint8Array } | string {
  const u = raw as Partial<IrUpload> | null;
  if (!u || typeof u !== "object" || typeof u.id !== "string" || !ID.test(u.id)) return "bad id";
  if (!(IR_RATES as readonly unknown[]).includes(u.rate)) return "bad rate";
  if (typeof u.data !== "string") return "no data";
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(u.data), (c) => c.charCodeAt(0)); } catch { return "data must be base64"; }
  return wavOk(bytes, u.rate!) ? { id: u.id, rate: u.rate!, bytes } : "not the WAV file Dreepy makes";
}

const HEAD = 44;
/** Exactly what `irWav` writes: float32, 2 or 4 channels, this rate, a whole number of frames, at most IR_MAX_SEC. */
export function wavOk(b: Uint8Array, rate: number): boolean {
  if (b.length <= HEAD) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), ch = v.getUint16(22, true), size = b.length - HEAD;
  return v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57415645 && v.getUint32(12) === 0x666d7420 && v.getUint32(36) === 0x64617461 && v.getUint32(16, true) === 16
    && v.getUint16(20, true) === 3 && (ch === 2 || ch === 4) && v.getUint32(24, true) === rate && v.getUint16(34, true) === 32
    && v.getUint32(40, true) === size && size % (ch * 4) === 0 && size / (ch * 4) <= IR_MAX_SEC * rate;
}
export function irWav(ch: readonly Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const n = ch[0]!.length, k = ch.length, size = n * k * 4, b = new Uint8Array(HEAD + size), v = new DataView(b.buffer);
  v.setUint32(0, 0x52494646); v.setUint32(4, 36 + size, true); v.setUint32(8, 0x57415645); v.setUint32(12, 0x666d7420); v.setUint32(16, 16, true);
  v.setUint16(20, 3, true); v.setUint16(22, k, true); v.setUint32(24, rate, true); v.setUint32(28, rate * k * 4, true); v.setUint16(32, k * 4, true); v.setUint16(34, 32, true);
  v.setUint32(36, 0x64617461); v.setUint32(40, size, true);
  for (let i = 0, o = HEAD; i < n; i++) for (let c = 0; c < k; c++, o += 4) v.setFloat32(o, ch[c]![i]!, true);
  return b;
}

/** A decoded file (at `rate`, from a file of `fileRate`) ready to store: 2 or 4 channels, the same level at every rate, without its silent end. */
export function trimIr(ch: readonly Float32Array[], rate: number, fileRate: number): Float32Array[] {
  const all = ch.length === 1 ? [ch[0]!, ch[0]!] : ch, k = fileRate / rate; // more samples a second: each counts for less
  let top = 0, end = 1;
  for (const c of all) for (const x of c) top = Math.max(top, Math.abs(x));
  const floor = top * 10 ** (-90 / 20);
  for (const c of all) for (let i = c.length - 1; i >= end; i--) if (Math.abs(c[i]!) > floor) { end = i + 1; break; }
  const n = Math.min(end, IR_MAX_SEC * rate), fade = n < end ? Math.round(0.02 * rate) : 0;
  return all.map((c) => Float32Array.from({ length: n }, (_, i) => c[i]! * k * (i >= n - fade ? (n - i) / fade : 1)));
}
/** How much louder music gets through it, in dB, 0..24: the energy that reaches the louder ear. */
export function irPeakDb(ch: readonly Float32Array[]): number {
  const e = ch.map((c) => c.reduce((s, x) => s + x * x, 0));
  const ear = e.length === 4 ? Math.max(e[0]! + e[2]!, e[1]! + e[3]!) : Math.max(...e);
  return Math.min(24, Math.max(0, Math.round(100 * Math.log10(ear || 1)) / 10));
}
/** The rate a WAV file says it has; `other` when there is no such field. */
export function wavRate(b: ArrayBuffer, other: number): number {
  const v = new DataView(b);
  if (b.byteLength < 44 || v.getUint32(8) !== 0x57415645) return other;
  for (let o = 12; o + 16 <= b.byteLength; o += 8 + v.getUint32(o + 4, true) + (v.getUint32(o + 4, true) & 1))
    if (v.getUint32(o) === 0x666d7420) { const r = v.getUint32(o + 12, true); return r >= 8000 && r <= 768000 ? r : other; }
  return other;
}
